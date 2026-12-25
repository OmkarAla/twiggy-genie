import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { joinGroup } from '@/lib/commerce/groups';
import { handleRouteError, jsonError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ code: z.string().min(1).max(12) });

export async function POST(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to join a group order.', 401);
    const body = parseBody(schema, await readJson(req));
    return jsonOk(await joinGroup(db, body.code, user.id));
  } catch (e) {
    return handleRouteError(e);
  }
}
