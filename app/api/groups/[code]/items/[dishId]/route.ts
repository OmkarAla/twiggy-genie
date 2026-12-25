import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { updateGroupItem } from '@/lib/commerce/groups';
import { handleRouteError, jsonError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ quantity: z.number().int().min(0).max(20) });

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ code: string; dishId: string }> },
): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to edit your group order items.', 401);
    const { code, dishId } = await ctx.params;
    const body = parseBody(schema, await readJson(req));
    return jsonOk(await updateGroupItem(db, code, user.id, dishId, body.quantity));
  } catch (e) {
    return handleRouteError(e);
  }
}

export async function DELETE(
  req: Request,
  ctx: { params: Promise<{ code: string; dishId: string }> },
): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to edit your group order items.', 401);
    const { code, dishId } = await ctx.params;
    return jsonOk(await updateGroupItem(db, code, user.id, dishId, 0));
  } catch (e) {
    return handleRouteError(e);
  }
}
