import { describe, it, expect, beforeAll } from 'vitest';
import { createDb, type Db } from '@/lib/db/client';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import {
  createEvalUser,
  createSession,
  getUserByBearerToken,
  getUserBySessionToken,
  logIn,
  mintEphemeralToken,
  revokeToken,
  signUp,
  updateProfile,
} from '@/lib/auth/users';
import { CommerceError } from '@/lib/commerce/errors';
import { CITY_CENTRES } from '@/lib/config';

describe('auth core', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  it('hashes and verifies passwords', async () => {
    const stored = await hashPassword('correct horse battery');
    expect(stored).toMatch(/^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('wrong password', stored)).toBe(false);
  });

  it('creates fresh eval users each call with distinct tokens', async () => {
    const profile = { diet: 'veg' as const, allergens: ['peanut'], city: 'Pune' as const, budget: 400 };
    const a = await createEvalUser(db, profile);
    const b = await createEvalUser(db, profile);
    expect(a.user.id).not.toBe(b.user.id);
    expect(a.token).not.toBe(b.token);
    expect(a.token).toMatch(/^tg_[0-9a-f]{48}$/);
    expect(a.user.diet).toBe('veg');
    expect(a.user.allergens).toEqual(['peanut']);
    expect(a.user.defaultBudget).toBe(400);
    expect(a.user.isEval).toBe(true);
    expect(a.user.lat).toBe(CITY_CENTRES.Pune.lat);
    expect(a.user.lng).toBe(CITY_CENTRES.Pune.lng);
    const resolved = await getUserByBearerToken(db, a.token);
    expect(resolved?.id).toBe(a.user.id);
    expect(await getUserByBearerToken(db, a.token + 'x')).toBeNull();
    expect(await getUserByBearerToken(db, 'not-a-token')).toBeNull();
  });

  it('normalises diet, city and allergen variants without failing the profile', async () => {
    const a = await createEvalUser(db, {
      diet: 'Non-Veg',
      allergens: ['Peanuts', 'tree nuts', 'sesame'],
      city: 'bangalore',
    });
    expect(a.user.diet).toBe('nonveg');
    expect(a.user.city).toBe('Bengaluru');
    expect(a.user.allergens).toEqual(['peanut', 'tree_nut', 'sesame']);
    expect(a.user.lat).toBe(CITY_CENTRES.Bengaluru.lat);

    const b = await createEvalUser(db, { diet: 'vegetarian', city: 'New Delhi', allergens: ['soya', 'EGG'] });
    expect(b.user.diet).toBe('veg');
    expect(b.user.city).toBe('Delhi');
    expect(b.user.allergens).toEqual(['soy', 'egg']);

    await expect(
      createEvalUser(db, { diet: 'keto', city: 'Pune' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      createEvalUser(db, { diet: 'veg', city: 'Atlantis' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('expires and revokes ephemeral tokens', async () => {
    const { user } = await createEvalUser(db, { diet: 'veg', city: 'Delhi' });
    const eph = await mintEphemeralToken(db, user.id, 1);
    expect((await getUserByBearerToken(db, eph.raw))?.id).toBe(user.id);
    await new Promise((r) => setTimeout(r, 1100));
    expect(await getUserByBearerToken(db, eph.raw)).toBeNull();

    const eph2 = await mintEphemeralToken(db, user.id, 300);
    await revokeToken(db, eph2.tokenId);
    expect(await getUserByBearerToken(db, eph2.raw)).toBeNull();
  });

  it('signs up, logs in and resolves sessions', async () => {
    const email = `signup-${Date.now()}@example.com`;
    const created = await signUp(db, {
      email: email.toUpperCase(),
      password: 'password123',
      name: 'Asha',
      city: 'Bengaluru',
      diet: 'jain',
      allergens: ['dairy'],
      budget: 350,
    });
    expect(created.user.email).toBe(email.toLowerCase());
    expect(created.sessionToken).toMatch(/^tg_/);
    expect(created.user.addressText).toBe('Bengaluru City Centre');
    expect(created.user.defaultBudget).toBe(350);

    const resolved = await getUserBySessionToken(db, created.sessionToken);
    expect(resolved?.id).toBe(created.user.id);

    await expect(
      signUp(db, { email, password: 'password123', name: 'Dup', city: 'Pune', diet: 'veg' }),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });

    const loggedIn = await logIn(db, email, 'password123');
    expect(loggedIn.user.id).toBe(created.user.id);
    await expect(logIn(db, email, 'nope-nope')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(logIn(db, 'missing@example.com', 'password123')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });

    const s = await createSession(db, created.user.id);
    expect((await getUserBySessionToken(db, s.raw))?.id).toBe(created.user.id);
    expect(await getUserBySessionToken(db, 'tg_bogus')).toBeNull();
  });

  it('updates profile and moves coords when city changes', async () => {
    const { user } = await createEvalUser(db, { diet: 'veg', city: 'Delhi' });
    const moved = await updateProfile(db, user.id, { city: 'Pune', budget: 700, allergens: ['soy'] });
    expect(moved.city).toBe('Pune');
    expect(moved.lat).toBe(CITY_CENTRES.Pune.lat);
    expect(moved.lng).toBe(CITY_CENTRES.Pune.lng);
    expect(moved.defaultBudget).toBe(700);
    expect(moved.allergens).toEqual(['soy']);
    const same = await updateProfile(db, user.id, { name: 'Renamed' });
    expect(same.lat).toBe(CITY_CENTRES.Pune.lat);
    expect(same.name).toBe('Renamed');
    await expect(
      updateProfile(db, user.id, { diet: 'keto' as unknown as 'veg' }),
    ).rejects.toBeInstanceOf(CommerceError);
  });
});
