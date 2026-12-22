export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export type City = (typeof CITIES)[number];

export const CITY_CENTRES: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const HIGH_VALUE_THRESHOLD = 2000;
export const TRAVEL_SPEED_KMPH = 20;
export const MAX_ITEM_QTY = 20;
export const SESSION_COOKIE = 'tg_session';
export const DEFAULT_BUDGET = 500;
export const SESSION_TTL_DAYS = 30;

export type SimTimings = { accept: number; prepare: number; out: number; deliver: number };

function envSeconds(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Simulator offsets in seconds, absolute from placed_at. Read at call time so tests can override. */
export function getSimTimings(): SimTimings {
  return {
    accept: envSeconds('SIM_ACCEPT_SECONDS', 20),
    prepare: envSeconds('SIM_PREPARE_SECONDS', 60),
    out: envSeconds('SIM_OUT_SECONDS', 150),
    deliver: envSeconds('SIM_DELIVER_SECONDS', 300),
  };
}

export function getConfirmTtlSeconds(): number {
  return envSeconds('CONFIRM_TTL_SECONDS', 600);
}

export function getAppUrl(): string {
  return (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
}
