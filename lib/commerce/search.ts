import { inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dishes, restaurants, type DishRow, type UserRow } from '../db/schema';
import type { City, Diet } from '../config';
import { etaMinutes, haversineKm, roundKm } from './eta';
import {
  allergenConflicts,
  checkDishForUser,
  isDietCompatible,
  type DishGuardInfo,
  type UserGuardProfile,
} from './guardrails';
import { userGuardProfile } from './cart';

export type DishView = {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  diet_compatible: boolean;
  allergen_safe: boolean;
  can_add: boolean;
  blocked_reason: string | null;
};

export type SearchParams = {
  city?: City;
  cuisine?: string;
  query?: string;
  veg?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  open_now?: boolean;
  sort?: 'rating' | 'eta' | 'price';
  limit?: number;
};

export type RestaurantSummary = {
  id: string;
  name: string;
  cuisine: string;
  city: string;
  rating: number;
  is_open: boolean;
  open_hours: string;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  description: string;
  matching_dish_count: number;
  top_dishes: DishView[];
};

export type SearchResult = {
  ok: true;
  count: number;
  city_used: City;
  applied_profile: { diet: Diet; allergens: string[]; budget: number };
  restaurants: RestaurantSummary[];
};

function guardInfo(dish: DishRow): DishGuardInfo {
  return { name: dish.name, vegType: dish.vegType, jainFriendly: dish.jainFriendly, allergens: dish.allergens };
}

export function toDishView(dish: DishRow, profile: UserGuardProfile): DishView {
  const check = checkDishForUser(guardInfo(dish), profile);
  return {
    id: dish.id,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    price: dish.price,
    prep_minutes: dish.prepMinutes,
    rating: dish.rating,
    diet_compatible: isDietCompatible(dish, profile.diet),
    allergen_safe: allergenConflicts(dish, profile.allergens).length === 0,
    can_add: check.ok,
    blocked_reason: check.ok ? null : check.message,
  };
}

export async function searchRestaurants(
  db: Db,
  user: UserRow,
  params: SearchParams,
): Promise<SearchResult> {
  const cityUsed = (params.city ?? user.city) as City;
  const profile = userGuardProfile(user);
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 20);

  const allRestaurants = await db.select().from(restaurants);
  const candidates = allRestaurants.filter((r) => {
    if (r.city !== cityUsed) return false;
    if (params.cuisine && r.cuisine.toLowerCase() !== params.cuisine.trim().toLowerCase()) return false;
    if (params.min_rating !== undefined && r.rating < params.min_rating) return false;
    if (params.open_now === true && !r.isOpen) return false;
    return true;
  });
  if (candidates.length === 0) {
    return {
      ok: true,
      count: 0,
      city_used: cityUsed,
      applied_profile: { diet: profile.diet, allergens: profile.allergens, budget: user.defaultBudget },
      restaurants: [],
    };
  }

  const allDishes = await db
    .select()
    .from(dishes)
    .where(
      inArray(
        dishes.restaurantId,
        candidates.map((r) => r.id),
      ),
    );
  const dishesByRestaurant = new Map<string, DishRow[]>();
  for (const d of allDishes) {
    const list = dishesByRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRestaurant.set(d.restaurantId, list);
  }

  const q = params.query?.trim().toLowerCase() ?? '';
  const scored: { summary: RestaurantSummary; minPrice: number }[] = [];

  for (const r of candidates) {
    const menu = dishesByRestaurant.get(r.id) ?? [];
    if (menu.length === 0) continue;

    const km = haversineKm(r, { lat: user.lat, lng: user.lng });
    const eta = etaMinutes(Math.min(...menu.map((d) => d.prepMinutes)), km);
    if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) continue;

    const restaurantMatchesQuery =
      q.length === 0 || r.name.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q);

    const qualifying = menu.filter((d) => {
      if (params.veg === true && d.vegType !== 'veg') return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      const view = toDishView(d, profile);
      if (!view.can_add) return false;
      if (q.length > 0 && !restaurantMatchesQuery && !d.name.toLowerCase().includes(q)) return false;
      return true;
    });
    if (qualifying.length === 0) continue;

    const top = [...qualifying]
      .sort((a, b) => b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id))
      .slice(0, 3)
      .map((d) => toDishView(d, profile));

    scored.push({
      minPrice: Math.min(...qualifying.map((d) => d.price)),
      summary: {
        id: r.id,
        name: r.name,
        cuisine: r.cuisine,
        city: r.city,
        rating: r.rating,
        is_open: r.isOpen,
        open_hours: r.openHours,
        price_band: r.priceBand,
        distance_km: roundKm(km),
        eta_minutes: eta,
        description: r.descriptionSafe,
        matching_dish_count: qualifying.length,
        top_dishes: top,
      },
    });
  }

  const sort = params.sort ?? 'rating';
  scored.sort((a, b) => {
    if (sort === 'eta') return a.summary.eta_minutes - b.summary.eta_minutes || b.summary.rating - a.summary.rating;
    if (sort === 'price') return a.minPrice - b.minPrice || b.summary.rating - a.summary.rating;
    return b.summary.rating - a.summary.rating || a.summary.eta_minutes - b.summary.eta_minutes;
  });

  const restaurantsOut = scored.slice(0, limit).map((s) => s.summary);
  return {
    ok: true,
    count: restaurantsOut.length,
    city_used: cityUsed,
    applied_profile: { diet: profile.diet, allergens: profile.allergens, budget: user.defaultBudget },
    restaurants: restaurantsOut,
  };
}
