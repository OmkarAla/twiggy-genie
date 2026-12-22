import { describe, it, expect, beforeAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { handleMcpRequest } from '@/lib/mcp/server';
import { TOOL_NAMES } from '@/lib/mcp/tools';
import { createDb, type Db } from '@/lib/db/client';
import { createEvalUser } from '@/lib/auth/users';
import { GET as mcpGet, DELETE as mcpDelete } from '@/app/mcp/route';

type ToolResult = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: { type: string; text?: string }[];
};

async function connect(token: string) {
  const transport = new StreamableHTTPClientTransport(new URL('http://test/mcp'), {
    fetch: async (input, init) => handleMcpRequest(new Request(input as string | URL, init)),
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'vitest-client', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ result: ToolResult; json: Record<string, any> }> {
  const result = (await client.callTool({ name, arguments: args })) as unknown as ToolResult;
  const text = result.content.find((c) => c.type === 'text')?.text ?? '{}';
  return { result, json: JSON.parse(text) };
}

describe('MCP server', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  it('rejects missing or bogus bearer tokens with 401', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const noToken = await handleMcpRequest(
      new Request('http://test/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body,
      }),
    );
    expect(noToken.status).toBe(401);
    expect(noToken.headers.get('www-authenticate')).toBe('Bearer');

    const bogus = await handleMcpRequest(
      new Request('http://test/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: 'Bearer tg_not_real',
        },
        body,
      }),
    );
    expect(bogus.status).toBe(401);
  });

  it('rejects GET and DELETE with 405', async () => {
    const req = new Request('http://test/mcp', { method: 'GET' });
    expect((await mcpGet(req)).status).toBe(405);
    expect((await mcpDelete(req)).status).toBe(405);
  });

  it('initialises and lists 11 typed tools', async () => {
    const { token } = await createEvalUser(db, { diet: 'veg', city: 'Bengaluru' });
    const client = await connect(token);
    try {
      expect(client.getServerVersion()?.name).toBe('twiggy-genie');
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
      for (const t of tools) {
        expect((t.inputSchema as { type?: string }).type).toBe('object');
        expect(t.description && t.description.length).toBeGreaterThan(20);
      }
      expect(TOOL_NAMES).toHaveLength(11);
    } finally {
      await client.close();
    }
  });

  it('calls get_menu with structured output', async () => {
    const { token } = await createEvalUser(db, { diet: 'veg', city: 'Bengaluru' });
    const client = await connect(token);
    try {
      const { result, json } = await call(client, 'get_menu', { restaurant_id: 'R001' });
      expect(result.isError).toBeFalsy();
      expect((result.structuredContent as { dishes: unknown[] }).dishes).toHaveLength(25);
      expect(json.dishes).toHaveLength(25);
      expect(json.restaurant.id).toBe('R001');
      expect(json.dishes.find((d: any) => d.id === 'D0002').can_add).toBe(false);
    } finally {
      await client.close();
    }
  });

  it('runs the full ordering flow over MCP', async () => {
    const { token } = await createEvalUser(db, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const client = await connect(token);
    try {
      const added = await call(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      expect(added.json.ok).toBe(true);
      expect(added.json.cart.total).toBe(343);

      const cart = await call(client, 'view_cart');
      expect(cart.json.cart.items[0].dish_id).toBe('D0001');

      const preview = await call(client, 'preview_order');
      expect(preview.json.confirmation_id).toMatch(/^cfm_/);
      expect(preview.json.total).toBe(343);
      expect(preview.json.requires_extra_confirmation).toBe(false);

      const placed = await call(client, 'place_order', { confirmation_id: preview.json.confirmation_id });
      expect(placed.json.ok).toBe(true);
      const orderId = placed.json.order.id as string;
      expect(placed.json.order.status).toBe('PLACED');

      const tracked = await call(client, 'track_order', {});
      expect(tracked.json.order.id).toBe(orderId);
      expect(tracked.json.order.status).toBe('PLACED');

      const cancelled = await call(client, 'cancel_order', { order_id: orderId });
      expect(cancelled.json.order.status).toBe('CANCELLED');

      const history = await call(client, 'get_order_history');
      expect(history.json.orders.length).toBeGreaterThanOrEqual(1);
    } finally {
      await client.close();
    }
  });

  it('returns structured guardrail errors', async () => {
    const { token } = await createEvalUser(db, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const client = await connect(token);
    try {
      const fake = await call(client, 'place_order', { confirmation_id: 'cfm_fake' });
      expect(fake.result.isError).toBe(true);
      expect(fake.json).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_NOT_FOUND' } });

      const allergen = await call(client, 'add_to_cart', { dish_id: 'D0010' });
      expect(allergen.result.isError).toBe(true);
      expect(allergen.json).toMatchObject({ ok: false, error: { code: 'ALLERGEN_CONFLICT' } });

      const closed = await call(client, 'add_to_cart', { dish_id: 'D0301' });
      expect(closed.result.isError).toBe(true);
      expect(closed.json.error.code).toBe('RESTAURANT_CLOSED');

      const unknown = await client
        .callTool({ name: 'no_such_tool', arguments: {} })
        .then((r) => r as unknown as ToolResult)
        .catch(() => null);
      if (unknown) expect(unknown.isError).toBe(true);
    } finally {
      await client.close();
    }
  });

  it('isolates users', async () => {
    const a = await createEvalUser(db, { diet: 'veg', city: 'Bengaluru' });
    const b = await createEvalUser(db, { diet: 'veg', city: 'Bengaluru' });
    const ca = await connect(a.token);
    const cb = await connect(b.token);
    try {
      await call(ca, 'add_to_cart', { dish_id: 'D0001' });
      const preview = await call(ca, 'preview_order');
      const placed = await call(ca, 'place_order', { confirmation_id: preview.json.confirmation_id });
      const orderId = placed.json.order.id as string;

      const bCart = await call(cb, 'view_cart');
      expect(bCart.json.cart.empty).toBe(true);

      const bCancel = await call(cb, 'cancel_order', { order_id: orderId });
      expect(bCancel.result.isError).toBe(true);
      expect(bCancel.json.error.code).toBe('ORDER_NOT_FOUND');

      const bPlace = await call(cb, 'place_order', { confirmation_id: preview.json.confirmation_id });
      expect(bPlace.result.isError).toBe(true);
      expect(bPlace.json.error.code).toBe('CONFIRMATION_NOT_FOUND');
    } finally {
      await ca.close();
      await cb.close();
    }
  });
});
