import { describe, it, expect } from 'vitest';
import { haversineKm, travelMinutes, roundKm, etaMinutes } from '@/lib/commerce/eta';

describe('eta', () => {
  it('travel minutes are ceil(km / 20 kmph * 60)', () => {
    expect(travelMinutes(0)).toBe(0);
    expect(travelMinutes(5)).toBe(15);
    expect(travelMinutes(2.1)).toBe(7);
  });

  it('haversine is zero for the same point and sane for a known distance', () => {
    const p = { lat: 12.9716, lng: 77.5946 };
    expect(haversineKm(p, p)).toBe(0);
    // Bengaluru centre to R001 (13.04221, 77.61355) is roughly 8 km
    const km = haversineKm(p, { lat: 13.04221, lng: 77.61355 });
    expect(km).toBeGreaterThan(7.5);
    expect(km).toBeLessThan(8.6);
  });

  it('rounds km to one decimal and adds prep + travel', () => {
    expect(roundKm(2.345)).toBe(2.3);
    expect(etaMinutes(10, 5)).toBe(25);
  });
});
