import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { closeGroup } from '@/lib/commerce/groups';
import { handleRouteError, jsonError, jsonOk } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  ctx: { params: Promise<{ code: string }> },
): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to manage a group order.', 401);
    const { code } = await ctx.params;
    return jsonOk(await closeGroup(db, code, user.id));
  } catch (e) {
    return handleRouteError(e);
  }
}
