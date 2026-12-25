import { randomUUID } from 'node:crypto';
import { and, desc, eq, ne } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  cartItems,
  carts,
  confirmations,
  groups,
  orders,
  restaurants,
  type OrderRow,
  type UserRow,
} from '../db/schema';
import type { OrderItemSnapshot } from '../db/types';
import { getSimTimings, HIGH_VALUE_THRESHOLD, type Diet } from '../config';
import { CommerceError, ERR } from './errors';
import { computeCartHash } from './cart-hash';
import {
  dishGuardInfo,
  getActiveCart,
  getCartLines,
  getUserOrThrow,
} from './cart';
import { checkDishForUser } from './guardrails';
import { statusesDue, type OrderStatus, type StatusEvent } from './simulator';
import { etaMinutes, haversineKm } from './eta';

export type OrderItemView = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  allergens: string[];
};

export type OrderView = {
  id: string;
  status: OrderStatus;
  restaurant: { id: string; name: string };
  items: OrderItemView[];
  total: number;
  eta_minutes: number;
  placed_at: string;
  status_updated_at: string;
  can_cancel: boolean;
  cancelled_at: string | null;
  status_history: StatusEvent[];
  delivery: { address_text: string; lat: number; lng: number };
};

export type UsualSummary = {
  restaurant: { id: string; name: string; count: number } | null;
  dish: { id: string; name: string; count: number } | null;
};

function canCancel(status: string): boolean {
  return status === 'PLACED' || status === 'ACCEPTED';
}

function toOrderView(row: OrderRow, restaurantName: string): OrderView {
  const items: OrderItemView[] = row.items.map((s) => ({
    dish_id: s.dishId,
    name: s.name,
    quantity: s.quantity,
    unit_price: s.unitPrice,
    line_total: s.quantity * s.unitPrice,
    veg_type: s.vegType,
    allergens: s.allergens,
  }));
  return {
    id: row.id,
    status: row.status as OrderStatus,
    restaurant: { id: row.restaurantId, name: restaurantName },
    items,
    total: row.total,
    eta_minutes: row.etaMinutes,
    placed_at: row.placedAt.toISOString(),
    status_updated_at: row.statusUpdatedAt.toISOString(),
    can_cancel: canCancel(row.status),
    cancelled_at: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    status_history: row.statusHistory,
    delivery: { address_text: row.addressText, lat: row.lat, lng: row.lng },
  };
}

async function restaurantNameMap(db: Db, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const map = new Map<string, string>();
  if (unique.length === 0) return map;
  const rows = await db.select().from(restaurants);
  for (const r of rows) if (unique.includes(r.id)) map.set(r.id, r.name);
  return map;
}

async function advanceOrderRow(db: Db, row: OrderRow): Promise<OrderRow> {
  if (row.status === 'CANCELLED' || row.status === 'DELIVERED') return row;
  const now = new Date();
  const due = statusesDue(row.placedAt, now, getSimTimings());
  const seen = new Set(row.statusHistory.map((e) => e.status));
  const fresh = due.filter((d) => !seen.has(d.status));
  if (fresh.length === 0) return row;

  const newHistory: StatusEvent[] = [
    ...row.statusHistory,
    ...fresh.map((d) => ({ status: d.status, at: d.at.toISOString() })),
  ];
  const last = fresh[fresh.length - 1];
  const [updated] = await db
    .update(orders)
    .set({ status: last.status, statusUpdatedAt: last.at, statusHistory: newHistory })
    .where(eq(orders.id, row.id))
    .returning();
  return updated;
}

async function loadOrderForUser(db: Db, userId: string, orderId: string): Promise<OrderRow> {
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);
  if (!row) throw new CommerceError(ERR.ORDER_NOT_FOUND, `No order with id "${orderId}".`, 404);
  return row;
}

async function viewOf(db: Db, row: OrderRow): Promise<OrderView> {
  const advanced = await advanceOrderRow(db, row);
  const names = await restaurantNameMap(db, [advanced.restaurantId]);
  return toOrderView(advanced, names.get(advanced.restaurantId) ?? advanced.restaurantId);
}

export async function placeOrder(
  db: Db,
  userId: string,
  confirmationId: string,
  confirmHighValue = false,
): Promise<{ ok: true; order: OrderView }> {
  const user = await getUserOrThrow(db, userId);
  const now = new Date();

  const [conf] = await db
    .select()
    .from(confirmations)
    .where(eq(confirmations.id, confirmationId))
    .limit(1);
  if (!conf || conf.userId !== userId) {
    throw new CommerceError(
      ERR.CONFIRMATION_NOT_FOUND,
      'That confirmation id is not valid for this user. Call preview_order first.',
      404,
    );
  }
  if (conf.status === 'used') {
    throw new CommerceError(ERR.CONFIRMATION_USED, 'This confirmation has already been used.', 409);
  }
  if (conf.status === 'expired' || conf.expiresAt.getTime() <= now.getTime()) {
    if (conf.status !== 'expired') {
      await db.update(confirmations).set({ status: 'expired' }).where(eq(confirmations.id, conf.id));
    }
    throw new CommerceError(
      ERR.CONFIRMATION_EXPIRED,
      'This confirmation has expired. Call preview_order again.',
      410,
    );
  }

  const cart = await getActiveCart(db, userId);
  const lines = cart ? await getCartLines(db, cart.id) : [];
  if (!cart || !cart.restaurantId || lines.length === 0) {
    throw new CommerceError(ERR.CART_EMPTY, 'Your cart is empty. Call preview_order again after adding items.', 400);
  }

  const hash = computeCartHash({
    userId,
    restaurantId: cart.restaurantId,
    addressText: user.addressText,
    items: lines.map(({ item, dish }) => ({
      dishId: dish.id,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
  });
  if (hash !== conf.cartHash) {
    throw new CommerceError(
      ERR.CART_CHANGED,
      'Your cart changed after the preview. Call preview_order again.',
      409,
    );
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);
  if (!restaurant) throw new CommerceError(ERR.RESTAURANT_NOT_FOUND, 'Restaurant not found.', 404);
  if (!restaurant.isOpen) {
    throw new CommerceError(
      ERR.RESTAURANT_CLOSED,
      `${restaurant.name} is closed right now and cannot take orders.`,
      409,
      { restaurant_id: restaurant.id, restaurant_name: restaurant.name },
    );
  }

  for (const { dish, contributor } of lines) {
    const check = checkDishForUser(dishGuardInfo(dish), {
      diet: contributor.diet as Diet,
      allergens: contributor.allergens,
    });
    if (!check.ok) {
      throw new CommerceError(
        check.code,
        check.message,
        422,
        check.allergens ? { allergens: check.allergens } : undefined,
      );
    }
  }

  const total = lines.reduce((sum, { item }) => sum + item.quantity * item.unitPrice, 0);
  if (total > HIGH_VALUE_THRESHOLD && !confirmHighValue) {
    throw new CommerceError(
      ERR.HIGH_VALUE_CONFIRMATION_REQUIRED,
      `This order totals ₹${total}, above ₹2,000. Ask the user to explicitly confirm the total, then retry place_order with confirm_high_value=true.`,
      409,
      { total, threshold: HIGH_VALUE_THRESHOLD },
    );
  }

  const km = haversineKm(restaurant, { lat: user.lat, lng: user.lng });
  const maxPrep = Math.max(...lines.map(({ dish }) => dish.prepMinutes));
  const eta = etaMinutes(maxPrep, km);

  const snapshot: OrderItemSnapshot[] = lines.map(({ item, dish }) => ({
    dishId: dish.id,
    name: dish.name,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    vegType: dish.vegType,
    allergens: dish.allergens,
  }));

  const orderId = `ord_${randomUUID()}`;
  const history: StatusEvent[] = [{ status: 'PLACED', at: now.toISOString() }];

  const created = await db.transaction(async (tx) => {
    const consumed = await tx
      .update(confirmations)
      .set({ status: 'used', usedAt: now })
      .where(and(eq(confirmations.id, conf.id), eq(confirmations.status, 'active')))
      .returning();
    if (consumed.length === 0) {
      throw new CommerceError(ERR.CONFIRMATION_USED, 'This confirmation has already been used.', 409);
    }
    const [inserted] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId,
        restaurantId: restaurant.id,
        status: 'PLACED',
        items: snapshot,
        total,
        addressText: user.addressText,
        lat: user.lat,
        lng: user.lng,
        etaMinutes: eta,
        confirmationId: conf.id,
        placedAt: now,
        statusUpdatedAt: now,
        statusHistory: history,
      })
      .returning();
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({ status: 'converted', restaurantId: null, updatedAt: now })
      .where(eq(carts.id, cart.id));
    // If this cart was a group order, placing it closes the group to further adds.
    await tx
      .update(groups)
      .set({ status: 'ordered', closedAt: now })
      .where(and(eq(groups.cartId, cart.id), eq(groups.status, 'open')));
    return inserted;
  });

  return { ok: true, order: toOrderView(created, restaurant.name) };
}

export async function trackOrder(
  db: Db,
  userId: string,
  orderId?: string,
): Promise<{ ok: true; order: OrderView }> {
  if (orderId) {
    const row = await loadOrderForUser(db, userId, orderId);
    return { ok: true, order: await viewOf(db, row) };
  }
  const [row] = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(1);
  if (!row) throw new CommerceError(ERR.ORDER_NOT_FOUND, 'You have no orders yet.', 404);
  return { ok: true, order: await viewOf(db, row) };
}

export async function cancelOrder(
  db: Db,
  userId: string,
  orderId: string,
): Promise<{ ok: true; order: OrderView }> {
  const row = await loadOrderForUser(db, userId, orderId);
  const advanced = await advanceOrderRow(db, row);
  if (!canCancel(advanced.status)) {
    throw new CommerceError(
      ERR.CANNOT_CANCEL,
      advanced.status === 'CANCELLED'
        ? 'This order is already cancelled.'
        : `This order is already ${advanced.status} and can no longer be cancelled.`,
      409,
      { status: advanced.status },
    );
  }
  const now = new Date();
  const history: StatusEvent[] = [...advanced.statusHistory, { status: 'CANCELLED', at: now.toISOString() }];
  const [updated] = await db
    .update(orders)
    .set({ status: 'CANCELLED', cancelledAt: now, statusUpdatedAt: now, statusHistory: history })
    .where(eq(orders.id, advanced.id))
    .returning();
  return { ok: true, order: await viewOf(db, updated) };
}

export async function listOrders(db: Db, userId: string, limit = 10): Promise<OrderView[]> {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(limit);
  const names = await restaurantNameMap(
    db,
    rows.map((r) => r.restaurantId),
  );
  const out: OrderView[] = [];
  for (const row of rows) {
    const advanced = await advanceOrderRow(db, row);
    out.push(toOrderView(advanced, names.get(advanced.restaurantId) ?? advanced.restaurantId));
  }
  return out;
}

export async function getOrderHistory(
  db: Db,
  userId: string,
  limit = 5,
): Promise<{ ok: true; orders: OrderView[]; usual: UsualSummary }> {
  const recent = await listOrders(db, userId, limit);
  const all = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), ne(orders.status, 'CANCELLED')));

  const names = await restaurantNameMap(
    db,
    all.map((o) => o.restaurantId),
  );
  const dishCounts = new Map<string, { id: string; name: string; count: number }>();
  const restaurantCounts = new Map<string, { id: string; name: string; count: number }>();

  for (const order of all) {
    const rName = names.get(order.restaurantId) ?? order.restaurantId;
    const r = restaurantCounts.get(order.restaurantId) ?? { id: order.restaurantId, name: rName, count: 0 };
    r.count += 1;
    restaurantCounts.set(order.restaurantId, r);
    for (const item of order.items) {
      const d = dishCounts.get(item.dishId) ?? { id: item.dishId, name: item.name, count: 0 };
      d.count += item.quantity;
      dishCounts.set(item.dishId, d);
    }
  }

  const top = <T extends { count: number; name: string }>(m: Map<string, T>): T | null =>
    [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0] ?? null;

  return { ok: true, orders: recent, usual: { restaurant: top(restaurantCounts), dish: top(dishCounts) } };
}

export async function runSimulatorTick(db: Db): Promise<number> {
  const rows = await db
    .select()
    .from(orders)
    .where(and(ne(orders.status, 'DELIVERED'), ne(orders.status, 'CANCELLED')));
  let advanced = 0;
  for (const row of rows) {
    const next = await advanceOrderRow(db, row);
    if (next.status !== row.status) advanced += 1;
  }
  return advanced;
}

export type { UserRow };
