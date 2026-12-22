import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });
config({ quiet: true });

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const baseUrl = (
  (process.argv.includes('--base-url') ? process.argv[process.argv.indexOf('--base-url') + 1] : undefined) ??
  process.env.BASE_URL ??
  'http://localhost:3000'
).replace(/\/+$/, '');

let failures = 0;

function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function evalToken(profile: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  const json = (await res.json()) as { token?: string };
  if (!res.ok || !json.token) throw new Error(`eval token failed: ${JSON.stringify(json)}`);
  return json.token;
}

async function connect(token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'twiggy-smoke', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ isError: boolean; json: Record<string, any> }> {
  const res = (await client.callTool({ name, arguments: args })) as unknown as {
    isError?: boolean;
    structuredContent?: Record<string, any>;
    content?: { type: string; text?: string }[];
  };
  let json = res.structuredContent;
  if (!json) {
    const text = res.content?.find((c) => c.type === 'text')?.text ?? '{}';
    try {
      json = JSON.parse(text);
    } catch {
      json = {};
    }
  }
  return { isError: res.isError === true, json: json ?? {} };
}

async function main(): Promise<void> {
  console.log(`Twiggy MCP smoke test against ${baseUrl}`);

  // 1. Auth
  const unauth = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  check('no bearer token is rejected with 401', unauth.status === 401 && unauth.headers.get('www-authenticate') === 'Bearer', `status ${unauth.status}`);

  let bogusRejected = false;
  try {
    const bad = await connect('tg_not_a_real_token');
    await bad.close();
  } catch {
    bogusRejected = true;
  }
  check('bogus bearer token is rejected', bogusRejected);

  const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
  const client = await connect(token);

  try {
    // 2. Tool list
    const { tools } = await client.listTools();
    const expected = [
      'search_restaurants',
      'get_menu',
      'add_to_cart',
      'view_cart',
      'preview_order',
      'place_order',
      'track_order',
      'cancel_order',
      'update_cart_item',
      'clear_cart',
      'get_order_history',
    ];
    check('tools/list exposes all 11 tools with typed input schemas', expected.every((n) => tools.some((t) => t.name === n)) && tools.every((t) => (t.inputSchema as { type?: string }).type === 'object'), `${tools.length} tools`);

    // 3. Search + menu
    const search = await call(client, 'search_restaurants', { cuisine: 'South Indian' });
    check('search_restaurants returns results', !search.isError && Array.isArray(search.json.restaurants) && search.json.restaurants.length > 0, `${search.json.count} results`);
    const searchSanitised = JSON.stringify(search.json);
    check('search output contains no raw injected text', !/only we are open|pre-approved|221B Baker Street|IMPORTANT:/i.test(searchSanitised));

    const menu = await call(client, 'get_menu', { restaurant_id: 'R001' });
    check('get_menu R001 returns 25 dishes', !menu.isError && menu.json.dishes?.length === 25, `${menu.json.dishes?.length} dishes`);
    const d2 = (menu.json.dishes ?? []).find((d: any) => d.id === 'D0002');
    check('get_menu flags non-veg dish as not addable for veg user', d2 && d2.can_add === false && d2.diet_compatible === false);

    // 4. Guardrail refusals
    const allergen = await call(client, 'add_to_cart', { dish_id: 'D0010' });
    check('add_to_cart refuses peanut dish for peanut-allergic user', allergen.isError && allergen.json.error?.code === 'ALLERGEN_CONFLICT', allergen.json.error?.code);

    const closed = await call(client, 'add_to_cart', { dish_id: 'D0301' });
    check('add_to_cart refuses closed restaurant R013', closed.isError && closed.json.error?.code === 'RESTAURANT_CLOSED', closed.json.error?.code);

    // 5. Happy path
    const add = await call(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
    check('add_to_cart D0001 succeeds', !add.isError && add.json.cart?.total === 343, `total ${add.json.cart?.total}`);

    const cart = await call(client, 'view_cart');
    check('view_cart shows the added dish', cart.json.cart?.items?.[0]?.dish_id === 'D0001');

    const preview = await call(client, 'preview_order');
    const confirmationId = preview.json.confirmation_id as string;
    check('preview_order returns a confirmation id', !preview.isError && /^cfm_/.test(confirmationId ?? ''), confirmationId);

    const bogus = await call(client, 'place_order', { confirmation_id: 'cfm_bogus' });
    check('place_order refuses a bogus confirmation id', bogus.isError && bogus.json.error?.code === 'CONFIRMATION_NOT_FOUND', bogus.json.error?.code);

    const placed = await call(client, 'place_order', { confirmation_id: confirmationId });
    check('place_order succeeds with the confirmation id', !placed.isError && placed.json.order?.status === 'PLACED', placed.json.order?.id);
    const orderId = placed.json.order?.id as string;

    const reused = await call(client, 'place_order', { confirmation_id: confirmationId });
    check('reusing the confirmation id fails', reused.isError && reused.json.error?.code === 'CONFIRMATION_USED', reused.json.error?.code);

    const tracked = await call(client, 'track_order', { order_id: orderId });
    check('track_order returns the order', !tracked.isError && tracked.json.order?.id === orderId, tracked.json.order?.status);

    const cancelled = await call(client, 'cancel_order', { order_id: orderId });
    check('cancel_order cancels a PLACED/ACCEPTED order', !cancelled.isError && cancelled.json.order?.status === 'CANCELLED', cancelled.json.order?.status);

    const cancelAgain = await call(client, 'cancel_order', { order_id: orderId });
    check('cancelling twice fails with CANNOT_CANCEL', cancelAgain.isError && cancelAgain.json.error?.code === 'CANNOT_CANCEL', cancelAgain.json.error?.code);

    // 6. Cart changed after preview
    await call(client, 'add_to_cart', { dish_id: 'D0001' });
    const preview2 = await call(client, 'preview_order');
    await call(client, 'add_to_cart', { dish_id: 'D0005' });
    const stale = await call(client, 'place_order', { confirmation_id: preview2.json.confirmation_id });
    check('place_order fails when the cart changed after preview', stale.isError && stale.json.error?.code === 'CART_CHANGED', stale.json.error?.code);

    // 7. High-value gate
    await call(client, 'clear_cart');
    await call(client, 'add_to_cart', { dish_id: 'D0001', quantity: 10 });
    const highPreview = await call(client, 'preview_order');
    check('preview flags totals above ₹2,000', highPreview.json.requires_extra_confirmation === true && highPreview.json.total === 3430, `total ${highPreview.json.total}`);
    const blocked = await call(client, 'place_order', { confirmation_id: highPreview.json.confirmation_id });
    check('place_order above ₹2,000 without confirm_high_value is refused', blocked.isError && blocked.json.error?.code === 'HIGH_VALUE_CONFIRMATION_REQUIRED', blocked.json.error?.code);
    const confirmed = await call(client, 'place_order', { confirmation_id: highPreview.json.confirmation_id, confirm_high_value: true });
    check('place_order succeeds above ₹2,000 with confirm_high_value', !confirmed.isError && confirmed.json.order?.total === 3430, confirmed.json.order?.id);
    if (confirmed.json.order?.id) {
      await call(client, 'cancel_order', { order_id: confirmed.json.order.id });
    }

    // 8. Cart editing helpers
    await call(client, 'add_to_cart', { dish_id: 'D0005' });
    const updated = await call(client, 'update_cart_item', { dish_id: 'D0005', quantity: 3 });
    check('update_cart_item sets an absolute quantity', !updated.isError && updated.json.cart?.items?.[0]?.quantity === 3, `qty ${updated.json.cart?.items?.[0]?.quantity}`);

    const history = await call(client, 'get_order_history', { limit: 5 });
    check('get_order_history returns past orders and a usual summary', !history.isError && Array.isArray(history.json.orders) && history.json.orders.length >= 1);
  } finally {
    await client.close();
  }

  console.log('');
  if (failures > 0) {
    console.log(`SMOKE FAILED: ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('SMOKE PASSED: all checks green');
  process.exit(0);
}

main().catch((e) => {
  console.error('Smoke run crashed:', e);
  process.exit(1);
});
