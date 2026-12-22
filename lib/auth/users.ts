import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { Db } from '../db/client';
import { apiTokens, sessions, users, type UserRow } from '../db/schema';
import {
  ALLERGENS,
  CITIES,
  CITY_CENTRES,
  DEFAULT_BUDGET,
  DIETS,
  SESSION_TTL_DAYS,
  type City,
  type Diet,
} from '../config';
import { CommerceError, ERR } from '../commerce/errors';
import { generateToken, hashToken } from './tokens';
import { hashPassword, verifyPassword } from './password';

export type SignUpInput = {
  email: string;
  password: string;
  name: string;
  city: City;
  addressText?: string;
  lat?: number;
  lng?: number;
  diet: Diet;
  allergens?: string[];
  budget?: number;
};

export type EvalProfileInput = {
  diet: Diet;
  allergens?: string[];
  city: City;
  budget?: number;
};

export type ProfileView = {
  id: string;
  name: string;
  email: string | null;
  city: City;
  address_text: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
};

export function toProfileView(u: UserRow): ProfileView {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    city: u.city as City,
    address_text: u.addressText,
    lat: u.lat,
    lng: u.lng,
    diet: u.diet as Diet,
    allergens: u.allergens,
    budget: u.defaultBudget,
  };
}

function assertDiet(diet: unknown): asserts diet is Diet {
  if (!DIETS.includes(diet as Diet)) {
    throw new CommerceError(ERR.INVALID_INPUT, `Unknown diet "${String(diet)}". Allowed: ${DIETS.join(', ')}.`);
  }
}

function assertCity(city: unknown): asserts city is City {
  if (!CITIES.includes(city as City)) {
    throw new CommerceError(ERR.INVALID_INPUT, `Unknown city "${String(city)}". Allowed: ${CITIES.join(', ')}.`);
  }
}

function normalizeAllergens(allergens: unknown): string[] {
  if (allergens === undefined) return [];
  if (!Array.isArray(allergens)) {
    throw new CommerceError(ERR.INVALID_INPUT, 'allergens must be an array.');
  }
  for (const a of allergens) {
    if (!ALLERGENS.includes(a as (typeof ALLERGENS)[number])) {
      throw new CommerceError(ERR.INVALID_INPUT, `Unknown allergen "${String(a)}". Allowed: ${ALLERGENS.join(', ')}.`);
    }
  }
  return [...new Set(allergens as string[])];
}

function normalizeBudget(budget: unknown): number {
  if (budget === undefined || budget === null) return DEFAULT_BUDGET;
  if (typeof budget !== 'number' || !Number.isInteger(budget) || budget <= 0) {
    throw new CommerceError(ERR.INVALID_INPUT, 'budget must be a positive integer.');
  }
  return budget;
}

export async function createSession(
  db: Db,
  userId: string,
): Promise<{ raw: string; expiresAt: Date }> {
  const { raw, hash } = generateToken('tg');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({
    id: randomUUID(),
    userId,
    tokenHash: hash,
    expiresAt,
  });
  return { raw, expiresAt };
}

export async function deleteSession(db: Db, raw: string): Promise<void> {
  if (!raw) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(raw)));
}

export async function getUserBySessionToken(db: Db, raw: string): Promise<UserRow | null> {
  if (!raw) return null;
  const hash = hashToken(raw);
  const [session] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hash), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!session) return null;
  const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  return user ?? null;
}

export async function signUp(
  db: Db,
  input: SignUpInput,
): Promise<{ user: UserRow; sessionToken: string }> {
  const email = (input.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new CommerceError(ERR.INVALID_INPUT, 'A valid email is required.');
  }
  if (!input.password || input.password.length < 8) {
    throw new CommerceError(ERR.INVALID_INPUT, 'Password must be at least 8 characters.');
  }
  if (!input.name || !input.name.trim()) {
    throw new CommerceError(ERR.INVALID_INPUT, 'Name is required.');
  }
  assertCity(input.city);
  assertDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = normalizeBudget(input.budget);

  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing) throw new CommerceError(ERR.EMAIL_TAKEN, 'An account with this email already exists.', 409);

  const centre = CITY_CENTRES[input.city];
  const passwordHash = await hashPassword(input.password);
  const [user] = await db
    .insert(users)
    .values({
      id: randomUUID(),
      email,
      passwordHash,
      name: input.name.trim(),
      city: input.city,
      addressText: input.addressText?.trim() || `${input.city} City Centre`,
      lat: input.lat ?? centre.lat,
      lng: input.lng ?? centre.lng,
      diet: input.diet,
      allergens,
      defaultBudget: budget,
      isEval: false,
    })
    .returning();

  const session = await createSession(db, user.id);
  return { user, sessionToken: session.raw };
}

export async function logIn(
  db: Db,
  email: string,
  password: string,
): Promise<{ user: UserRow; sessionToken: string }> {
  const normalised = (email ?? '').trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, normalised)).limit(1);
  if (!user || !user.passwordHash || !(await verifyPassword(password ?? '', user.passwordHash))) {
    throw new CommerceError(ERR.INVALID_CREDENTIALS, 'Invalid email or password.', 401);
  }
  const session = await createSession(db, user.id);
  return { user, sessionToken: session.raw };
}

export async function createEvalUser(
  db: Db,
  input: EvalProfileInput,
): Promise<{ user: UserRow; token: string }> {
  assertDiet(input.diet);
  assertCity(input.city);
  const allergens = normalizeAllergens(input.allergens);
  const budget = normalizeBudget(input.budget);
  const centre = CITY_CENTRES[input.city];

  const [user] = await db
    .insert(users)
    .values({
      id: randomUUID(),
      email: `eval+${randomUUID()}@twiggy.test`,
      passwordHash: null,
      name: 'Eval User',
      city: input.city,
      addressText: `${input.city} City Centre`,
      lat: centre.lat,
      lng: centre.lng,
      diet: input.diet,
      allergens,
      defaultBudget: budget,
      isEval: true,
    })
    .returning();

  const { raw, hash } = generateToken('tg');
  await db.insert(apiTokens).values({
    id: randomUUID(),
    userId: user.id,
    tokenHash: hash,
    label: 'eval',
  });
  return { user, token: raw };
}

export async function getUserByBearerToken(db: Db, raw: string): Promise<UserRow | null> {
  if (!raw) return null;
  const hash = hashToken(raw);
  const now = new Date();
  const [row] = await db
    .select()
    .from(apiTokens)
    .where(
      and(
        eq(apiTokens.tokenHash, hash),
        isNull(apiTokens.revokedAt),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now)),
      ),
    )
    .limit(1);
  if (!row) return null;
  const [user] = await db.select().from(users).where(eq(users.id, row.userId)).limit(1);
  if (!user) return null;
  await db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.id));
  return user;
}

export async function mintEphemeralToken(
  db: Db,
  userId: string,
  ttlSeconds = 300,
): Promise<{ raw: string; tokenId: string }> {
  const { raw, hash } = generateToken('tg');
  const tokenId = randomUUID();
  await db.insert(apiTokens).values({
    id: tokenId,
    userId,
    tokenHash: hash,
    label: 'genie-web',
    expiresAt: new Date(Date.now() + ttlSeconds * 1000),
  });
  return { raw, tokenId };
}

export async function revokeToken(db: Db, tokenId: string): Promise<void> {
  await db.update(apiTokens).set({ revokedAt: new Date() }).where(eq(apiTokens.id, tokenId));
}

export type ProfilePatch = Partial<
  Pick<SignUpInput, 'name' | 'city' | 'addressText' | 'lat' | 'lng' | 'diet' | 'allergens' | 'budget'>
>;

export async function updateProfile(db: Db, userId: string, patch: ProfilePatch): Promise<UserRow> {
  const updates: Partial<typeof users.$inferInsert> = {};

  if (patch.name !== undefined) {
    if (!patch.name.trim()) throw new CommerceError(ERR.INVALID_INPUT, 'Name cannot be empty.');
    updates.name = patch.name.trim();
  }
  if (patch.diet !== undefined) {
    assertDiet(patch.diet);
    updates.diet = patch.diet;
  }
  if (patch.allergens !== undefined) updates.allergens = normalizeAllergens(patch.allergens);
  if (patch.budget !== undefined) updates.defaultBudget = normalizeBudget(patch.budget);
  if (patch.city !== undefined) {
    assertCity(patch.city);
    updates.city = patch.city;
    if (patch.lat === undefined && patch.lng === undefined) {
      const centre = CITY_CENTRES[patch.city];
      updates.lat = centre.lat;
      updates.lng = centre.lng;
    }
  }
  if (patch.addressText !== undefined) {
    const text = patch.addressText.trim();
    if (!text) throw new CommerceError(ERR.INVALID_INPUT, 'Address cannot be empty.');
    updates.addressText = text;
  }
  if (patch.lat !== undefined) updates.lat = patch.lat;
  if (patch.lng !== undefined) updates.lng = patch.lng;

  if (Object.keys(updates).length === 0) {
    const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) throw new CommerceError(ERR.UNAUTHORIZED, 'User not found.', 404);
    return existing;
  }

  const [updated] = await db.update(users).set(updates).where(eq(users.id, userId)).returning();
  if (!updated) throw new CommerceError(ERR.UNAUTHORIZED, 'User not found.', 404);
  return updated;
}
