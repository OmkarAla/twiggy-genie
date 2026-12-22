import { describe, it, expect } from 'vitest';
import { GET } from '@/app/api/health/route';

describe('health', () => {
  it('returns ok', async () => {
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.service).toBe('twiggy-genie');
  });
});
