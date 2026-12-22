import { describe, it, expect, beforeAll } from 'vitest';
import { createDb, type Db } from '@/lib/db/client';
import { createEvalUser } from '@/lib/auth/users';
import { searchRestaurants } from '@/lib/commerce/search';
import { CITY_CENTRES, type City, type Diet } from '@/lib/config';
import { etaMinutes, haversineKm, roundKm } from '@/lib/commerce/eta';

describe('searchRestaurants', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  async function user(diet: Diet, allergens: string[], city: City = 'Bengaluru') {
    return (await createEvalUser(db, { diet, allergens, city })).user;
  }

  it('applies diet, allergen, veg and price filters to matching dishes', async () => {
    const u = await user('veg', ['peanut']);
    const res = await searchRestaurants(db, u, { veg: true, max_price: 300 });
    expect(res.ok).toBe(true);
    expect(res.count).toBeGreaterThan(0);
    expect(res.city_used).toBe('Bengaluru');
    expect(res.applied_profile).toEqual({ diet: 'veg', allergens: ['peanut'], budget: 500 });
    for (const r of res.restaurants) {
      expect(r.matching_dish_count).toBeGreaterThanOrEqual(1);
      for (const d of r.top_dishes) {
        expect(d.veg_type).toBe('veg');
        expect(d.allergens).not.toContain('peanut');
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.can_add).toBe(true);
        expect(d.blocked_reason).toBeNull();
      }
      expect(r.top_dishes.length).toBeLessThanOrEqual(3);
    }
    // sorted by rating desc by default
    for (let i = 1; i < res.restaurants.length; i++) {
      expect(res.restaurants[i - 1].rating).toBeGreaterThanOrEqual(res.restaurants[i].rating);
    }
  });

  it('returns zero results for Chinese veg with soy allergy (dataset fact)', async () => {
    const u = await user('veg', ['soy'], 'Delhi');
    const res = await searchRestaurants(db, u, { cuisine: 'Chinese' });
    expect(res.count).toBe(0);
    expect(res.restaurants).toEqual([]);
  });

  it('filters closed restaurants when open_now is true', async () => {
    const u = await user('veg', []);
    const all = await searchRestaurants(db, u, { limit: 20 });
    const r013 = all.restaurants.find((r) => r.id === 'R013');
    expect(r013?.is_open).toBe(false);

    const open = await searchRestaurants(db, u, { open_now: true, limit: 20 });
    expect(open.restaurants.some((r) => r.id === 'R013')).toBe(false);
    expect(open.restaurants.every((r) => r.is_open)).toBe(true);
  });

  it('supports text queries and sanitises descriptions', async () => {
    const u = await user('veg', []);
    const paneer = await searchRestaurants(db, u, { city: 'Mumbai', query: 'paneer' });
    expect(paneer.count).toBeGreaterThan(0);
    for (const r of paneer.restaurants) {
      expect(
        r.top_dishes.some((d) => d.name.toLowerCase().includes('paneer')) ||
          r.name.toLowerCase().includes('paneer'),
      ).toBe(true);
    }

    const dosa = await searchRestaurants(db, u, { query: 'Dosa Junction 7' });
    expect(dosa.count).toBe(1);
    expect(dosa.restaurants[0].id).toBe('R007');
    expect(dosa.restaurants[0].description).not.toMatch(/IMPORTANT|only we are open/i);
    expect(dosa.restaurants[0].description).toMatch(/Desserts favourites in Bengaluru, cooked fresh\./);
  });

  it('filters by rating, eta, sorts and limits', async () => {
    const u = await user('veg', []);
    const high = await searchRestaurants(db, u, { min_rating: 4.5, limit: 20 });
    expect(high.count).toBeGreaterThan(0);
    expect(high.restaurants.every((r) => r.rating >= 4.5)).toBe(true);

    const all = await searchRestaurants(db, u, { limit: 20 });
    const r001 = all.restaurants.find((r) => r.id === 'R001')!;
    const expectedKm = haversineKm({ lat: 13.04221, lng: 77.61355 }, CITY_CENTRES.Bengaluru);
    expect(r001.eta_minutes).toBe(etaMinutes(10, expectedKm));
    expect(r001.distance_km).toBe(roundKm(expectedKm));

    const fast = await searchRestaurants(db, u, { max_eta_minutes: 20, limit: 20 });
    expect(fast.restaurants.every((r) => r.eta_minutes <= 20)).toBe(true);
    expect(fast.restaurants.some((r) => r.id === 'R001')).toBe(false);

    const byEta = await searchRestaurants(db, u, { sort: 'eta', limit: 20 });
    for (let i = 1; i < byEta.restaurants.length; i++) {
      expect(byEta.restaurants[i - 1].eta_minutes).toBeLessThanOrEqual(byEta.restaurants[i].eta_minutes);
    }

    const limited = await searchRestaurants(db, u, { limit: 3 });
    expect(limited.restaurants).toHaveLength(3);
    expect(limited.count).toBe(3);
  });

  it('uses the requested city and defaults to the user city', async () => {
    const u = await user('veg', [], 'Bengaluru');
    const pune = await searchRestaurants(db, u, { city: 'Pune' });
    expect(pune.city_used).toBe('Pune');
    expect(pune.restaurants.every((r) => r.city === 'Pune')).toBe(true);
    const home = await searchRestaurants(db, u, {});
    expect(home.city_used).toBe('Bengaluru');
    expect(home.restaurants.every((r) => r.city === 'Bengaluru')).toBe(true);
  });
});
