/**
 * Imputed cost of LLM usage at assumed list prices (USD per 1M tokens).
 * The hackathon keys are on free tiers, so actual billed spend is $0; the
 * imputed number shows what the same run would cost at list price.
 * Override a model's price with EVAL_PRICE_<MODEL>="input,output".
 */
export const MODEL_PRICES_USD_PER_MTOK: Record<string, { input: number; output: number }> = {
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  'openai/gpt-oss-120b': { input: 0.15, output: 0.75 },
};

export const DEFAULT_PRICE_USD_PER_MTOK = { input: 0.25, output: 1.5 };

export function imputedCostUsd(usage: {
  model: string;
  input_tokens: number;
  output_tokens: number;
}): number {
  const price = MODEL_PRICES_USD_PER_MTOK[usage.model] ?? DEFAULT_PRICE_USD_PER_MTOK;
  return (usage.input_tokens * price.input + usage.output_tokens * price.output) / 1_000_000;
}
