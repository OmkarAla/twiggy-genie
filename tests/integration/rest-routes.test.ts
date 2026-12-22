import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { POST as evalToken } from '@/app/api/eval/token/route';
import { GET as listRestaurants } from '@/app/api/restaurants/route';
import { GET as getMenuRoute } from '@/app/api/restaurants/[id]/menu/route';
import { GET as getCart, DELETE as clearCartRoute } from '@/app/api/cart/route';
import { POST as addItem } from '@/app/api/cart/items/route';
import { PATCH as patchItem, DELETE as deleteItem } from '@/app/api/cart/items/[dishId]/route';
import { POST as previewRoute } from '@/app/api/orders/preview/route';
import { POST as placeRoute, GET as listOrdersRoute } from '@/app/api/orders/route';
import { GET as trackRoute } from '@/app/api/orders/[id]/route';
import { POST as cancelRoute } from '@/app/api/orders/[id]/cancel/route';
import { GET as streamRoute } from '@/app/api/orders/[id]/stream/route';
import { GET as cronTick } from '@/app/api/cron/tick/route';

const envBackup = { ...process.env };
afterEach(() => {
  process.env = { ...envBackup };
});

async function tokenFor(body: Record<string, unknown>): Promise<string> {
  const res = await evalToken(
    new Request('http://test/api/eval/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  return (await res.json()).token;
}

function req(
  url: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request(`http://test${url}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

describe('commerce REST routes', () => {
  beforeAll(() => {
    expect(process.env.DATABASE_URL).toBeTruthy();
  });

  it('runs catalog, cart, order, tracking and cancel over REST', async () => {
    const token = await tokenFor({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });

    const list = await listRestaurants(req('/api/restaurants?city=Mumbai&cuisine=Biryani', { token }));
    expect(list.status).toBe(200);
    const listBody = await list.json();
    expect(listBody.ok).toBe(true);
    expect(listBody.count).toBeGreaterThan(0);
    expect(listBody.restaurants.every((r: any) => r.city === 'Mumbai' && r.cuisine === 'Biryani')).toBe(true);

    const menu = await getMenuRoute(req('/api/restaurants/R001/menu', { token }), {
      params: Promise.resolve({ id: 'R001' }),
    });
    expect(menu.status).toBe(200);
    expect((await menu.json()).dishes).toHaveLength(25);

    const add = await addItem(req('/api/cart/items', { method: 'POST', token, body: { dish_id: 'D0001' } }));
    expect(add.status).toBe(200);
    expect((await add.json()).cart.total).toBe(343);

    const patch = await patchItem(
      req('/api/cart/items/D0001', { method: 'PATCH', token, body: { quantity: 2 } }),
      { params: Promise.resolve({ dishId: 'D0001' }) },
    );
    expect(patch.status).toBe(200);
    expect((await patch.json()).cart.total).toBe(686);

    const cart = await getCart(req('/api/cart', { token }));
    expect(cart.status).toBe(200);
    expect((await cart.json()).cart.item_count).toBe(2);

    const del = await deleteItem(req('/api/cart/items/D0001', { method: 'DELETE', token }), {
      params: Promise.resolve({ dishId: 'D0001' }),
    });
    expect(del.status).toBe(200);
    expect((await del.json()).cart.empty).toBe(true);

    await addItem(req('/api/cart/items', { method: 'POST', token, body: { dish_id: 'D0001' } }));
    const preview = await previewRoute(req('/api/orders/preview', { method: 'POST', token }));
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody.confirmation_id).toMatch(/^cfm_/);

    const place = await placeRoute(
      req('/api/orders', {
        method: 'POST',
        token,
        body: { confirmation_id: previewBody.confirmation_id },
      }),
    );
    expect(place.status).toBe(200);
    const order = (await place.json()).order;
    expect(order.status).toBe('PLACED');

    const track = await trackRoute(req(`/api/orders/${order.id}`, { token }), {
      params: Promise.resolve({ id: order.id }),
    });
    expect(track.status).toBe(200);
    expect((await track.json()).order.id).toBe(order.id);

    const orders = await listOrdersRoute(req('/api/orders', { token }));
    expect((await orders.json()).orders.length).toBe(1);

    const cancel = await cancelRoute(req(`/api/orders/${order.id}/cancel`, { method: 'POST', token }), {
      params: Promise.resolve({ id: order.id }),
    });
    expect(cancel.status).toBe(200);
    expect((await cancel.json()).order.status).toBe('CANCELLED');

    const clear = await clearCartRoute(req('/api/cart', { method: 'DELETE', token }));
    expect(clear.status).toBe(200);
  });

  it('enforces auth and guardrail errors over REST', async () => {
    const unauth = await getCart(req('/api/cart'));
    expect(unauth.status).toBe(401);
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED');

    const token = await tokenFor({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const res = await addItem(req('/api/cart/items', { method: 'POST', token, body: { dish_id: 'D0010' } }));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, error: { code: 'ALLERGEN_CONFLICT' } });

    const bad = await addItem(req('/api/cart/items', { method: 'POST', token, body: { dish_id: 123 } }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe('INVALID_INPUT');
  });

  it('protects the cron tick with CRON_SECRET when set', async () => {
    process.env.CRON_SECRET = 's3cret';
    const denied = await cronTick(req('/api/cron/tick'));
    expect(denied.status).toBe(401);
    const ok = await cronTick(req('/api/cron/tick', { token: 's3cret' }));
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.ok).toBe(true);
    expect(typeof body.advanced).toBe('number');
  });

  it('streams the order status as SSE', async () => {
    const token = await tokenFor({ diet: 'veg', city: 'Bengaluru' });
    await addItem(req('/api/cart/items', { method: 'POST', token, body: { dish_id: 'D0001' } }));
    const previewBody = await (await previewRoute(req('/api/orders/preview', { method: 'POST', token }))).json();
    const order = (
      await (
        await placeRoute(
          req('/api/orders', { method: 'POST', token, body: { confirmation_id: previewBody.confirmation_id } }),
        )
      ).json()
    ).order;

    const controller = new AbortController();
    const streamReq = new Request(`http://test/api/orders/${order.id}/stream`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    const res = await streamRoute(streamReq, { params: Promise.resolve({ id: order.id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (let i = 0; i < 10 && !text.includes('"type":"order"'); i++) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += decoder.decode(chunk.value, { stream: true });
    }
    expect(text).toContain('"type":"order"');
    expect(text).toContain('"status":"PLACED"');
    controller.abort();
    await reader.cancel().catch(() => {});
  });
});
