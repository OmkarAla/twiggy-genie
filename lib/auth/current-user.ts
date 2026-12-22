import type { Db } from '../db/client';
import type { UserRow } from '../db/schema';
import { SESSION_COOKIE } from '../config';
import { getUserByBearerToken, getUserBySessionToken } from './users';

export function getCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export async function getAuthUser(db: Db, req: Request): Promise<UserRow | null> {
  const auth = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (match) {
    const user = await getUserByBearerToken(db, match[1].trim());
    if (user) return user;
  }
  const session = getCookie(req, SESSION_COOKIE);
  if (session) return getUserBySessionToken(db, session);
  return null;
}

const THIRTY_DAYS = 60 * 60 * 24 * 30;

export function sessionCookie(raw: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${raw}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${THIRTY_DAYS}${secure}`;
}

export function clearSessionCookie(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
