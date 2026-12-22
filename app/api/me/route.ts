import { z } from 'zod';
import { ALLERGENS, CITIES, DIETS } from '@/lib/config';
import { getDb } from '@/lib/db/client';
import { toProfileView, updateProfile } from '@/lib/auth/users';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { handleRouteError, jsonError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  name: z.string().min(1).optional(),
  city: z.enum(CITIES).optional(),
  address_text: z.string().min(1).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  diet: z.enum(DIETS).optional(),
  allergens: z.array(z.enum(ALLERGENS)).optional(),
  budget: z.number().int().positive().optional(),
});

export async function GET(req: Request): Promise<Response> {
  try {
    const user = await getAuthUser(getDb(), req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to view your profile.', 401);
    return jsonOk({ ok: true, user: toProfileView(user) });
  } catch (e) {
    return handleRouteError(e);
  }
}

export async function PATCH(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to update your profile.', 401);
    const body = parseBody(patchSchema, await readJson(req));
    const updated = await updateProfile(db, user.id, {
      name: body.name,
      city: body.city,
      addressText: body.address_text,
      lat: body.lat,
      lng: body.lng,
      diet: body.diet,
      allergens: body.allergens,
      budget: body.budget,
    });
    return jsonOk({ ok: true, user: toProfileView(updated) });
  } catch (e) {
    return handleRouteError(e);
  }
}
