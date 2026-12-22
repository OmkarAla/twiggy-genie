import { z } from 'zod';
import { ALLERGENS, CITIES, DIETS } from '@/lib/config';
import { getDb } from '@/lib/db/client';
import { signUp, toProfileView } from '@/lib/auth/users';
import { sessionCookie } from '@/lib/auth/current-user';
import { handleRouteError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  email: z.string().min(3),
  password: z.string().min(8),
  name: z.string().min(1),
  city: z.enum(CITIES),
  address_text: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)).optional(),
  budget: z.number().int().positive().optional(),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const body = parseBody(schema, await readJson(req));
    const { user, sessionToken } = await signUp(getDb(), {
      email: body.email,
      password: body.password,
      name: body.name,
      city: body.city,
      addressText: body.address_text,
      lat: body.lat,
      lng: body.lng,
      diet: body.diet,
      allergens: body.allergens,
      budget: body.budget,
    });
    return jsonOk({ ok: true, user: toProfileView(user) }, 201, { 'Set-Cookie': sessionCookie(sessionToken) });
  } catch (e) {
    return handleRouteError(e);
  }
}
