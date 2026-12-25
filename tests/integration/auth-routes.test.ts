import { describe, it, expect, beforeAll } from 'vitest';
import { POST as evalToken } from '@/app/api/eval/token/route';
import { POST as signup } from '@/app/api/auth/signup/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { GET as meGet, PATCH as mePatch } from '@/app/api/me/route';
import { createDb, type Db } from '@/lib/db/client';

function jsonReq(url: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function cookieFrom(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0];
}

describe('auth, profile and eval-token routes', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  it('POST /api/eval/token creates a fresh profiled user', async () => {
    const body = { diet: 'veg', allergens: ['peanut'], city: 'Pune', budget: 400 };
    const res1 = await evalToken(jsonReq('http://test/api/eval/token', body));
    expect(res1.status).toBe(200);
    const b1 = await res1.json();
    expect(b1.token).toMatch(/^tg_/);
    expect(b1.profile).toMatchObject({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Pune',
      budget: 400,
      address_text: 'Pune City Centre',
    });
    expect(b1.user_id).toBe(b1.profile.id);

    const res2 = await evalToken(jsonReq('http://test/api/eval/token', body));
    const b2 = await res2.json();
    expect(b2.user_id).not.toBe(b1.user_id);
    expect(b2.token).not.toBe(b1.token);

    const bad = await evalToken(jsonReq('http://test/api/eval/token', { diet: 'keto', city: 'Pune' }));
    expect(bad.status).toBe(400);
    const badBody = await bad.json();
    expect(badBody).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });

    const badCity = await evalToken(jsonReq('http://test/api/eval/token', { diet: 'veg', city: 'Mars' }));
    expect(badCity.status).toBe(400);
  });

  it('accepts common profile spelling variants on /api/eval/token', async () => {
    const res = await evalToken(
      jsonReq('http://test/api/eval/token', {
        diet: 'non-veg',
        allergens: ['Peanuts', 'tree nuts'],
        city: 'bangalore',
        budget: 500,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profile.diet).toBe('nonveg');
    expect(body.profile.city).toBe('Bengaluru');
    expect(body.profile.allergens).toEqual(['peanut', 'tree_nut']);
    expect(body.profile.budget).toBe(500);
  });

  it('signs up, authenticates with cookie and bearer, updates profile, logs in and out', async () => {
    const email = `routes-${Date.now()}@example.com`;
    const signupRes = await signup(
      jsonReq('http://test/api/auth/signup', {
        email,
        password: 'password123',
        name: 'Ravi',
        city: 'Mumbai',
        diet: 'veg',
        allergens: ['dairy'],
        budget: 450,
      }),
    );
    expect(signupRes.status).toBe(201);
    const setCookie = signupRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('tg_session=');
    expect(setCookie).toContain('HttpOnly');
    const cookie = cookieFrom(signupRes);
    const signupBody = await signupRes.json();
    expect(signupBody.user.email).toBe(email);

    const dup = await signup(
      jsonReq('http://test/api/auth/signup', {
        email,
        password: 'password123',
        name: 'Ravi',
        city: 'Mumbai',
        diet: 'veg',
      }),
    );
    expect(dup.status).toBe(409);
    expect((await dup.json()).error.code).toBe('EMAIL_TAKEN');

    // /api/me with cookie
    const meRes = await meGet(new Request('http://test/api/me', { headers: { cookie } }));
    expect(meRes.status).toBe(200);
    expect((await meRes.json()).user.email).toBe(email);

    // /api/me with bearer eval token
    const tokRes = await evalToken(jsonReq('http://test/api/eval/token', { diet: 'jain', city: 'Delhi' }));
    const { token } = await tokRes.json();
    const meBearer = await meGet(
      new Request('http://test/api/me', { headers: { Authorization: `Bearer ${token}` } }),
    );
    expect(meBearer.status).toBe(200);
    expect((await meBearer.json()).user.diet).toBe('jain');

    // unauthenticated
    const unauth = await meGet(new Request('http://test/api/me'));
    expect(unauth.status).toBe(401);
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED');

    // patch profile
    const patchRes = await mePatch(
      new Request('http://test/api/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ allergens: ['dairy', 'gluten'], budget: 300, city: 'Pune' }),
      }),
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).user;
    expect(patched.allergens).toEqual(['dairy', 'gluten']);
    expect(patched.budget).toBe(300);
    expect(patched.city).toBe('Pune');
    expect(patched.lat).toBe(18.5204);

    // login wrong password
    const badLogin = await login(jsonReq('http://test/api/auth/login', { email, password: 'wrong-pass' }));
    expect(badLogin.status).toBe(401);
    expect((await badLogin.json()).error.code).toBe('INVALID_CREDENTIALS');

    const goodLogin = await login(jsonReq('http://test/api/auth/login', { email, password: 'password123' }));
    expect(goodLogin.status).toBe(200);
    const cookie2 = cookieFrom(goodLogin);

    // logout clears the cookie and invalidates the session
    const out = await logout(
      new Request('http://test/api/auth/logout', { method: 'POST', headers: { cookie: cookie2 } }),
    );
    expect(out.status).toBe(200);
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0');
    const after = await meGet(new Request('http://test/api/me', { headers: { cookie: cookie2 } }));
    expect(after.status).toBe(401);
  });
});
