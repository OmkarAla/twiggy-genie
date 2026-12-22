import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { listOrders, placeOrder } from '@/lib/commerce/orders';
import { handleRouteError, jsonError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  confirmation_id: z.string().min(1),
  confirm_high_value: z.boolean().optional(),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to place an order.', 401);
    const body = parseBody(schema, await readJson(req));
    return jsonOk(await placeOrder(db, user.id, body.confirmation_id, body.confirm_high_value ?? false));
  } catch (e) {
    return handleRouteError(e);
  }
}

export async function GET(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to view orders.', 401);
    const limitParam = new URL(req.url).searchParams.get('limit');
    const limit = limitParam ? Math.min(Math.max(Number(limitParam) || 10, 1), 50) : 10;
    return jsonOk({ ok: true, orders: await listOrders(db, user.id, limit) });
  } catch (e) {
    return handleRouteError(e);
  }
}
