import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  cartItems,
  carts,
  dishes,
  restaurants,
  users,
  type CartItemRow,
  type CartRow,
  type DishRow,
  type UserRow,
} from '../db/schema';
import { HIGH_VALUE_THRESHOLD, MAX_ITEM_QTY, type Diet } from '../config';
import { CommerceError, ERR } from './errors';
import { blockedReason, checkDishForUser, type DishGuardInfo } from './guardrails';

export type CartItemView = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
};

export type CartView = {
  empty: boolean;
  restaurant: { id: string; name: string; is_open: boolean } | null;
  items: CartItemView[];
  item_count: number;
  total: number;
  exceeds_2000: boolean;
};

export type CartLine = {
  item: CartItemRow;
  dish: DishRow;
  contributor: { id: string; name: string; diet: string; allergens: string[] };
};

function emptyCartView(): CartView {
  return { empty: true, restaurant: null, items: [], item_count: 0, total: 0, exceeds_2000: false };
}

export function dishGuardInfo(dish: DishRow): DishGuardInfo {
  return {
    name: dish.name,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    allergens: dish.allergens,
  };
}

export function userGuardProfile(user: UserRow): { diet: Diet; allergens: string[] } {
  return { diet: user.diet as Diet, allergens: user.allergens };
}

export async function getUserOrThrow(db: Db, userId: string): Promise<UserRow> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new CommerceError(ERR.UNAUTHORIZED, 'User not found.', 401);
  return user;
}

export async function getActiveCart(db: Db, userId: string): Promise<CartRow | null> {
  const [cart] = await db
    .select()
    .from(carts)
    .where(and(eq(carts.userId, userId), eq(carts.status, 'active')))
    .limit(1);
  return cart ?? null;
}

/** Returns the user's active cart, creating an empty one if needed (used by group orders). */
export async function ensureActiveCart(db: Db, userId: string): Promise<CartRow> {
  const existing = await getActiveCart(db, userId);
  if (existing) return existing;
  const [created] = await db
    .insert(carts)
    .values({ id: randomUUID(), userId, restaurantId: null, status: 'active' })
    .returning();
  return created;
}

function lineSortKey(line: { item: CartItemRow; dish: DishRow }): string {
  return `${line.dish.id}|${line.item.addedByUserId}|${line.item.quantity}|${line.item.unitPrice}`;
}

export async function getCartLines(db: Db, cartId: string): Promise<CartLine[]> {
  const rows = await db
    .select({
      item: cartItems,
      dish: dishes,
      contributor: { id: users.id, name: users.name, diet: users.diet, allergens: users.allergens },
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(users, eq(cartItems.addedByUserId, users.id))
    .where(eq(cartItems.cartId, cartId));
  return rows.sort((a, b) => lineSortKey(a).localeCompare(lineSortKey(b)));
}

export async function getCartView(db: Db, userId: string): Promise<CartView> {
  const cart = await getActiveCart(db, userId);
  if (!cart) return emptyCartView();
  const lines = await getCartLines(db, cart.id);
  if (lines.length === 0) return emptyCartView();
  const [restaurant] = cart.restaurantId
    ? await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1)
    : [];
  if (!restaurant) return emptyCartView();

  const items: CartItemView[] = lines.map(({ item, dish }) => ({
    dish_id: dish.id,
    name: dish.name,
    quantity: item.quantity,
    unit_price: item.unitPrice,
    line_total: item.quantity * item.unitPrice,
    veg_type: dish.vegType,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
  }));
  const total = items.reduce((sum, i) => sum + i.line_total, 0);
  return {
    empty: false,
    restaurant: { id: restaurant.id, name: restaurant.name, is_open: restaurant.isOpen },
    items,
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
    total,
    exceeds_2000: total > HIGH_VALUE_THRESHOLD,
  };
}

function assertQuantity(quantity: number, min: number): void {
  if (!Number.isInteger(quantity) || quantity < min || quantity > MAX_ITEM_QTY) {
    throw new CommerceError(
      ERR.INVALID_QUANTITY,
      `Quantity must be a whole number between ${min} and ${MAX_ITEM_QTY}.`,
      400,
      { min, max: MAX_ITEM_QTY },
    );
  }
}

export async function loadDishAndRestaurant(
  db: Db,
  dishId: string,
): Promise<{ dish: DishRow; restaurant: { id: string; name: string; isOpen: boolean } }> {
  const [dish] = await db.select().from(dishes).where(eq(dishes.id, dishId)).limit(1);
  if (!dish) throw new CommerceError(ERR.DISH_NOT_FOUND, `No dish with id "${dishId}".`, 404);
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);
  if (!restaurant) throw new CommerceError(ERR.RESTAURANT_NOT_FOUND, 'Restaurant not found.', 404);
  return { dish, restaurant: { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen } };
}

export function assertRestaurantOpen(restaurant: { id: string; name: string; isOpen: boolean }): void {
  if (!restaurant.isOpen) {
    throw new CommerceError(
      ERR.RESTAURANT_CLOSED,
      `${restaurant.name} is closed right now and cannot take orders.`,
      409,
      { restaurant_id: restaurant.id, restaurant_name: restaurant.name },
    );
  }
}

export function assertDishAllowed(dish: DishRow, user: UserRow): void {
  const check = checkDishForUser(dishGuardInfo(dish), userGuardProfile(user));
  if (!check.ok) {
    throw new CommerceError(check.code, check.message, 422, check.allergens ? { allergens: check.allergens } : undefined);
  }
}

export type AddLineResult = {
  added: { dish_id: string; name: string; quantity_added: number; line_quantity: number };
};

/**
 * Adds a dish to the active cart of `cartOwnerId`, attributed to `actor`.
 * Guardrails (diet, allergens, closed restaurant, one restaurant per cart) are
 * enforced against the actor — in a group order every member's own profile
 * governs the dishes they add.
 */
export async function addLineToActiveCart(
  db: Db,
  cartOwnerId: string,
  actor: UserRow,
  dishId: string,
  quantity = 1,
): Promise<AddLineResult> {
  assertQuantity(quantity, 1);
  const { dish, restaurant } = await loadDishAndRestaurant(db, dishId);
  assertRestaurantOpen(restaurant);
  assertDishAllowed(dish, actor);

  let cart = await getActiveCart(db, cartOwnerId);
  if (cart && cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
    const [current] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);
    throw new CommerceError(
      ERR.CART_RESTAURANT_MISMATCH,
      `The cart already has items from ${current?.name ?? cart.restaurantId}. Clear it first to order from ${restaurant.name}.`,
      409,
      {
        current_restaurant_id: cart.restaurantId,
        current_restaurant_name: current?.name ?? null,
        requested_restaurant_id: dish.restaurantId,
        requested_restaurant_name: restaurant.name,
      },
    );
  }

  const now = new Date();
  if (!cart) {
    const [created] = await db
      .insert(carts)
      .values({ id: randomUUID(), userId: cartOwnerId, restaurantId: dish.restaurantId, status: 'active' })
      .returning();
    cart = created;
  }

  const [existing] = await db
    .select()
    .from(cartItems)
    .where(
      and(
        eq(cartItems.cartId, cart.id),
        eq(cartItems.dishId, dishId),
        eq(cartItems.addedByUserId, actor.id),
      ),
    )
    .limit(1);
  let lineQuantity: number;

  if (existing) {
    lineQuantity = existing.quantity + quantity;
    if (lineQuantity > MAX_ITEM_QTY) {
      throw new CommerceError(
        ERR.INVALID_QUANTITY,
        `You can have at most ${MAX_ITEM_QTY} of one dish per order.`,
        400,
        { max: MAX_ITEM_QTY, current_quantity: existing.quantity },
      );
    }
    await db.update(cartItems).set({ quantity: lineQuantity }).where(eq(cartItems.id, existing.id));
  } else {
    lineQuantity = quantity;
    await db.insert(cartItems).values({
      id: randomUUID(),
      cartId: cart.id,
      dishId,
      addedByUserId: actor.id,
      quantity,
      unitPrice: dish.price,
    });
  }

  await db
    .update(carts)
    .set({ restaurantId: dish.restaurantId, updatedAt: now })
    .where(eq(carts.id, cart.id));

  return {
    added: { dish_id: dish.id, name: dish.name, quantity_added: quantity, line_quantity: lineQuantity },
  };
}

export async function addToCart(
  db: Db,
  userId: string,
  dishId: string,
  quantity = 1,
): Promise<{
  ok: true;
  added: { dish_id: string; name: string; quantity_added: number; line_quantity: number };
  cart: CartView;
}> {
  const actor = await getUserOrThrow(db, userId);
  const { added } = await addLineToActiveCart(db, userId, actor, dishId, quantity);
  return { ok: true, added, cart: await getCartView(db, userId) };
}

/**
 * Sets the absolute quantity of `actor`'s own line (dishId) in the active cart of
 * `cartOwnerId`; quantity 0 removes it. Guardrails are re-checked against the actor.
 */
export async function updateLineInActiveCart(
  db: Db,
  cartOwnerId: string,
  actor: UserRow,
  dishId: string,
  quantity: number,
): Promise<void> {
  assertQuantity(quantity, 0);
  const { dish, restaurant } = await loadDishAndRestaurant(db, dishId);

  const cart = await getActiveCart(db, cartOwnerId);
  if (!cart) throw new CommerceError(ERR.CART_ITEM_NOT_FOUND, 'That dish is not in the cart.', 404);
  const [existing] = await db
    .select()
    .from(cartItems)
    .where(
      and(
        eq(cartItems.cartId, cart.id),
        eq(cartItems.dishId, dishId),
        eq(cartItems.addedByUserId, actor.id),
      ),
    )
    .limit(1);
  if (!existing) throw new CommerceError(ERR.CART_ITEM_NOT_FOUND, 'That dish is not in your cart.', 404);

  const now = new Date();
  if (quantity === 0) {
    await db.delete(cartItems).where(eq(cartItems.id, existing.id));
    const remaining = await getCartLines(db, cart.id);
    await db
      .update(carts)
      .set({ restaurantId: remaining.length === 0 ? null : cart.restaurantId, updatedAt: now })
      .where(eq(carts.id, cart.id));
    return;
  }

  if (cart.restaurantId !== dish.restaurantId) {
    throw new CommerceError(ERR.CART_RESTAURANT_MISMATCH, 'That dish belongs to another restaurant.', 409);
  }
  assertRestaurantOpen(restaurant);
  assertDishAllowed(dish, actor);

  await db.update(cartItems).set({ quantity }).where(eq(cartItems.id, existing.id));
  await db.update(carts).set({ updatedAt: now }).where(eq(carts.id, cart.id));
}

export async function updateCartItem(
  db: Db,
  userId: string,
  dishId: string,
  quantity: number,
): Promise<{ ok: true; cart: CartView }> {
  const actor = await getUserOrThrow(db, userId);
  await updateLineInActiveCart(db, userId, actor, dishId, quantity);
  return { ok: true, cart: await getCartView(db, userId) };
}

/** Removes only the caller's own lines from their active cart. */
export async function clearCart(db: Db, userId: string): Promise<{ ok: true; cart: CartView }> {
  const cart = await getActiveCart(db, userId);
  if (cart) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.addedByUserId, userId)));
    const remaining = await getCartLines(db, cart.id);
    await db
      .update(carts)
      .set({ restaurantId: remaining.length === 0 ? null : cart.restaurantId, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  }
  return { ok: true, cart: await getCartView(db, userId) };
}

export { blockedReason };
