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

let nextSlotAt = 0;

/**
 * Optional client-side pacing for LLM requests (LLM_MIN_INTERVAL_MS).
 * Spaces request starts across concurrent chats in this process so free-tier
 * RPM limits (e.g. Gemini Flash-Lite 15 RPM) are not exceeded. Off by default.
 */
export async function paceLlmRequest(): Promise<void> {
  const gap = Number(process.env.LLM_MIN_INTERVAL_MS ?? 0);
  if (!gap || gap <= 0) return;
  const now = Date.now();
  const wait = Math.max(0, nextSlotAt - now);
  nextSlotAt = Math.max(now, nextSlotAt) + gap;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

export async function withModelFallback<T>(
  fn: (model: LanguageModel, id: ModelId) => Promise<T>,
): Promise<{ result: T; model: ModelId; fallbackUsed: boolean }> {
  const ids = getModelIds();
  try {
    await paceLlmRequest();
    const result = await fn(resolveModel(ids.primary), ids.primary);
    return { result, model: ids.primary, fallbackUsed: false };
  } catch (e) {
    if (!isRetryableLlmError(e)) throw e;
    console.warn(
      `[llm] primary ${ids.primary.model} failed (${(e as Error)?.message ?? e}); falling back to ${ids.fallback.model}`,
    );
    await paceLlmRequest();
    let lastError: unknown;
    // Groq's free tier is 8K tokens/minute; when it answers 429 it tells us how long to
    // wait ("try again in 3.1s"). Give the fallback one short retry before giving up.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await fn(resolveModel(ids.fallback), ids.fallback);
        return { result, model: ids.fallback, fallbackUsed: true };
      } catch (fallbackError) {
        lastError = fallbackError;
        if (attempt === 0 && isRetryableLlmError(fallbackError)) {
          await new Promise((r) => setTimeout(r, 5000));
          await paceLlmRequest();
          continue;
        }
        throw fallbackError;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
