import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { updateCartItem } from '@/lib/commerce/cart';
import { handleRouteError, jsonError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const patchSchema = z.object({ quantity: z.number().int().min(0).max(20) });

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ dishId: string }> },
): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to edit your cart.', 401);
    const { dishId } = await ctx.params;
    const body = parseBody(patchSchema, await readJson(req));
    return jsonOk(await updateCartItem(db, user.id, dishId, body.quantity));
  } catch (e) {
    return handleRouteError(e);
  }
}

export async function DELETE(
  req: Request,
  ctx: { params: Promise<{ dishId: string }> },
): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to edit your cart.', 401);
    const { dishId } = await ctx.params;
    return jsonOk(await updateCartItem(db, user.id, dishId, 0));
  } catch (e) {
    return handleRouteError(e);
  }
}
