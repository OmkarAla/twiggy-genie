import { z } from 'zod';
import { CommerceError, ERR, errorPayload } from './commerce/errors';

export function jsonOk(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function jsonError(
  code: string,
  message: string,
  status: number,
  details?: Record<string, unknown>,
): Response {
  return jsonOk({ ok: false, error: { code, message, ...(details ?? {}) } }, status);
}

export function handleRouteError(e: unknown): Response {
  if (e instanceof CommerceError) {
    return jsonError(e.code, e.message, e.status, e.details);
  }
  if (e instanceof z.ZodError) {
    const issue = e.issues[0];
    const where = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    return jsonError(ERR.INVALID_INPUT, `${where}${issue?.message ?? 'Invalid input.'}`, 400);
  }
  console.error('[api] unexpected error', e);
  return jsonError('INTERNAL_ERROR', 'Something went wrong.', 500);
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new CommerceError(ERR.INVALID_INPUT, 'Request body must be valid JSON.', 400);
  }
}

export function parseBody<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    throw new CommerceError(ERR.INVALID_INPUT, `${where}${issue?.message ?? 'Invalid input.'}`, 400);
  }
  return result.data;
}

export { errorPayload };
