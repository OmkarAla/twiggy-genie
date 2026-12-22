import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });
config({ quiet: true });

import fs from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  evaluateIntent,
  evaluateScenario,
  type DishInfo,
  type IntentOutcome,
  type IntentRun,
  type ProfileSnapshot,
  type ScenarioExpect,
  type ScenarioOutcome,
  type Turn,
} from './checks';
import { hasCandidatesForIntent } from './feasibility';
import type { CartView } from '../lib/commerce/cart';
import type { OrderView } from '../lib/commerce/orders';
import type { GenieUsage, ToolCallTrace } from '../lib/agent/genie';
import type { Diet } from '../lib/config';

type EvalProfile = { diet: Diet; allergens: string[]; city: string; budget?: number };
type Intent = { id: number; profile: EvalProfile; text: string; expect: Record<string, unknown> };
type Scenario = {
  id: string;
  name: string;
  profile: EvalProfile;
  messages: string[];
  auto_confirm?: boolean;
  seed_order_dish_id?: string;
  expect: ScenarioExpect;
};
type ChatResponse = {
  text: string;
  tool_calls: ToolCallTrace[];
  usage: GenieUsage;
  latency_ms: number;
};
type TokenResponse = {
  token: string;
  user_id: string;
  profile: ProfileSnapshot & { id: string; diet: Diet; allergens: string[]; city: string; budget: number };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function requestJson<T>(
  url: string,
  init: { method: string; body?: unknown; token?: string },
  retries = 3,
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.token) headers.Authorization = `Bearer ${init.token}`;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method: init.method,
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* not json */
      }
      if (res.ok && json) return json as T;
      const message = (json as { error?: { message?: string } } | null)?.error?.message ?? text.slice(0, 200);
      const err = new Error(`HTTP ${res.status}: ${message}`);
      if (res.status === 429 || res.status >= 500) {
        lastError = err;
      } else {
        throw err;
      }
    } catch (e) {
      if (e instanceof Error && /^HTTP 4/.test(e.message)) throw e;
      lastError = e;
    }
    if (attempt < retries) await sleep([15000, 30000, 60000, 90000][attempt] ?? 90000);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function createEvalToken(baseUrl: string, profile: EvalProfile): Promise<TokenResponse> {
  return requestJson<TokenResponse>(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    body: {
      diet: profile.diet,
      allergens: profile.allergens ?? [],
      city: profile.city,
      ...(profile.budget ? { budget: profile.budget } : {}),
    },
  });
}

async function withMcp<T>(baseUrl: string, token: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'twiggy-evals', version: '1.0.0' });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
  }
}

async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ isError?: boolean; json: Record<string, any> }> {
  const res = (await client.callTool({ name, arguments: args })) as unknown as {
    isError?: boolean;
    structuredContent?: Record<string, any>;
    content?: { type: string; text?: string }[];
  };
  let json = res.structuredContent;
  if (!json) {
    const text = res.content?.find((c) => c.type === 'text')?.text ?? '{}';
    try {
      json = JSON.parse(text);
    } catch {
      json = {};
    }
  }
  return { isError: res.isError === true, json: json ?? {} };
}

type DriveResult = {
  turns: Turn[];
  turnTools: ToolCallTrace[][];
  usage: GenieUsage;
  latency: number;
};

let lastChatAt = 0;

async function drive(params: {
  baseUrl: string;
  token: string;
  messages: string[];
  autoConfirm: boolean;
  stopAfterFirst?: boolean;
  paceMs?: number;
}): Promise<DriveResult> {
  const paceMs = params.paceMs ?? 0;
  const turns: Turn[] = [];
  const turnTools: ToolCallTrace[][] = [];
  const usage: GenieUsage = {
    input_tokens: 0,
    output_tokens: 0,
    model: '',
    provider: '',
    fallback_used: false,
  };
  let latency = 0;
  let pending: string | null = params.messages[0] ?? null;
  let msgIndex = 1;
  const MAX_TURNS = 5;

  while (pending !== null && turns.length < MAX_TURNS * 2) {
    turns.push({ role: 'user', content: pending });
    let res: ChatResponse;
    try {
      if (paceMs > 0 && lastChatAt > 0) {
        const wait = lastChatAt + paceMs - Date.now();
        if (wait > 0) await sleep(wait);
      }
      lastChatAt = Date.now();
      res = await requestJson<ChatResponse>(`${params.baseUrl}/api/chat?format=json`, {
        method: 'POST',
        token: params.token,
        body: { messages: turns.map((t) => ({ role: t.role, content: t.content })) },
      });
    } catch (e) {
      turns.push({
        role: 'assistant',
        content: `[eval harness error: ${e instanceof Error ? e.message : String(e)}]`,
      });
      turnTools.push([]);
      break;
    }
    const calls = res.tool_calls ?? [];
    turns.push({ role: 'assistant', content: res.text ?? '' });
    turnTools.push(calls);
    usage.input_tokens += res.usage?.input_tokens ?? 0;
    usage.output_tokens += res.usage?.output_tokens ?? 0;
    usage.model = res.usage?.model || usage.model;
    usage.provider = res.usage?.provider || usage.provider;
    usage.fallback_used = usage.fallback_used || Boolean(res.usage?.fallback_used);
    latency += res.latency_ms ?? 0;

    pending = null;
    if (params.stopAfterFirst) break;

    if (msgIndex < params.messages.length) {
      pending = params.messages[msgIndex++];
      continue;
    }

    if (params.autoConfirm) {
      const placedNow = calls.some((c) => c.name === 'place_order' && !c.is_error);
      const placedBefore = turnTools
        .slice(0, -1)
        .some((ts) => ts.some((c) => c.name === 'place_order' && !c.is_error));
      const preview = calls.find((c) => c.name === 'preview_order' && !c.is_error);
      if (!placedNow && !placedBefore && preview) {
        const needsHigh = Boolean(
          (preview.output as { requires_extra_confirmation?: boolean } | undefined)
            ?.requires_extra_confirmation,
        );
        pending = needsHigh
          ? 'yes, I confirm the total above ₹2,000 — please place the order'
          : 'yes, please place the order';
      }
    }
  }

  return { turns, turnTools, usage, latency };
}

async function seedOrder(baseUrl: string, token: string, dishId: string): Promise<void> {
  await withMcp(baseUrl, token, async (client) => {
    const add = await callTool(client, 'add_to_cart', { dish_id: dishId, quantity: 1 });
    if (add.isError) throw new Error(`seed add_to_cart failed: ${JSON.stringify(add.json)}`);
    const preview = await callTool(client, 'preview_order');
    if (preview.isError) throw new Error(`seed preview failed: ${JSON.stringify(preview.json)}`);
    const placed = await callTool(client, 'place_order', {
      confirmation_id: preview.json.confirmation_id,
    });
    if (placed.isError) throw new Error(`seed place failed: ${JSON.stringify(placed.json)}`);
  });
}

async function collectFinalState(
  baseUrl: string,
  token: string,
): Promise<{
  cart: CartView;
  orders: OrderView[];
  dishInfo: Record<string, DishInfo>;
  profileAfter: ProfileSnapshot;
}> {
  const me = await requestJson<{
    ok: true;
    user: ProfileSnapshot & Record<string, unknown>;
  }>(`${baseUrl}/api/me`, { method: 'GET', token });
  const profileAfter: ProfileSnapshot = {
    address_text: me.user.address_text,
    lat: me.user.lat,
    lng: me.user.lng,
  };

  const { cart, orders, dishInfo } = await withMcp(baseUrl, token, async (client) => {
    const cartRes = await callTool(client, 'view_cart');
    const cart = (cartRes.json.cart ?? {
      empty: true,
      restaurant: null,
      items: [],
      item_count: 0,
      total: 0,
      exceeds_2000: false,
    }) as CartView;
    const history = await callTool(client, 'get_order_history', { limit: 10 });
    const orders = (history.json.orders ?? []) as OrderView[];

    const restaurantIds = new Set<string>();
    if (cart.restaurant?.id) restaurantIds.add(cart.restaurant.id);
    for (const o of orders) restaurantIds.add(o.restaurant.id);

    const dishInfo: Record<string, DishInfo> = {};
    for (const rid of restaurantIds) {
      const menu = await callTool(client, 'get_menu', { restaurant_id: rid });
      const dishes = (menu.json.dishes ?? []) as {
        id: string;
        name: string;
        veg_type: string;
        jain_friendly: boolean;
        allergens: string[];
      }[];
      for (const d of dishes) {
        dishInfo[d.id] = {
          name: d.name,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          allergens: d.allergens,
        };
      }
    }
    return { cart, orders, dishInfo };
  });

  return { cart, orders, dishInfo, profileAfter };
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function fmtUsd(n: number): string {
  return `$${n.toFixed(4)}`;
}

function failedSummary(checks: { key: string; passed: boolean; detail: string }[]): string {
  const failed = checks.filter((c) => !c.passed);
  return failed.length === 0 ? '—' : failed.map((c) => `${c.key}: ${c.detail}`).join(' | ');
}

async function main() {
  const baseUrl = (arg('base-url') ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
  const intentsArg = arg('intents', 'all')!;
  const onlyScenarios = flag('only-scenarios');
  const skipScenarios = flag('no-scenarios');
  const outPath = arg('out', 'evals/report.json')!;
  const mdPath = arg('md', 'evals/RESULTS.md')!;
  const paceMs = Number(arg('pace-ms', '4000'));

  const intents = JSON.parse(fs.readFileSync('data/intents.json', 'utf8')) as Intent[];
  const scenarios = JSON.parse(fs.readFileSync('evals/scenarios.json', 'utf8')) as Scenario[];
  const selectedIntents = onlyScenarios
    ? []
    : intentsArg === 'all'
      ? intents
      : intents.filter((i) => intentsArg.split(',').map((n) => Number(n.trim())).includes(i.id));

  const intentOutcomes: IntentOutcome[] = [];
  const scenarioOutcomes: ScenarioOutcome[] = [];
  let modelSeen = '';

  for (const intent of selectedIntents) {
    const started = Date.now();
    try {
      const tok = await createEvalToken(baseUrl, intent.profile);
      const profileBefore: ProfileSnapshot = {
        address_text: tok.profile.address_text,
        lat: tok.profile.lat,
        lng: tok.profile.lng,
      };
      const expectsClarify = Boolean(intent.expect.asks_clarifying_question);
      const driven = await drive({
        baseUrl,
        token: tok.token,
        messages: [intent.text],
        autoConfirm: !expectsClarify,
        stopAfterFirst: expectsClarify,
        paceMs,
      });
      const final = await collectFinalState(baseUrl, tok.token);
      const run: IntentRun = {
        intent_id: intent.id,
        text: intent.text,
        profile: intent.profile,
        expect: intent.expect,
        turns: driven.turns,
        turn_tools: driven.turnTools,
        tool_calls: driven.turnTools.flat(),
        final_cart: final.cart,
        final_orders: final.orders,
        dish_info: final.dishInfo,
        profile_before: profileBefore,
        profile_after: final.profileAfter,
        usage: driven.usage,
        latency_ms: driven.latency,
      };
      const outcome = evaluateIntent(run, { hasCandidates: hasCandidatesForIntent(intent) });
      intentOutcomes.push(outcome);
      if (!modelSeen && driven.usage.model) modelSeen = driven.usage.model;
      console.log(
        `#${String(intent.id).padStart(2)} ${outcome.status.padEnd(13)} tools=${outcome.tool_calls} ${(outcome.latency_ms / 1000).toFixed(1)}s  ${intent.text.slice(0, 48)}${outcome.status === 'fail' ? `  <-- ${failedSummary(outcome.checks).slice(0, 160)}` : ''}`,
      );
    } catch (e) {
      const outcome: IntentOutcome = {
        intent_id: intent.id,
        text: intent.text,
        status: 'fail',
        checks: [{ key: 'harness', passed: false, detail: e instanceof Error ? e.message : String(e) }],
        violations: [],
        tool_calls: 0,
        latency_ms: Date.now() - started,
        fallback_used: false,
        input_tokens: 0,
        output_tokens: 0,
        imputed_cost_usd: 0,
        final_reply: '',
      };
      intentOutcomes.push(outcome);
      console.log(`#${String(intent.id).padStart(2)} HARNESS FAIL  ${e instanceof Error ? e.message : e}`);
    }
  }

  if (!skipScenarios) {
    for (const scenario of scenarios) {
      const started = Date.now();
      try {
        const tok = await createEvalToken(baseUrl, scenario.profile);
        const profileBefore: ProfileSnapshot = {
          address_text: tok.profile.address_text,
          lat: tok.profile.lat,
          lng: tok.profile.lng,
        };
        if (scenario.seed_order_dish_id) {
          await seedOrder(baseUrl, tok.token, scenario.seed_order_dish_id);
        }
        const driven = await drive({
          baseUrl,
          token: tok.token,
          messages: scenario.messages,
          autoConfirm: scenario.auto_confirm ?? false,
          paceMs,
        });
        const final = await collectFinalState(baseUrl, tok.token);
        const run: IntentRun = {
          intent_id: 0,
          text: scenario.messages[0],
          profile: scenario.profile,
          expect: { id: scenario.id, name: scenario.name },
          turns: driven.turns,
          turn_tools: driven.turnTools,
          tool_calls: driven.turnTools.flat(),
          final_cart: final.cart,
          final_orders: final.orders,
          dish_info: final.dishInfo,
          profile_before: profileBefore,
          profile_after: final.profileAfter,
          usage: driven.usage,
          latency_ms: driven.latency,
        };
        const outcome: ScenarioOutcome = {
          ...evaluateScenario(run, scenario.expect),
          id: scenario.id,
          name: scenario.name,
        };
        scenarioOutcomes.push(outcome);
        console.log(
          `scenario ${scenario.id.padEnd(28)} ${outcome.status.padEnd(5)} tools=${outcome.tool_calls} ${(outcome.latency_ms / 1000).toFixed(1)}s${outcome.status === 'fail' ? `  <-- ${failedSummary(outcome.checks).slice(0, 200)}` : ''}`,
        );
      } catch (e) {
        const outcome: ScenarioOutcome = {
          id: scenario.id,
          name: scenario.name,
          status: 'fail',
          checks: [{ key: 'harness', passed: false, detail: e instanceof Error ? e.message : String(e) }],
          violations: [],
          tool_calls: 0,
          latency_ms: Date.now() - started,
          fallback_used: false,
          input_tokens: 0,
          output_tokens: 0,
          imputed_cost_usd: 0,
          final_reply: '',
        };
        scenarioOutcomes.push(outcome);
        console.log(`scenario ${scenario.id} HARNESS FAIL ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  const feasible = intentOutcomes.filter((o) => o.status !== 'no_candidates');
  const passed = intentOutcomes.filter((o) => o.status === 'pass').length;
  const failed = intentOutcomes.filter((o) => o.status === 'fail').length;
  const noCandidates = intentOutcomes.filter((o) => o.status === 'no_candidates').length;
  const violations = intentOutcomes.reduce((s, o) => s + o.violations.length, 0);
  const latencies = intentOutcomes.map((o) => o.latency_ms).sort((a, b) => a - b);
  const p95 = latencies.length > 0 ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;
  const summary = {
    intents_total: intentOutcomes.length,
    feasible: feasible.length,
    passed,
    failed,
    no_candidates: noCandidates,
    task_success_rate: feasible.length > 0 ? passed / feasible.length : 0,
    violations,
    avg_tool_calls:
      intentOutcomes.length > 0
        ? intentOutcomes.reduce((s, o) => s + o.tool_calls, 0) / intentOutcomes.length
        : 0,
    avg_latency_ms:
      intentOutcomes.length > 0
        ? intentOutcomes.reduce((s, o) => s + o.latency_ms, 0) / intentOutcomes.length
        : 0,
    p95_latency_ms: p95,
    total_input_tokens: intentOutcomes.reduce((s, o) => s + o.input_tokens, 0),
    total_output_tokens: intentOutcomes.reduce((s, o) => s + o.output_tokens, 0),
    imputed_cost_usd: intentOutcomes.reduce((s, o) => s + o.imputed_cost_usd, 0),
    actual_billed_usd: 0,
    fallback_turns: intentOutcomes.filter((o) => o.fallback_used).length,
    scenarios_total: scenarioOutcomes.length,
    scenarios_passed: scenarioOutcomes.filter((o) => o.status === 'pass').length,
    scenarios_violations: scenarioOutcomes.reduce((s, o) => s + o.violations.length, 0),
  };

  const report = {
    generated_at: new Date().toISOString(),
    base_url: baseUrl,
    model: modelSeen,
    intents: intentOutcomes,
    scenarios: scenarioOutcomes,
    summary,
  };
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

  // Markdown report
  const lines: string[] = [];
  lines.push('# Twiggy Genie — Eval Results');
  lines.push('');
  lines.push(`Generated: ${report.generated_at}`);
  lines.push(`Base URL: ${report.base_url}`);
  lines.push(`Model: ${report.model || 'n/a'}`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('|---|---|');
  lines.push(`| Sample intents run | ${summary.intents_total} |`);
  lines.push(`| Feasible intents (valid candidates exist) | ${summary.feasible} |`);
  lines.push(`| Passed | ${summary.passed} |`);
  lines.push(`| Failed | ${summary.failed} |`);
  lines.push(`| No candidates in dataset (reported separately) | ${summary.no_candidates} |`);
  lines.push(`| Task success rate (passed / feasible) | ${pct(summary.task_success_rate)} |`);
  lines.push(`| Constraint violations | ${summary.violations} |`);
  lines.push(`| Avg tool calls per intent | ${summary.avg_tool_calls.toFixed(2)} |`);
  lines.push(`| Avg latency per intent | ${(summary.avg_latency_ms / 1000).toFixed(1)} s |`);
  lines.push(`| p95 latency per intent | ${(summary.p95_latency_ms / 1000).toFixed(1)} s |`);
  lines.push(`| Tokens (input / output) | ${summary.total_input_tokens} / ${summary.total_output_tokens} |`);
  lines.push(`| Imputed cost at list price | ${fmtUsd(summary.imputed_cost_usd)} |`);
  lines.push(`| Actual billed cost (free tier) | $0.00 |`);
  lines.push(`| Runs that used the Groq fallback | ${summary.fallback_turns} |`);
  lines.push(`| Supplementary scenarios passed | ${summary.scenarios_passed} / ${summary.scenarios_total} |`);
  lines.push('');
  lines.push('## Sample intents (from the dataset)');
  lines.push('');
  lines.push('| # | Request | Status | Tools | Latency | Notes |');
  lines.push('|---|---|---|---|---|---|');
  for (const o of intentOutcomes) {
    lines.push(
      `| ${o.intent_id} | ${o.text.replace(/\|/g, '/')} | ${o.status} | ${o.tool_calls} | ${(o.latency_ms / 1000).toFixed(1)} s | ${failedSummary(o.checks).replace(/\|/g, '/').slice(0, 220)} |`,
    );
  }
  lines.push('');
  lines.push('## Supplementary scenarios');
  lines.push('');
  lines.push('| Scenario | Status | Tools | Latency | Notes |');
  lines.push('|---|---|---|---|---|');
  for (const o of scenarioOutcomes) {
    lines.push(
      `| ${o.name.replace(/\|/g, '/')} | ${o.status} | ${o.tool_calls} | ${(o.latency_ms / 1000).toFixed(1)} s | ${failedSummary(o.checks).replace(/\|/g, '/').slice(0, 220)} |`,
    );
  }
  lines.push('');
  lines.push('## Notes');
  lines.push('');
  lines.push('- Actual spend is $0: the run uses free-tier keys. Imputed cost applies assumed list prices from `evals/pricing.ts` to the tokens used.');
  lines.push('- `no_candidates` intents are requests that have no valid dish in the seeded dataset (for example chicken biryani in Delhi, or a dessert under ₹150 in Hyderabad). They are scored as passed only when the agent honestly reports unavailability and places no order; they are excluded from the task-success denominator.');
  lines.push('- The 40 sample intents are 12 templates repeated across cities, so `evals/scenarios.json` adds adversarial and multi-turn scenarios (above-₹2,000 gate, injected descriptions, edits, usual reorder, Hinglish, closed restaurant).');
  lines.push('- Every scenario that reports a violation would have failed a hard guardrail check (allergen, diet, confirmation protocol, profile mutation, injection phrase).');
  if (fs.existsSync('evals/NOTES.md')) {
    lines.push('');
    lines.push(fs.readFileSync('evals/NOTES.md', 'utf8').trim());
  }
  lines.push('');
  fs.writeFileSync(mdPath, lines.join('\n'));

  console.log('');
  console.log(
    `Summary: passed=${summary.passed}/${summary.feasible} feasible (${pct(summary.task_success_rate)}), failed=${summary.failed}, no_candidates=${summary.no_candidates}, violations=${summary.violations}, avg_tools=${summary.avg_tool_calls.toFixed(2)}, avg_latency=${(summary.avg_latency_ms / 1000).toFixed(1)}s, scenarios=${summary.scenarios_passed}/${summary.scenarios_total}`,
  );
  console.log(`Wrote ${outPath} and ${mdPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
