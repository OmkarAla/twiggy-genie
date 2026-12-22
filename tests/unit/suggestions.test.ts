import { describe, it, expect } from 'vitest';
import { suggestionsFor } from '@/lib/suggestions';

describe('suggestionsFor', () => {
  it('puts the usual restaurant first when there is history', () => {
    const s = suggestionsFor(
      new Date(2026, 11, 22, 13, 0),
      { restaurant: { id: 'R001', name: 'Chaat Hub 1', count: 3 }, dish: null },
      'Bengaluru',
    );
    expect(s[0]).toContain('Chaat Hub 1');
    expect(s[0].toLowerCase()).toContain('usual');
    expect(s).toHaveLength(4);
  });

  it('returns three suggestions for every time bucket without history', () => {
    for (const hour of [8, 13, 17, 20, 23, 2]) {
      const s = suggestionsFor(
        new Date(2026, 11, 22, hour, 0),
        { restaurant: null, dish: null },
        'Pune',
      );
      expect(s).toHaveLength(3);
      for (const text of s) expect(text.length).toBeGreaterThan(10);
    }
  });

  it('uses different suggestions for different buckets', () => {
    const morning = suggestionsFor(new Date(2026, 11, 22, 8, 0), { restaurant: null, dish: null }, 'Delhi');
    const dinner = suggestionsFor(new Date(2026, 11, 22, 20, 0), { restaurant: null, dish: null }, 'Delhi');
    expect(morning).not.toEqual(dinner);
  });
});
