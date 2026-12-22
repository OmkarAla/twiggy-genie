import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { Db } from './client';
import { dishes, restaurants } from './schema';
import { sanitizeDescription } from '../sanitize';

export type SeedRestaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
};

export type SeedDish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

function readJson<T>(file: string): T[] {
  const full = path.join(process.cwd(), 'data', file);
  return JSON.parse(fs.readFileSync(full, 'utf8')) as T[];
}

export function loadSeedData(): { restaurants: SeedRestaurant[]; dishes: SeedDish[] } {
  return { restaurants: readJson<SeedRestaurant>('restaurants.json'), dishes: readJson<SeedDish>('dishes.json') };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function seedDatabase(
  db: Db,
): Promise<{ restaurants: number; dishes: number; flaggedDescriptions: string[] }> {
  const { restaurants: seedRestaurants, dishes: seedDishes } = loadSeedData();
  const flagged: string[] = [];

  const restaurantRows = seedRestaurants.map((r) => {
    const safe = sanitizeDescription(r.description, r.cuisine, r.city);
    if (safe.flagged) flagged.push(r.id);
    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      descriptionRaw: r.description,
      descriptionSafe: safe.text,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    };
  });

  for (const part of chunk(restaurantRows, 500)) {
    await db
      .insert(restaurants)
      .values(part)
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          descriptionRaw: sql`excluded.description_raw`,
          descriptionSafe: sql`excluded.description_safe`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          openHours: sql`excluded.open_hours`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });
  }

  const dishRows = seedDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: d.allergens,
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));

  for (const part of chunk(dishRows, 500)) {
    await db
      .insert(dishes)
      .values(part)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  return { restaurants: restaurantRows.length, dishes: dishRows.length, flaggedDescriptions: flagged.sort() };
}
