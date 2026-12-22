import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { logIn, toProfileView } from '@/lib/auth/users';
import { sessionCookie } from '@/lib/auth/current-user';
import { handleRouteError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  email: z.string().min(3),
  password: z.string().min(1),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const body = parseBody(schema, await readJson(req));
    const { user, sessionToken } = await logIn(getDb(), body.email, body.password);
    return jsonOk({ ok: true, user: toProfileView(user) }, 200, { 'Set-Cookie': sessionCookie(sessionToken) });
  } catch (e) {
    return handleRouteError(e);
  }
}
