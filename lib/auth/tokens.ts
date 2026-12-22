import { createHash, randomBytes } from 'node:crypto';

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function generateToken(prefix = 'tg'): { raw: string; hash: string } {
  const raw = `${prefix}_${randomBytes(24).toString('hex')}`;
  return { raw, hash: hashToken(raw) };
}
