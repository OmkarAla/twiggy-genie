import { createMCPClient } from '@ai-sdk/mcp';
import {
  generateText,
  isStepCount,
  streamText,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from 'ai';
import type { Db } from '../db/client';
import type { UserRow } from '../db/schema';
import { getAppUrl } from '../config';
import { getCartView, type CartView } from '../commerce/cart';
import { getOrderHistory, listOrders, type OrderView, type UsualSummary } from '../commerce/orders';
import { getPendingConfirmation } from '../commerce/confirmations';
import { getActiveGroup } from '../commerce/groups';
import { toProfileView, mintEphemeralToken, revokeToken } from '../auth/users';
import { buildSystemPrompt, type GenieContext } from './prompt';
import {
  getModelIds,
  isRetryableLlmError,
  resolveModel,
  withModelFallback,
  type ModelId,
} from './llm';

export const MAX_STEPS = 12;

// Non-streaming calls only support step/total timeouts; streaming adds first-chunk/chunk.
const JSON_TIMEOUT = { stepMs: 20_000, totalMs: 75_000 };
const STREAM_TIMEOUT = {
  firstChunkMs: 12_000,
  chunkMs: 20_000,
  stepMs: 35_000,
  totalMs: 100_000,
};
// No SDK-level retries: a failed/hung primary falls straight back to Groq.
const LLM_MAX_RETRIES = 0;

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

export type ToolCallTrace = {
  name: string;
  input: unknown;
  output: unknown;
  is_error: boolean;
  duration_ms: number;
};

export type GenieUsage = {
  input_tokens: number;
  output_tokens: number;
  model: string;
  provider: string;
  fallback_used: boolean;
};

export type GenieJsonResult = {
  text: string;
  tool_calls: ToolCallTrace[];
  usage: GenieUsage;
  latency_ms: number;
};

export type GenieSseEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; name: string; input: unknown }
  | { type: 'tool_result'; name: string; is_error: boolean; output: unknown; duration_ms: number }
  | { type: 'done'; usage: GenieUsage; latency_ms: number }
  | { type: 'error'; message: string };

export async function loadGenieContext(db: Db, user: UserRow): Promise<GenieContext> {
  const profile = toProfileView(user);
  const cart = await getCartView(db, user.id);
  const recent = await listOrders(db, user.id, 5);
  const activeOrder = recent.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ?? null;
  const pendingConfirmation = await getPendingConfirmation(db, user.id);
  const history = await getOrderHistory(db, user.id, 5);
  const usual: UsualSummary = history.usual;
  const activeGroup = await getActiveGroup(db, user.id);
  const group = activeGroup
    ? {
        code: activeGroup.code,
        is_host: activeGroup.is_host,
        status: activeGroup.status,
        host_name: activeGroup.host.name,
        members: activeGroup.members.map((m) => m.name),
        items: activeGroup.items.map((i) => ({
          dish_id: i.dish_id,
          name: i.name,
          quantity: i.quantity,
          added_by: i.mine ? 'you' : i.added_by.name,
        })),
      }
    : null;

  return {
    profile: {
      diet: profile.diet,
      allergens: profile.allergens,
      budget: profile.budget,
      city: profile.city,
      address_text: profile.address_text,
    },
    cart,
    group,
    activeOrder,
    pendingConfirmation,
    usual,
    recentOrders: recent.map((o) => ({
      id: o.id,
      status: o.status,
      restaurant_name: o.restaurant.name,
      total: o.total,
      placed_at: o.placed_at,
    })),
    now: new Date(),
  };
}

type McpCallResultLike = {
  content?: { type: string; text?: string }[];
  structuredContent?: unknown;
  isError?: boolean;
};

function normalizeToolOutput(output: unknown): unknown {
  if (
    output &&
    typeof output === 'object' &&
    'content' in output &&
    Array.isArray((output as McpCallResultLike).content)
  ) {
    const o = output as McpCallResultLike;
    if (o.structuredContent !== undefined) return o.structuredContent;
    const text = o.content?.find((c) => c.type === 'text' && typeof c.text === 'string')?.text;
    if (typeof text === 'string') {
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    }
    return o.content;
  }
  if (output && typeof output === 'object' && 'value' in output) {
    return (output as { value: unknown }).value;
  }
  return output;
}

function isToolErrorOutput(output: unknown): boolean {
  return !!output && typeof output === 'object' && (output as McpCallResultLike).isError === true;
}

type AnyTool = {
  execute?: (input: unknown, options: unknown) => PromiseLike<unknown> | unknown;
  [key: string]: unknown;
};

function instrumentTools(tools: ToolSet, trace: ToolCallTrace[]): ToolSet {
  const wrapped: Record<string, unknown> = {};
  for (const [name, t] of Object.entries(tools)) {
    const tool = t as AnyTool;
    const orig = tool.execute;
    if (typeof orig !== 'function') {
      wrapped[name] = tool;
      continue;
    }
    wrapped[name] = {
      ...tool,
      execute: async (input: unknown, options: unknown) => {
        const started = Date.now();
        try {
          const output = await orig(input, options);
          trace.push({
            name,
            input,
            output: normalizeToolOutput(output),
            is_error: isToolErrorOutput(output),
            duration_ms: Date.now() - started,
          });
          return output;
        } catch (e) {
          trace.push({
            name,
            input,
            output: { error: e instanceof Error ? e.message : String(e) },
            is_error: true,
            duration_ms: Date.now() - started,
          });
          throw e;
        }
      },
    };
  }
  return wrapped as ToolSet;
}

function toModelMessages(messages: ChatMessage[]): ModelMessage[] {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

function toUsage(
  inputTokens: number | undefined,
  outputTokens: number | undefined,
  model: ModelId,
  fallbackUsed: boolean,
): GenieUsage {
  return {
    input_tokens: inputTokens ?? 0,
    output_tokens: outputTokens ?? 0,
    model: model.model,
    provider: model.provider,
    fallback_used: fallbackUsed,
  };
}

export async function runGenieJson(
  db: Db,
  user: UserRow,
  messages: ChatMessage[],
  appUrl?: string,
): Promise<GenieJsonResult> {
  const started = Date.now();
  const context = await loadGenieContext(db, user);
  const system = buildSystemPrompt(context);
  const { raw, tokenId } = await mintEphemeralToken(db, user.id, 300);
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: `${(appUrl ?? getAppUrl()).replace(/\/+$/, '')}/mcp`,
      headers: { Authorization: `Bearer ${raw}` },
    },
  });

  try {
    const baseTools = (await client.tools()) as ToolSet;
    const trace: ToolCallTrace[] = [];
    const tools = instrumentTools(baseTools, trace);
    const { result, model, fallbackUsed } = await withModelFallback((m: LanguageModel) =>
      generateText({
        model: m,
        system,
        messages: toModelMessages(messages),
        tools,
        stopWhen: isStepCount(MAX_STEPS),
        timeout: JSON_TIMEOUT,
        maxRetries: LLM_MAX_RETRIES,
      }),
    );
    return {
      text: result.text,
      tool_calls: trace,
      usage: toUsage(result.totalUsage?.inputTokens, result.totalUsage?.outputTokens, model, fallbackUsed),
      latency_ms: Date.now() - started,
    };
  } finally {
    await client.close().catch(() => {});
    await revokeToken(db, tokenId).catch(() => {});
  }
}

export async function runGenieStream(
  db: Db,
  user: UserRow,
  messages: ChatMessage[],
  appUrl?: string,
): Promise<Response> {
  const started = Date.now();
  const context = await loadGenieContext(db, user);
  const system = buildSystemPrompt(context);
  const { raw, tokenId } = await mintEphemeralToken(db, user.id, 300);
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: `${(appUrl ?? getAppUrl()).replace(/\/+$/, '')}/mcp`,
      headers: { Authorization: `Bearer ${raw}` },
    },
  });

  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    await client.close().catch(() => {});
    await revokeToken(db, tokenId).catch(() => {});
  };

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: GenieSseEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          /* stream already closed */
        }
      };

      try {
        const tools = (await client.tools()) as ToolSet;
        const ids = getModelIds();
        let emittedAny = false;
        let inputTokens: number | undefined;
        let outputTokens: number | undefined;

        const pump = async (modelId: ModelId) => {
          const model = resolveModel(modelId);
          const result = streamText({
            model,
            system,
            messages: toModelMessages(messages),
            tools,
            stopWhen: isStepCount(MAX_STEPS),
            timeout: STREAM_TIMEOUT,
            maxRetries: LLM_MAX_RETRIES,
          });
          const callStarted = new Map<string, number>();
          for await (const part of result.fullStream) {
            if (part.type === 'text-delta') {
              emittedAny = true;
              send({ type: 'text', delta: part.text });
            } else if (part.type === 'tool-call') {
              emittedAny = true;
              callStarted.set(part.toolCallId, Date.now());
              send({ type: 'tool_call', name: part.toolName, input: part.input });
            } else if (part.type === 'tool-result') {
              const t0 = callStarted.get(part.toolCallId) ?? Date.now();
              send({
                type: 'tool_result',
                name: part.toolName,
                is_error: isToolErrorOutput(part.output),
                output: normalizeToolOutput(part.output),
                duration_ms: Date.now() - t0,
              });
            } else if (part.type === 'tool-error') {
              const t0 = callStarted.get(part.toolCallId) ?? Date.now();
              const err = (part as { error?: unknown }).error;
              send({
                type: 'tool_result',
                name: part.toolName,
                is_error: true,
                output: { error: err instanceof Error ? err.message : String(err) },
                duration_ms: Date.now() - t0,
              });
            } else if (part.type === 'finish') {
              inputTokens = part.totalUsage?.inputTokens ?? inputTokens;
              outputTokens = part.totalUsage?.outputTokens ?? outputTokens;
            } else if (part.type === 'error') {
              throw part.error;
            }
          }
        };

        let usedModel = ids.primary;
        let fallbackUsed = false;
        try {
          await pump(ids.primary);
        } catch (e) {
          if (emittedAny || !isRetryableLlmError(e)) throw e;
          console.warn(`[genie] primary ${ids.primary.model} failed; falling back to ${ids.fallback.model}`);
          fallbackUsed = true;
          usedModel = ids.fallback;
          await pump(ids.fallback);
        }

        send({
          type: 'done',
          usage: toUsage(inputTokens, outputTokens, usedModel, fallbackUsed),
          latency_ms: Date.now() - started,
        });
      } catch (e) {
        console.error('[genie] stream failed', e);
        send({ type: 'error', message: 'Genie could not finish that reply. Please try again.' });
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
        await cleanup();
      }
    },
    cancel() {
      void cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

export type { OrderView };
