import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { createEvalUser, toProfileView } from '@/lib/auth/users';
import { handleRouteError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Values are normalised in lib/auth/users.ts (case, spacing, common aliases like
// "non-veg" / "bangalore" / "peanuts"), so the schema only enforces shapes.
const schema = z.object({
  diet: z.string().min(1),
  allergens: z.array(z.string()).optional(),
  city: z.string().min(1),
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
