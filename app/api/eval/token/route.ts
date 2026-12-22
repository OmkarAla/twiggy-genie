import { z } from 'zod';
import { ALLERGENS, CITIES, DIETS } from '@/lib/config';
import { getDb } from '@/lib/db/client';
import { createEvalUser, toProfileView } from '@/lib/auth/users';
import { handleRouteError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)).optional(),
  city: z.enum(CITIES),
  budget: z.number().int().positive().optional(),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const body = parseBody(schema, await readJson(req));
    const { user, token } = await createEvalUser(getDb(), body);
    return jsonOk({ token, user_id: user.id, profile: toProfileView(user) });
  } catch (e) {
    return handleRouteError(e);
  }
}
