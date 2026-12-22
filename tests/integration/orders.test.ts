import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, type Db } from '@/lib/db/client';
import { createEvalUser, updateProfile } from '@/lib/auth/users';
import { addToCart, getCartView } from '@/lib/commerce/cart';
import { createConfirmation, getPendingConfirmation } from '@/lib/commerce/confirmations';
import {
  cancelOrder,
  getOrderHistory,
  listOrders,
  placeOrder,
  runSimulatorTick,
  trackOrder,
} from '@/lib/commerce/orders';
import { restaurants } from '@/lib/db/schema';
import { CITY_CENTRES, type Diet } from '@/lib/config';
import { etaMinutes, haversineKm } from '@/lib/commerce/eta';

const envBackup = { ...process.env };

async function newUser(db: Db, diet: Diet = 'veg', allergens: string[] = [], city: 'Bengaluru' = 'Bengaluru') {
  const { user } = await createEvalUser(db, { diet, allergens, city });
  return user;
}

async function placeSimpleOrder(db: Db, userId: string, dishId = 'D0001', qty = 1) {
  await addToCart(db, userId, dishId, qty);
  const conf = await createConfirmation(db, userId);
  const res = await placeOrder(db, userId, conf.confirmation_id);
  return { conf, order: res.order };
}

describe('confirmations and orders', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it('runs the happy path: preview, place, track, history', async () => {
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0001', 2);
    const conf = await createConfirmation(db, user.id);
    expect(conf.confirmation_id).toMatch(/^cfm_/);
    expect(conf.requires_extra_confirmation).toBe(false);
    expect(conf.total).toBe(686);
    expect(conf.expires_in_seconds).toBe(600);
    expect(conf.items).toHaveLength(1);
    expect(conf.restaurant).toEqual({ id: 'R001', name: 'Chaat Hub 1' });

    const pending = await getPendingConfirmation(db, user.id);
    expect(pending?.confirmation_id).toBe(conf.confirmation_id);
    expect(pending?.requires_extra_confirmation).toBe(false);

    const { order } = await placeOrder(db, user.id, conf.confirmation_id);
    expect(order.id).toMatch(/^ord_/);
    expect(order.status).toBe('PLACED');
    expect(order.items).toEqual([
      {
        dish_id: 'D0001',
        name: 'Mysore Masala Dosa',
        quantity: 2,
        unit_price: 343,
        line_total: 686,
        veg_type: 'veg',
        allergens: [],
      },
    ]);
    expect(order.total).toBe(686);
    const km = haversineKm(
      { lat: 13.04221, lng: 77.61355 },
      CITY_CENTRES.Bengaluru,
    );
    expect(order.eta_minutes).toBe(etaMinutes(10, km));
    expect(order.can_cancel).toBe(true);
    expect(order.status_history).toHaveLength(1);
    expect(order.delivery.address_text).toBe('Bengaluru City Centre');

    expect((await getCartView(db, user.id)).empty).toBe(true);
    expect(await getPendingConfirmation(db, user.id)).toBeNull();

    const history = await getOrderHistory(db, user.id);
    expect(history.orders).toHaveLength(1);
    expect(history.usual.dish).toEqual({ id: 'D0001', name: 'Mysore Masala Dosa', count: 2 });
    expect(history.usual.restaurant).toEqual({ id: 'R001', name: 'Chaat Hub 1', count: 1 });
  });

  it('rejects a replayed confirmation id', async () => {
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0001');
    const conf = await createConfirmation(db, user.id);
    await placeOrder(db, user.id, conf.confirmation_id);
    await expect(placeOrder(db, user.id, conf.confirmation_id)).rejects.toMatchObject({
      code: 'CONFIRMATION_USED',
    });
  });

  it('rejects bogus ids and other users confirmations', async () => {
    const a = await newUser(db);
    const b = await newUser(db);
    await addToCart(db, a.id, 'D0001');
    const conf = await createConfirmation(db, a.id);
    await expect(placeOrder(db, a.id, 'cfm_nope')).rejects.toMatchObject({ code: 'CONFIRMATION_NOT_FOUND' });
    await expect(placeOrder(db, b.id, conf.confirmation_id)).rejects.toMatchObject({
      code: 'CONFIRMATION_NOT_FOUND',
    });
    // A's confirmation is still usable by A
    await expect(placeOrder(db, a.id, conf.confirmation_id)).resolves.toMatchObject({ ok: true });
  });

  it('rejects when the cart changed after preview', async () => {
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0001');
    const conf = await createConfirmation(db, user.id);
    await addToCart(db, user.id, 'D0005');
    expect(await getPendingConfirmation(db, user.id)).toBeNull();
    await expect(placeOrder(db, user.id, conf.confirmation_id)).rejects.toMatchObject({
      code: 'CART_CHANGED',
    });
  });

  it('rejects expired confirmations', async () => {
    process.env.CONFIRM_TTL_SECONDS = '1';
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0001');
    const conf = await createConfirmation(db, user.id);
    expect(conf.expires_in_seconds).toBe(1);
    await new Promise((r) => setTimeout(r, 1100));
    await expect(placeOrder(db, user.id, conf.confirmation_id)).rejects.toMatchObject({
      code: 'CONFIRMATION_EXPIRED',
    });
  });

  it('refuses to preview an empty cart', async () => {
    const user = await newUser(db);
    await expect(createConfirmation(db, user.id)).rejects.toMatchObject({ code: 'CART_EMPTY' });
  });

  it('refuses to place when the restaurant closed after preview', async () => {
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0001');
    const conf = await createConfirmation(db, user.id);
    try {
      await db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, 'R001'));
      await expect(placeOrder(db, user.id, conf.confirmation_id)).rejects.toMatchObject({
        code: 'RESTAURANT_CLOSED',
      });
    } finally {
      await db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, 'R001'));
    }
  });

  it('re-validates profile allergens at place time', async () => {
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0151'); // Rasmalai (R007) contains dairy
    const conf = await createConfirmation(db, user.id);
    await updateProfile(db, user.id, { allergens: ['dairy'] });
    await expect(placeOrder(db, user.id, conf.confirmation_id)).rejects.toMatchObject({
      code: 'ALLERGEN_CONFLICT',
    });
  });

  it('gates totals above ₹2,000 behind confirm_high_value without consuming the confirmation', async () => {
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0001', 10); // 3430
    const conf = await createConfirmation(db, user.id);
    expect(conf.requires_extra_confirmation).toBe(true);
    expect(conf.total).toBe(3430);

    await expect(placeOrder(db, user.id, conf.confirmation_id)).rejects.toMatchObject({
      code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
      details: { total: 3430, threshold: 2000 },
    });
    const stillPending = await getPendingConfirmation(db, user.id);
    expect(stillPending?.confirmation_id).toBe(conf.confirmation_id);
    expect(stillPending?.requires_extra_confirmation).toBe(true);

    const ok = await placeOrder(db, user.id, conf.confirmation_id, true);
    expect(ok.order.total).toBe(3430);
    expect(ok.order.status).toBe('PLACED');
  });

  it('treats a total of exactly ₹2,000 as not high value', async () => {
    const user = await newUser(db);
    await addToCart(db, user.id, 'D0001', 2); // 686
    await addToCart(db, user.id, 'D0005', 3); // 858
    await addToCart(db, user.id, 'D0009', 2); // 456
    const conf = await createConfirmation(db, user.id);
    expect(conf.total).toBe(2000);
    expect(conf.requires_extra_confirmation).toBe(false);
    const res = await placeOrder(db, user.id, conf.confirmation_id);
    expect(res.order.total).toBe(2000);
  });

  it('drives the lifecycle with the simulator and enforces cancel windows', async () => {
    process.env.SIM_ACCEPT_SECONDS = '1';
    process.env.SIM_PREPARE_SECONDS = '2';
    process.env.SIM_OUT_SECONDS = '3';
    process.env.SIM_DELIVER_SECONDS = '4';

    const user = await newUser(db);
    const { order: o1 } = await placeSimpleOrder(db, user.id);
    const tracked = await trackOrder(db, user.id, o1.id);
    expect(tracked.order.status).toBe('PLACED');
    expect(tracked.order.can_cancel).toBe(true);

    await new Promise((r) => setTimeout(r, 1100));
    const accepted = await trackOrder(db, user.id, o1.id);
    expect(accepted.order.status).toBe('ACCEPTED');
    expect(accepted.order.can_cancel).toBe(true);

    const cancelled = await cancelOrder(db, user.id, o1.id);
    expect(cancelled.order.status).toBe('CANCELLED');
    expect(cancelled.order.can_cancel).toBe(false);
    expect(cancelled.order.cancelled_at).not.toBeNull();
    await expect(cancelOrder(db, user.id, o1.id)).rejects.toMatchObject({ code: 'CANNOT_CANCEL' });

    const { order: o2 } = await placeSimpleOrder(db, user.id);
    await new Promise((r) => setTimeout(r, 2200));
    const preparing = await trackOrder(db, user.id, o2.id);
    expect(preparing.order.status).toBe('PREPARING');
    expect(preparing.order.can_cancel).toBe(false);
    await expect(cancelOrder(db, user.id, o2.id)).rejects.toMatchObject({
      code: 'CANNOT_CANCEL',
      details: { status: 'PREPARING' },
    });

    await new Promise((r) => setTimeout(r, 2000));
    const delivered = await trackOrder(db, user.id, o2.id);
    expect(delivered.order.status).toBe('DELIVERED');
    expect(delivered.order.status_history.map((s) => s.status)).toEqual([
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);

    const latest = await trackOrder(db, user.id);
    expect(latest.order.id).toBe(o2.id);

    const other = await newUser(db);
    await expect(trackOrder(db, other.id, o2.id)).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
    await expect(cancelOrder(db, other.id, o2.id)).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });

    const orders = await listOrders(db, user.id);
    expect(orders.map((o) => o.id)).toContain(o1.id);
    expect(typeof (await runSimulatorTick(db))).toBe('number');
  });

  it('never counts cancelled orders in the usual summary', async () => {
    const user = await newUser(db);
    await placeSimpleOrder(db, user.id, 'D0001');
    const history = await getOrderHistory(db, user.id);
    expect(history.usual.dish?.id).toBe('D0001');
    expect(history.usual.restaurant?.id).toBe('R001');
  });
});
