import { getDb } from '@/lib/db/client';
import { getAuthUser } from '@/lib/auth/current-user';
import { CommerceError, ERR } from '@/lib/commerce/errors';
import { trackOrder } from '@/lib/commerce/orders';
import { handleRouteError, jsonError } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const POLL_MS = 2000;
const MAX_MS = 240_000;

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const db = getDb();
  let userId: string;
  let orderId: string;
  try {
    const user = await getAuthUser(db, req);
    if (!user) return jsonError(ERR.UNAUTHORIZED, 'Sign in to track orders.', 401);
    userId = user.id;
    orderId = (await ctx.params).id;
    await trackOrder(db, userId, orderId); // 404s before the stream starts
  } catch (e) {
    return handleRouteError(e);
  }

  const encoder = new TextEncoder();
  let closed = false;
  const onAbort = () => {
    closed = true;
  };
  req.signal.addEventListener('abort', onAbort);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const startedAt = Date.now();
      let lastStamp = '';
      try {
        while (!closed) {
          try {
            const { order } = await trackOrder(db, userId, orderId);
            if (order.status_updated_at !== lastStamp || lastStamp === '') {
              lastStamp = order.status_updated_at;
              send({ type: 'order', order });
            }
            if (order.status === 'DELIVERED' || order.status === 'CANCELLED') break;
          } catch (e) {
            send({
              type: 'error',
              message: e instanceof CommerceError ? e.message : 'Tracking failed.',
            });
            break;
          }
          if (Date.now() - startedAt > MAX_MS) break;
          await new Promise((r) => setTimeout(r, POLL_MS));
        }
      } finally {
        req.signal.removeEventListener('abort', onAbort);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
