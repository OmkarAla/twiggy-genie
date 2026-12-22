import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { searchRestaurants } from '@/lib/commerce/search';
import { parseSearchQuery } from '@/lib/http-query';
import { handleRouteError, jsonError, jsonOk } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to search restaurants.', 401);
    const url = new URL(req.url);
    const params = parseSearchQuery(url.searchParams);
    const result = await searchRestaurants(db, user, params);
    return jsonOk(result);
  } catch (e) {
    return handleRouteError(e);
  }
}
