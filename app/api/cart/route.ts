import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { clearCart, getCartView } from '@/lib/commerce/cart';
import { handleRouteError, jsonError, jsonOk } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to view your cart.', 401);
    return jsonOk({ ok: true, cart: await getCartView(db, user.id) });
  } catch (e) {
    return handleRouteError(e);
  }
}

export async function DELETE(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to clear your cart.', 401);
    return jsonOk(await clearCart(db, user.id));
  } catch (e) {
    return handleRouteError(e);
  }
}
