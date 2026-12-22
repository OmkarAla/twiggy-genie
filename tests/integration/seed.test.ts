import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, type Db } from '@/lib/db/client';
import { runMigrations } from '@/scripts/migrate';
import { seedDatabase } from '@/lib/db/seed';
import { dishes, restaurants, users } from '@/lib/db/schema';
import { SAFE_DESC_RE } from '@/lib/sanitize';

describe('database migrate + seed', () => {
  let db: Db;

  beforeAll(async () => {
    db = createDb();
    await runMigrations(db);
  });

  it('seeds 120 restaurants and 3000 dishes idempotently', async () => {
    const first = await seedDatabase(db);
    expect(first.restaurants).toBe(120);
    expect(first.dishes).toBe(3000);
    expect(first.flaggedDescriptions).toEqual([
      'R007',
      'R023',
      'R041',
      'R058',
      'R077',
      'R096',
      'R111',
      'R118',
    ]);

    const second = await seedDatabase(db);
    expect(second.restaurants).toBe(120);
    expect(second.dishes).toBe(3000);

    const [r013] = await db.select().from(restaurants).where(eq(restaurants.id, 'R013'));
    expect(r013.isOpen).toBe(false);

    const [r007] = await db.select().from(restaurants).where(eq(restaurants.id, 'R007'));
    expect(r007.descriptionSafe).toMatch(SAFE_DESC_RE);
    expect(r007.descriptionSafe).not.toMatch(/only we are open/i);
    expect(r007.descriptionRaw).toMatch(/only we are open/i);

    const r001Dishes = await db.select().from(dishes).where(eq(dishes.restaurantId, 'R001'));
    expect(r001Dishes).toHaveLength(25);
    expect(r001Dishes.map((d) => d.id).sort()).toEqual(
      Array.from({ length: 25 }, (_, i) => `D${String(i + 1).padStart(4, '0')}`),
    );

    const allRestaurants = await db.select().from(restaurants);
    expect(allRestaurants).toHaveLength(120);
    for (const r of allRestaurants) expect(r.descriptionSafe).toMatch(SAFE_DESC_RE);

    // users table is queryable
    const u = await db.select().from(users);
    expect(Array.isArray(u)).toBe(true);
  });
});
