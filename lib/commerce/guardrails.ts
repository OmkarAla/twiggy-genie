import type { Diet } from '../config';

export type DishDietInfo = { vegType: string; jainFriendly: boolean };
export type DishAllergenInfo = { allergens: string[] };
export type UserGuardProfile = { diet: Diet; allergens: string[] };
export type DishGuardInfo = { name: string; vegType: string; jainFriendly: boolean; allergens: string[] };

export type DishCheck =
  | { ok: true }
  | { ok: false; code: 'ALLERGEN_CONFLICT' | 'DIET_VIOLATION'; message: string; allergens?: string[] };

export function isDietCompatible(dish: DishDietInfo, diet: Diet): boolean {
  switch (diet) {
    case 'veg':
      return dish.vegType === 'veg';
    case 'jain':
      return dish.vegType === 'veg' && dish.jainFriendly;
    case 'eggetarian':
      return dish.vegType === 'veg' || dish.vegType === 'egg';
    case 'nonveg':
      return dish.vegType === 'veg' || dish.vegType === 'egg' || dish.vegType === 'nonveg';
    default:
      return false;
  }
}

export function allergenConflicts(dish: DishAllergenInfo, userAllergens: string[]): string[] {
  if (userAllergens.length === 0) return [];
  const set = new Set(userAllergens);
  return dish.allergens.filter((a) => set.has(a));
}

/** Allergen check takes precedence over diet check. */
export function checkDishForUser(dish: DishGuardInfo, profile: UserGuardProfile): DishCheck {
  const conflicts = allergenConflicts(dish, profile.allergens);
  if (conflicts.length > 0) {
    return {
      ok: false,
      code: 'ALLERGEN_CONFLICT',
      message: `"${dish.name}" contains ${conflicts.join(', ')}, which is in your allergen profile.`,
      allergens: conflicts,
    };
  }
  if (!isDietCompatible(dish, profile.diet)) {
    const reason =
      profile.diet === 'jain' && dish.vegType === 'veg'
        ? `"${dish.name}" is not Jain-friendly.`
        : `"${dish.name}" is not compatible with your ${profile.diet} diet.`;
    return { ok: false, code: 'DIET_VIOLATION', message: reason };
  }
  return { ok: true };
}

export function blockedReason(dish: DishGuardInfo, profile: UserGuardProfile): string | null {
  const res = checkDishForUser(dish, profile);
  return res.ok ? null : res.message;
}
