import { describe, it, expect } from 'vitest';
import { isRetryableLlmError, withModelFallback } from '@/lib/agent/llm';

const httpError = (statusCode: number) => Object.assign(new Error(`http ${statusCode}`), { statusCode });

describe('isRetryableLlmError', () => {
  it('treats 408/429/5xx and timeouts as retryable', () => {
    expect(isRetryableLlmError(httpError(429))).toBe(true);
    expect(isRetryableLlmError(httpError(503))).toBe(true);
    expect(isRetryableLlmError(httpError(408))).toBe(true);
    expect(isRetryableLlmError(new Error('Request timed out'))).toBe(true);
    expect(isRetryableLlmError(new Error('fetch failed'))).toBe(true);
  });

  it('does not retry client errors', () => {
    expect(isRetryableLlmError(httpError(400))).toBe(false);
    expect(isRetryableLlmError(httpError(401))).toBe(false);
    expect(isRetryableLlmError(new Error('invalid argument'))).toBe(false);
  });
});

describe('withModelFallback', () => {
  it('uses the primary model when it succeeds', async () => {
    const res = await withModelFallback(async (_model, id) => `ok-${id.provider}`);
    expect(res.result).toBe('ok-google');
    expect(res.fallbackUsed).toBe(false);
    expect(res.model.provider).toBe('google');
  });

  it('falls back to Groq on a retryable primary failure', async () => {
    const calls: string[] = [];
    const res = await withModelFallback(async (_model, id) => {
      calls.push(id.provider);
      if (id.provider === 'google') throw httpError(429);
      return `ok-${id.provider}`;
    });
    expect(calls).toEqual(['google', 'groq']);
    expect(res.result).toBe('ok-groq');
    expect(res.fallbackUsed).toBe(true);
    expect(res.model.provider).toBe('groq');
  });

  it('does not fall back on a non-retryable error', async () => {
    const calls: string[] = [];
    await expect(
      withModelFallback(async (_model, id) => {
        calls.push(id.provider);
        if (id.provider === 'google') throw httpError(400);
        return 'ok';
      }),
    ).rejects.toThrow('http 400');
    expect(calls).toEqual(['google']);
  });
});
