import { describe, it, expect } from 'vitest';
import {
  isDietCompatible,
  allergenConflicts,
  checkDishForUser,
  blockedReason,
} from '@/lib/commerce/guardrails';

const vegJain = { vegType: 'veg', jainFriendly: true };
const vegOnly = { vegType: 'veg', jainFriendly: false };
const egg = { vegType: 'egg', jainFriendly: false };
const nonveg = { vegType: 'nonveg', jainFriendly: false };

describe('isDietCompatible', () => {
  it('veg accepts only veg', () => {
    expect(isDietCompatible(vegOnly, 'veg')).toBe(true);
    expect(isDietCompatible(egg, 'veg')).toBe(false);
    expect(isDietCompatible(nonveg, 'veg')).toBe(false);
  });
  it('jain requires veg and jainFriendly', () => {
    expect(isDietCompatible(vegJain, 'jain')).toBe(true);
    expect(isDietCompatible(vegOnly, 'jain')).toBe(false);
    expect(isDietCompatible(nonveg, 'jain')).toBe(false);
  });
  it('eggetarian accepts veg and egg, not nonveg', () => {
    expect(isDietCompatible(vegOnly, 'eggetarian')).toBe(true);
    expect(isDietCompatible(egg, 'eggetarian')).toBe(true);
    expect(isDietCompatible(nonveg, 'eggetarian')).toBe(false);
  });
  it('nonveg accepts everything', () => {
    expect(isDietCompatible(vegOnly, 'nonveg')).toBe(true);
    expect(isDietCompatible(egg, 'nonveg')).toBe(true);
    expect(isDietCompatible(nonveg, 'nonveg')).toBe(true);
  });
});

describe('allergenConflicts', () => {
  it('returns the intersecting allergens', () => {
    expect(allergenConflicts({ allergens: ['peanut', 'dairy'] }, ['peanut'])).toEqual(['peanut']);
    expect(allergenConflicts({ allergens: [] }, ['peanut'])).toEqual([]);
  });
});

describe('checkDishForUser', () => {
  it('blocks allergen conflicts', () => {
    const res = checkDishForUser(
      { name: 'Lemon Rice', vegType: 'veg', jainFriendly: true, allergens: ['peanut'] },
      { diet: 'veg', allergens: ['peanut'] },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('ALLERGEN_CONFLICT');
      expect(res.allergens).toEqual(['peanut']);
      expect(res.message).toContain('Lemon Rice');
    }
  });

  it('blocks diet violations', () => {
    const res = checkDishForUser(
      { name: 'Chettinad Chicken', vegType: 'nonveg', jainFriendly: false, allergens: [] },
      { diet: 'veg', allergens: [] },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('DIET_VIOLATION');
  });

  it('checks allergen before diet when both fail', () => {
    const res = checkDishForUser(
      { name: 'Peanut Chicken', vegType: 'nonveg', jainFriendly: false, allergens: ['peanut'] },
      { diet: 'veg', allergens: ['peanut'] },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('ALLERGEN_CONFLICT');
  });

  it('accepts compatible dishes', () => {
    expect(
      checkDishForUser(
        { name: 'Idli Sambar', vegType: 'veg', jainFriendly: true, allergens: [] },
        { diet: 'jain', allergens: ['dairy'] },
      ),
    ).toEqual({ ok: true });
  });
});

describe('blockedReason', () => {
  it('is null for ok and a message otherwise', () => {
    const profile = { diet: 'veg' as const, allergens: ['peanut'] };
    expect(
      blockedReason({ name: 'Idli', vegType: 'veg', jainFriendly: true, allergens: [] }, profile),
    ).toBeNull();
    expect(
      blockedReason({ name: 'Chicken', vegType: 'nonveg', jainFriendly: false, allergens: [] }, profile),
    ).toMatch(/veg/i);
  });
});
