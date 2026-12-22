import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import type { LanguageModel } from 'ai';

export type ModelId = { provider: 'google' | 'groq'; model: string };

export function getModelIds(): { primary: ModelId; fallback: ModelId } {
  return {
    primary: { provider: 'google', model: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite' },
    fallback: { provider: 'groq', model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b' },
  };
}

export function resolveModel(id: ModelId): LanguageModel {
  if (id.provider === 'google') {
    const google = createGoogleGenerativeAI({ apiKey: process.env.GEMINI_API_KEY });
    return google(id.model);
  }
  const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });
  return groq(id.model);
}

export function isRetryableLlmError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const err = e as {
    statusCode?: number;
    status?: number;
    name?: string;
    message?: string;
    code?: string;
    cause?: unknown;
  };
  const status = err.statusCode ?? err.status;
  if (typeof status === 'number') return status === 408 || status === 429 || status >= 500;
  const msg = `${err.name ?? ''} ${err.message ?? ''} ${err.code ?? ''}`.toLowerCase();
  if (
    /timeout|timed out|fetch failed|econnreset|econnrefused|etimedout|network|socket|abort|overloaded|unavailable|high demand|rate.?limit/.test(
      msg,
    )
  ) {
    return true;
  }
  if (err.cause) return isRetryableLlmError(err.cause);
  return false;
}

export async function withModelFallback<T>(
  fn: (model: LanguageModel, id: ModelId) => Promise<T>,
): Promise<{ result: T; model: ModelId; fallbackUsed: boolean }> {
  const ids = getModelIds();
  try {
    const result = await fn(resolveModel(ids.primary), ids.primary);
    return { result, model: ids.primary, fallbackUsed: false };
  } catch (e) {
    if (!isRetryableLlmError(e)) throw e;
    console.warn(
      `[llm] primary ${ids.primary.model} failed (${(e as Error)?.message ?? e}); falling back to ${ids.fallback.model}`,
    );
    const result = await fn(resolveModel(ids.fallback), ids.fallback);
    return { result, model: ids.fallback, fallbackUsed: true };
  }
}
