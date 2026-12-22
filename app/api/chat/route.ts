import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { ERR } from '@/lib/commerce/errors';
import { runGenieJson, runGenieStream } from '@/lib/agent/genie';
import { handleRouteError, jsonError, jsonOk, parseBody, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const bodySchema = z
  .object({
    messages: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: z.string().min(1).max(4000),
        }),
      )
      .min(1)
      .max(40),
  })
  .refine((b) => b.messages[b.messages.length - 1]?.role === 'user', {
    message: 'The last message must be from the user.',
  });

export async function POST(req: Request): Promise<Response> {
  try {
    const db = getDb();
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to chat with Genie.', 401);
    const body = parseBody(bodySchema, await readJson(req));

    const url = new URL(req.url);
    const accept = req.headers.get('accept') ?? '';
    const wantsJson = url.searchParams.get('format') === 'json' || accept.includes('application/json');

    if (wantsJson) {
      return jsonOk(await runGenieJson(db, user, body.messages));
    }
    return await runGenieStream(db, user, body.messages);
  } catch (e) {
    return handleRouteError(e);
  }
}
