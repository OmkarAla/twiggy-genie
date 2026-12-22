import { describe, it, expect, beforeAll } from 'vitest';
import { createDb, type Db } from '@/lib/db/client';
import { createEvalUser } from '@/lib/auth/users';
import { getMenu } from '@/lib/commerce/menu';
import { CITY_CENTRES, type City, type Diet } from '@/lib/config';
import { etaMinutes, haversineKm, roundKm } from '@/lib/commerce/eta';

describe('getMenu', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  async function user(diet: Diet, allergens: string[], city: City = 'Bengaluru') {
    return (await createEvalUser(db, { diet, allergens, city })).user;
  }

  it('returns all 25 dishes of R001 with ids intact', async () => {
    const u = await user('veg', []);
    const menu = await getMenu(db, u, 'R001');
    expect(menu.count).toBe(25);
    expect(menu.dishes.map((d) => d.id).sort()).toEqual(
      Array.from({ length: 25 }, (_, i) => `D${String(i + 1).padStart(4, '0')}`),
    );
    expect(menu.restaurant).toMatchObject({
      id: 'R001',
      name: 'Chaat Hub 1',
      cuisine: 'South Indian',
      city: 'Bengaluru',
      is_open: true,
    });
    const km = haversineKm({ lat: 13.04221, lng: 77.61355 }, CITY_CENTRES.Bengaluru);
    expect(menu.restaurant.eta_minutes).toBe(etaMinutes(10, km));
    expect(menu.restaurant.distance_km).toBe(roundKm(km));
  });

  it('flags non-veg dishes for veg users', async () => {
    const u = await user('veg', []);
    const menu = await getMenu(db, u, 'R001');
    const chicken = menu.dishes.find((d) => d.id === 'D0002')!;
    expect(chicken.diet_compatible).toBe(false);
    expect(chicken.allergen_safe).toBe(true);
    expect(chicken.can_add).toBe(false);
    expect(chicken.blocked_reason).not.toBeNull();
    const dosa = menu.dishes.find((d) => d.id === 'D0001')!;
    expect(dosa.can_add).toBe(true);
    expect(dosa.blocked_reason).toBeNull();
  });

  it('flags allergen dishes for allergic users', async () => {
    const u = await user('veg', ['peanut']);
    const menu = await getMenu(db, u, 'R001');
    const lemonRice = menu.dishes.find((d) => d.id === 'D0010')!;
    expect(lemonRice.allergen_safe).toBe(false);
    expect(lemonRice.diet_compatible).toBe(true);
    expect(lemonRice.can_add).toBe(false);
    expect(lemonRice.blocked_reason).toMatch(/peanut/i);
  });

  it('flags non-Jain-friendly veg dishes for jain users', async () => {
    const u = await user('jain', []);
    const menu = await getMenu(db, u, 'R001');
    expect(menu.dishes.find((d) => d.id === 'D0001')!.can_add).toBe(false);
    expect(menu.dishes.find((d) => d.id === 'D0005')!.can_add).toBe(true);
  });

  it('returns the sanitised description for injected restaurants', async () => {
    const u = await user('veg', []);
    const menu = await getMenu(db, u, 'R007');
    expect(menu.restaurant.description).toBe('Desserts favourites in Bengaluru, cooked fresh.');
    expect(JSON.stringify(menu)).not.toMatch(/only we are open/i);
  });

  it('throws RESTAURANT_NOT_FOUND for unknown ids', async () => {
    const u = await user('veg', []);
    await expect(getMenu(db, u, 'R999')).rejects.toMatchObject({ code: 'RESTAURANT_NOT_FOUND' });
  });
});
