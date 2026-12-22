import { describe, it, expect, beforeAll } from 'vitest';
import { createDb, type Db } from '@/lib/db/client';
import { createEvalUser, updateProfile } from '@/lib/auth/users';
import { addToCart, clearCart, getCartView, updateCartItem } from '@/lib/commerce/cart';
import type { Diet } from '@/lib/config';

async function newUser(db: Db, diet: Diet, allergens: string[] = [], city: 'Bengaluru' = 'Bengaluru') {
  const { user } = await createEvalUser(db, { diet, allergens, city });
  return user;
}

describe('cart service', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  it('adds a dish and computes totals', async () => {
    const user = await newUser(db, 'veg');
    const res = await addToCart(db, user.id, 'D0001');
    expect(res.added).toEqual({ dish_id: 'D0001', name: 'Mysore Masala Dosa', quantity_added: 1, line_quantity: 1 });
    expect(res.cart.total).toBe(343);
    expect(res.cart.item_count).toBe(1);
    expect(res.cart.exceeds_2000).toBe(false);
    expect(res.cart.restaurant).toEqual({ id: 'R001', name: 'Chaat Hub 1', is_open: true });
    expect(res.cart.items[0]).toMatchObject({ dish_id: 'D0001', quantity: 1, unit_price: 343, line_total: 343, veg_type: 'veg' });
  });

  it('increments quantity on repeat add', async () => {
    const user = await newUser(db, 'veg');
    await addToCart(db, user.id, 'D0001');
    const res = await addToCart(db, user.id, 'D0001', 1);
    expect(res.added.line_quantity).toBe(2);
    expect(res.cart.total).toBe(686);
    expect(res.cart.item_count).toBe(2);
    expect(res.cart.items).toHaveLength(1);
  });

  it('refuses non-veg for veg users and peanuts for peanut-allergic users', async () => {
    const veg = await newUser(db, 'veg');
    await expect(addToCart(db, veg.id, 'D0002')).rejects.toMatchObject({ code: 'DIET_VIOLATION' });
    expect((await getCartView(db, veg.id)).empty).toBe(true);

    const allergic = await newUser(db, 'veg', ['peanut']);
    await expect(addToCart(db, allergic.id, 'D0010')).rejects.toMatchObject({ code: 'ALLERGEN_CONFLICT' });
    expect((await getCartView(db, allergic.id)).empty).toBe(true);
  });

  it('applies jain, eggetarian and egg-allergy rules', async () => {
    const jain = await newUser(db, 'jain');
    await expect(addToCart(db, jain.id, 'D0001')).rejects.toMatchObject({ code: 'DIET_VIOLATION' });
    const jainOk = await addToCart(db, jain.id, 'D0005');
    expect(jainOk.cart.total).toBe(286);

    const eggetarian = await newUser(db, 'eggetarian');
    const eggOk = await addToCart(db, eggetarian.id, 'D0056');
    expect(eggOk.cart.items[0].veg_type).toBe('egg');

    const eggAllergic = await newUser(db, 'nonveg', ['egg']);
    await expect(addToCart(db, eggAllergic.id, 'D0056')).rejects.toMatchObject({ code: 'ALLERGEN_CONFLICT' });
  });

  it('enforces one restaurant per cart', async () => {
    const user = await newUser(db, 'veg');
    await addToCart(db, user.id, 'D0001');
    await expect(addToCart(db, user.id, 'D0027')).rejects.toMatchObject({
      code: 'CART_RESTAURANT_MISMATCH',
      details: { current_restaurant_id: 'R001' },
    });
  });

  it('refuses dishes from closed restaurants', async () => {
    const user = await newUser(db, 'veg');
    await expect(addToCart(db, user.id, 'D0301')).rejects.toMatchObject({ code: 'RESTAURANT_CLOSED' });
  });

  it('validates dish existence and quantity bounds', async () => {
    const user = await newUser(db, 'veg');
    await expect(addToCart(db, user.id, 'D9999')).rejects.toMatchObject({ code: 'DISH_NOT_FOUND' });
    await expect(addToCart(db, user.id, 'D0001', 0)).rejects.toMatchObject({ code: 'INVALID_QUANTITY' });
    await expect(addToCart(db, user.id, 'D0001', 21)).rejects.toMatchObject({ code: 'INVALID_QUANTITY' });
    await addToCart(db, user.id, 'D0001', 20);
    await expect(addToCart(db, user.id, 'D0001', 1)).rejects.toMatchObject({ code: 'INVALID_QUANTITY' });
  });

  it('sets absolute quantity and removes at zero', async () => {
    const user = await newUser(db, 'veg');
    await addToCart(db, user.id, 'D0001');
    const updated = await updateCartItem(db, user.id, 'D0001', 2);
    expect(updated.cart.items[0].quantity).toBe(2);
    expect(updated.cart.total).toBe(686);

    const removed = await updateCartItem(db, user.id, 'D0001', 0);
    expect(removed.cart.empty).toBe(true);
    expect(removed.cart.restaurant).toBeNull();
    expect(removed.cart.total).toBe(0);

    await expect(updateCartItem(db, user.id, 'D0001', 2)).rejects.toMatchObject({ code: 'CART_ITEM_NOT_FOUND' });
  });

  it('re-validates against the profile when updating a line', async () => {
    const user = await newUser(db, 'veg');
    await addToCart(db, user.id, 'D0151'); // Rasmalai (R007), contains dairy
    await updateProfile(db, user.id, { allergens: ['dairy'] });
    await expect(updateCartItem(db, user.id, 'D0151', 2)).rejects.toMatchObject({ code: 'ALLERGEN_CONFLICT' });
    expect((await getCartView(db, user.id)).items[0].quantity).toBe(1);
  });

  it('clears the cart so another restaurant can be added', async () => {
    const user = await newUser(db, 'veg');
    await addToCart(db, user.id, 'D0001');
    const cleared = await clearCart(db, user.id);
    expect(cleared.cart.empty).toBe(true);
    const other = await addToCart(db, user.id, 'D0027');
    expect(other.cart.restaurant?.id).toBe('R002');
  });
});
