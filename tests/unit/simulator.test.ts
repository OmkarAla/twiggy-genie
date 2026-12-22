import { describe, it, expect } from 'vitest';
import { currentStatus, statusesDue } from '@/lib/commerce/simulator';

const t = { accept: 20, prepare: 60, out: 150, deliver: 300 };
const placedAt = new Date('2026-01-01T00:00:00Z');
const at = (s: number) => new Date(placedAt.getTime() + s * 1000);

describe('order simulator derivation', () => {
  it('is PLACED before the accept offset', () => {
    expect(currentStatus(placedAt, at(0), t)).toBe('PLACED');
    expect(statusesDue(placedAt, at(0), t)).toEqual([]);
    expect(currentStatus(placedAt, at(19.9), t)).toBe('PLACED');
  });

  it('advances through each offset', () => {
    expect(currentStatus(placedAt, at(20), t)).toBe('ACCEPTED');
    expect(statusesDue(placedAt, at(20), t).map((s) => s.status)).toEqual(['ACCEPTED']);
    expect(currentStatus(placedAt, at(60), t)).toBe('PREPARING');
    expect(statusesDue(placedAt, at(60), t).map((s) => s.status)).toEqual(['ACCEPTED', 'PREPARING']);
    expect(currentStatus(placedAt, at(150), t)).toBe('OUT_FOR_DELIVERY');
    expect(currentStatus(placedAt, at(300), t)).toBe('DELIVERED');
  });

  it('returns derived timestamps for all due statuses', () => {
    const due = statusesDue(placedAt, at(1000), t);
    expect(due.map((s) => s.status)).toEqual([
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
    expect(due.map((s) => s.at.toISOString())).toEqual([
      '2026-01-01T00:00:20.000Z',
      '2026-01-01T00:01:00.000Z',
      '2026-01-01T00:02:30.000Z',
      '2026-01-01T00:05:00.000Z',
    ]);
  });
});
