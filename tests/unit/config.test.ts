import { describe, it, expect, afterEach } from 'vitest';
import {
  CITY_CENTRES,
  getConfirmTtlSeconds,
  getSimTimings,
} from '@/lib/config';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('config', () => {
  it('exposes city centres', () => {
    expect(CITY_CENTRES.Pune).toEqual({ lat: 18.5204, lng: 73.8567 });
  });

  it('reads simulator timings from env with defaults', () => {
    delete process.env.SIM_ACCEPT_SECONDS;
    delete process.env.SIM_PREPARE_SECONDS;
    delete process.env.SIM_OUT_SECONDS;
    delete process.env.SIM_DELIVER_SECONDS;
    expect(getSimTimings()).toEqual({ accept: 20, prepare: 60, out: 150, deliver: 300 });
    process.env.SIM_ACCEPT_SECONDS = '3';
    expect(getSimTimings().accept).toBe(3);
  });

  it('reads confirmation TTL from env with default 600', () => {
    delete process.env.CONFIRM_TTL_SECONDS;
    expect(getConfirmTtlSeconds()).toBe(600);
    process.env.CONFIRM_TTL_SECONDS = '42';
    expect(getConfirmTtlSeconds()).toBe(42);
  });
});
