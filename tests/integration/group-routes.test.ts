import { describe, it, expect } from 'vitest';
import { POST as evalToken } from '@/app/api/eval/token/route';
import { POST as createGroupRoute } from '@/app/api/groups/route';
import { GET as activeGroupRoute } from '@/app/api/groups/active/route';
import { POST as joinGroupRoute } from '@/app/api/groups/join/route';
import { GET as groupRoute } from '@/app/api/groups/[code]/route';
import { POST as addItemRoute } from '@/app/api/groups/[code]/items/route';
import { PATCH as patchItemRoute, DELETE as deleteItemRoute } from '@/app/api/groups/[code]/items/[dishId]/route';
import { POST as closeGroupRoute } from '@/app/api/groups/[code]/close/route';

async function tokenFor(diet: string, city: string, allergens: string[] = []): Promise<string> {
  const res = await evalToken(
    new Request('http://test/api/eval/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet, city, allergens }),
    }),
  );
  return (await res.json()).token;
}

function req(url: string, opts: { method?: string; token?: string; body?: unknown } = {}): Request {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request(`http://test${url}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

describe('group order REST routes', () => {
  it('runs create, preview, join, item edits, host-only close over HTTP', async () => {
    const hostToken = await tokenFor('veg', 'Mumbai');
    const friendToken = await tokenFor('nonveg', 'Delhi');

    const unauth = await createGroupRoute(req('/api/groups', { method: 'POST' }));
    expect(unauth.status).toBe(401);

    const created = await createGroupRoute(req('/api/groups', { method: 'POST', token: hostToken }));
    expect(created.status).toBe(200);
    const group = await created.json();
    expect(group.ok).toBe(true);
    expect(group.is_host).toBe(true);
    expect(group.code).toMatch(/^[A-Z2-9]{6}$/);

    const active = await activeGroupRoute(req('/api/groups/active', { token: hostToken }));
    expect((await active.json()).group.code).toBe(group.code);

    const preview = await groupRoute(req(`/api/groups/${group.code}`, { token: friendToken }), {
      params: Promise.resolve({ code: group.code }),
    });
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody).toMatchObject({ ok: true, joined: false, preview: { code: group.code, members_count: 1 } });

    const joined = await joinGroupRoute(
      req('/api/groups/join', { method: 'POST', token: friendToken, body: { code: group.code } }),
    );
    expect(joined.status).toBe(200);
    expect((await joined.json()).members).toHaveLength(2);

    const addFriend = await addItemRoute(
      req(`/api/groups/${group.code}/items`, { method: 'POST', token: friendToken, body: { dish_id: 'D0002' } }),
      { params: Promise.resolve({ code: group.code }) },
    );
    expect(addFriend.status).toBe(200);
    const afterFriend = await addFriend.json();
    expect(afterFriend.items).toHaveLength(1);
    expect(afterFriend.items[0]).toMatchObject({ dish_id: 'D0002', mine: true });

    const addHost = await addItemRoute(
      req(`/api/groups/${group.code}/items`, { method: 'POST', token: hostToken, body: { dish_id: 'D0005' } }),
      { params: Promise.resolve({ code: group.code }) },
    );
    expect(addHost.status).toBe(200);
    expect((await addHost.json()).total).toBe(572);

    const hostTriesFriendDish = await patchItemRoute(
      req(`/api/groups/${group.code}/items/D0002`, { method: 'PATCH', token: hostToken, body: { quantity: 3 } }),
      { params: Promise.resolve({ code: group.code, dishId: 'D0002' }) },
    );
    expect(hostTriesFriendDish.status).toBe(404);
    expect((await hostTriesFriendDish.json()).error.code).toBe('CART_ITEM_NOT_FOUND');

    const friendPatch = await patchItemRoute(
      req(`/api/groups/${group.code}/items/D0002`, { method: 'PATCH', token: friendToken, body: { quantity: 2 } }),
      { params: Promise.resolve({ code: group.code, dishId: 'D0002' }) },
    );
    expect(friendPatch.status).toBe(200);
    expect((await friendPatch.json()).item_count).toBe(3);

    const deleteOwn = await deleteItemRoute(
      req(`/api/groups/${group.code}/items/D0005`, { method: 'DELETE', token: hostToken }),
      { params: Promise.resolve({ code: group.code, dishId: 'D0005' }) },
    );
    expect(deleteOwn.status).toBe(200);
    expect((await deleteOwn.json()).items.map((i: { dish_id: string }) => i.dish_id)).toEqual(['D0002']);

    const friendClose = await closeGroupRoute(
      req(`/api/groups/${group.code}/close`, { method: 'POST', token: friendToken }),
      { params: Promise.resolve({ code: group.code }) },
    );
    expect(friendClose.status).toBe(403);
    expect((await friendClose.json()).error.code).toBe('FORBIDDEN');

    const hostClose = await closeGroupRoute(
      req(`/api/groups/${group.code}/close`, { method: 'POST', token: hostToken }),
      { params: Promise.resolve({ code: group.code }) },
    );
    expect(hostClose.status).toBe(200);
    expect((await hostClose.json()).status).toBe('closed');

    const activeAfterClose = await activeGroupRoute(req('/api/groups/active', { token: hostToken }));
    expect((await activeAfterClose.json()).group).toBeNull();

    const missing = await groupRoute(req('/api/groups/ZZZZZZ', { token: hostToken }), {
      params: Promise.resolve({ code: 'ZZZZZZ' }),
    });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe('GROUP_NOT_FOUND');
  });
});
