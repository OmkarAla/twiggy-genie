import { getDb } from '@/lib/db/client';
import { ERR } from '@/lib/commerce/errors';
import { runSimulatorTick } from '@/lib/commerce/orders';
import { handleRouteError, jsonError, jsonOk } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  try {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = req.headers.get('authorization') ?? '';
      if (auth !== `Bearer ${secret}`) {
        return jsonError(ERR.UNAUTHORIZED, 'Invalid cron secret.', 401);
      }
    }
    const advanced = await runSimulatorTick(getDb());
    return jsonOk({ ok: true, advanced });
  } catch (e) {
    return handleRouteError(e);
  }
}
