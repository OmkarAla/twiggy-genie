import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { addToCart } from '@/lib/commerce/cart';
import { handleRouteError, jsonError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).optional(),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to edit your cart.', 401);
    const body = parseBody(schema, await readJson(req));
    return jsonOk(await addToCart(db, user.id, body.dish_id, body.quantity ?? 1));
  } catch (e) {
    return handleRouteError(e);
  }
}
