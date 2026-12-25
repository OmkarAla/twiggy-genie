import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt } from 'drizzle-orm';
import type { Db } from '../db/client';
import { confirmations, restaurants } from '../db/schema';
import { getConfirmTtlSeconds, HIGH_VALUE_THRESHOLD, type Diet } from '../config';
import { CommerceError, ERR } from './errors';
import { computeCartHash } from './cart-hash';
import {
  dishGuardInfo,
  getActiveCart,
  getCartLines,
  getCartView,
  getUserOrThrow,
  type CartItemView,
} from './cart';
import { checkDishForUser } from './guardrails';
import { etaMinutes, haversineKm } from './eta';

export type ConfirmationView = {
  ok: true;
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  restaurant: { id: string; name: string };
  items: CartItemView[];
  total: number;
  eta_minutes: number;
  requires_extra_confirmation: boolean;
  message: string;
};

export type PendingConfirmation = {
  confirmation_id: string;
  total: number;
  requires_extra_confirmation: boolean;
  expires_at: string;
};

export async function createConfirmation(db: Db, userId: string): Promise<ConfirmationView> {
  const user = await getUserOrThrow(db, userId);
  const cart = await getActiveCart(db, userId);
  const cartView = await getCartView(db, userId);
  if (!cart || !cart.restaurantId || cartView.empty) {
    throw new CommerceError(ERR.CART_EMPTY, 'Your cart is empty. Add a dish before previewing an order.', 400);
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

  const lines = await getCartLines(db, cart.id);
  if (lines.length === 0) {
    throw new CommerceError(ERR.CART_EMPTY, 'Your cart is empty. Add a dish before previewing an order.', 400);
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

  const cartHash = computeCartHash({
    userId,
    restaurantId: cart.restaurantId,
    addressText: user.addressText,
    items: lines.map(({ item, dish }) => ({
      dishId: dish.id,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
  });

  const ttl = getConfirmTtlSeconds();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);
  const id = `cfm_${randomUUID()}`;
  const requiresHighValue = cartView.total > HIGH_VALUE_THRESHOLD;

  await db.insert(confirmations).values({
    id,
    userId,
    cartId: cart.id,
    cartHash,
    restaurantId: cart.restaurantId,
    total: cartView.total,
    requiresHighValue,
    status: 'active',
    createdAt: now,
    expiresAt,
  });

  const message = requiresHighValue
    ? `Total ₹${cartView.total} is above ₹2,000. Ask the user to explicitly confirm the total before calling place_order with confirm_high_value=true.`
    : 'Show this preview to the user and call place_order with this confirmation_id only after they say yes.';

  const eta = etaMinutes(
    Math.max(...lines.map(({ dish }) => dish.prepMinutes)),
    haversineKm(restaurant, { lat: user.lat, lng: user.lng }),
  );

  return {
    ok: true,
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: ttl,
    restaurant: { id: restaurant.id, name: restaurant.name },
    items: cartView.items,
    total: cartView.total,
    eta_minutes: eta,
    requires_extra_confirmation: requiresHighValue,
    message,
  };
}

export async function getPendingConfirmation(
  db: Db,
  userId: string,
): Promise<PendingConfirmation | null> {
  const now = new Date();
  const [row] = await db
    .select()
    .from(confirmations)
    .where(
      and(
        eq(confirmations.userId, userId),
        eq(confirmations.status, 'active'),
        gt(confirmations.expiresAt, now),
      ),
    )
    .orderBy(desc(confirmations.createdAt))
    .limit(1);
  if (!row) return null;

  const user = await getUserOrThrow(db, userId);
  const cart = await getActiveCart(db, userId);
  if (!cart || !cart.restaurantId) return null;
  const lines = await getCartLines(db, cart.id);
  if (lines.length === 0) return null;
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
  if (hash !== row.cartHash) return null;

  return {
    confirmation_id: row.id,
    total: row.total,
    requires_extra_confirmation: row.requiresHighValue,
    expires_at: row.expiresAt.toISOString(),
  };
}
