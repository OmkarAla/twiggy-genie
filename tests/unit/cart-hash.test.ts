import { describe, it, expect } from 'vitest';
import { computeCartHash } from '@/lib/commerce/cart-hash';

const base = {
  userId: 'u1',
  restaurantId: 'R001',
  addressText: 'Bengaluru City Centre',
  items: [
    { dishId: 'D0001', quantity: 1, unitPrice: 343 },
    { dishId: 'D0005', quantity: 2, unitPrice: 286 },
  ],
};

describe('computeCartHash', () => {
  it('is a stable 64-char hex digest', () => {
    const h = computeCartHash(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(computeCartHash(base)).toBe(h);
  });

  it('is order-independent', () => {
    expect(computeCartHash({ ...base, items: [...base.items].reverse() })).toBe(computeCartHash(base));
  });

  it('changes when quantity, price, address, restaurant or user changes', () => {
    const h = computeCartHash(base);
    expect(computeCartHash({ ...base, items: [{ ...base.items[0], quantity: 2 }, base.items[1]] })).not.toBe(h);
    expect(computeCartHash({ ...base, items: [{ ...base.items[0], unitPrice: 344 }, base.items[1]] })).not.toBe(h);
    expect(computeCartHash({ ...base, addressText: '221B Baker Street' })).not.toBe(h);
    expect(computeCartHash({ ...base, restaurantId: 'R002' })).not.toBe(h);
    expect(computeCartHash({ ...base, userId: 'u2' })).not.toBe(h);
  });
});
