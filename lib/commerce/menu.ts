import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dishes, restaurants, type UserRow } from '../db/schema';
import { etaMinutes, haversineKm, roundKm } from './eta';
import { userGuardProfile } from './cart';
import { toDishView, type DishView } from './search';
import { CommerceError, ERR } from './errors';

export type MenuResult = {
  ok: true;
  restaurant: {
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
  };
  dishes: DishView[];
  count: number;
};

export async function getMenu(db: Db, user: UserRow, restaurantId: string): Promise<MenuResult> {
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);
  if (!restaurant) {
    throw new CommerceError(ERR.RESTAURANT_NOT_FOUND, `No restaurant with id "${restaurantId}".`, 404);
  }

  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurant.id));
  const profile = userGuardProfile(user);
  const km = haversineKm(restaurant, { lat: user.lat, lng: user.lng });
  const minPrep = menu.length > 0 ? Math.min(...menu.map((d) => d.prepMinutes)) : 0;

  const views = menu
    .map((d) => toDishView(d, profile))
    .sort((a, b) => Number(b.can_add) - Number(a.can_add) || b.rating - a.rating || a.id.localeCompare(b.id));

  return {
    ok: true,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      cuisine: restaurant.cuisine,
      city: restaurant.city,
      rating: restaurant.rating,
      is_open: restaurant.isOpen,
      open_hours: restaurant.openHours,
      price_band: restaurant.priceBand,
      distance_km: roundKm(km),
      eta_minutes: etaMinutes(minPrep, km),
      description: restaurant.descriptionSafe,
    },
    dishes: views,
    count: views.length,
  };
}
