import { getDb } from '@/lib/db/client';
import { deleteSession } from '@/lib/auth/users';
import { clearSessionCookie, getCookie } from '@/lib/auth/current-user';
import { SESSION_COOKIE } from '@/lib/config';
import { handleRouteError, jsonOk } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  try {
    const raw = getCookie(req, SESSION_COOKIE);
    if (raw) await deleteSession(getDb(), raw);
    return jsonOk({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  } catch (e) {
    return handleRouteError(e);
  }
}
