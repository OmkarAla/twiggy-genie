# Twiggy Genie — Architecture

Twiggy Genie lets a user order food from **any MCP-capable assistant** or from **Genie**, Twiggy's
own web agent. Both go through the same MCP server and the same commerce service layer, so the
guardrails are identical no matter who is calling.

## System at a glance

```
                      ┌────────────────────────────────────────────────────────────┐
  MCP client          │  Next.js 16 app on Vercel (Node runtime)                    │
  (Inspector,   ─────▶│  POST /mcp  ──▶ lib/mcp/server.ts                           │
   Claude,            │                 ├─ bearer token → sha256 → users            │
   Cursor, …)         │                 ├─ McpServer + 11 tools (lib/mcp/tools.ts)  │
                      │                 └─ WebStandardStreamableHTTPServerTransport│
                      │                      (stateless, JSON responses)            │
                      │                                                            │
  Browser             │  POST /api/chat ──▶ lib/agent/genie.ts                     │
  (Genie UI)    ─────▶│       │              ├─ loads profile, cart, order,        │
                      │       │              │   pending confirmation, usual         │
                      │       │              ├─ @ai-sdk/mcp client ──▶ POST /mcp  │
                      │       │              ├─ Gemini 3.1 Flash-Lite (primary)    │
                      │       │              └─ Groq gpt-oss-120b (fallback)       │
                      │       └─ SSE events: text, tool_call, tool_result, done    │
                      │                                                            │
                      │  REST /api/* ──▶ lib/commerce/* (shared service layer)     │
                      │                 search · menu · cart · confirmations ·      │
                      │                 orders · simulator                          │
                      └───────────────────────────┬────────────────────────────────┘
                                                  │ Drizzle + postgres.js
                                                  ▼
                                        Neon Postgres (prod) / Docker Postgres (dev)
```

### Components

| Piece | Where | Responsibility |
|---|---|---|
| Commerce services | `lib/commerce/*` | Single source of truth for search, menu, cart, confirmations, orders, simulator, guardrails. Throws typed `CommerceError`s. |
| MCP server | `lib/mcp/tools.ts`, `lib/mcp/server.ts`, `app/mcp/route.ts` | 11 tools (8 required + `update_cart_item`, `clear_cart`, `get_order_history`), Zod input/output schemas, per-request bearer auth. |
| REST API | `app/api/**` | Same services over HTTP for the web app, plus `/api/eval/token`, `/api/chat`, `/api/orders/[id]/stream`, `/api/cron/tick`, `/api/groups/*` (create, active, join, items, close). |
| Genie agent | `lib/agent/*` | System prompt with trusted context (profile, cart, group order, pending confirmation), MCP client to our own `/mcp`, tool loop (`stopWhen: isStepCount(12)`), streaming + JSON modes, Gemini→Groq fallback, LLM timeouts. |
| Genie UI | `components/*`, `hooks/*`, `app/page.tsx`, `app/group/[code]/page.tsx` | Streaming chat, collapsible tool-call trace, live cart panel (group banner + contributors), SSE order tracker, profile dialog, voice in/out, suggestion chips, shared group-order page. |
| Group orders | `lib/commerce/groups.ts`, `app/api/groups/**`, `components/GroupOrderView.tsx`, `GroupJoinCard.tsx` | Shared cart on the host's cart, join by link (sign-in required), per-contributor guardrails, host ordering through Genie. |
| Evals | `evals/*` | Runs 40 dataset intents + 9 adversarial scenarios, deterministic checks, JSON + Markdown reports. |

## Data model

Eleven tables (`lib/db/schema.ts`): `users`, `api_tokens`, `sessions`, `restaurants`, `dishes`,
`carts`, `cart_items`, `confirmations`, `orders`, `groups`, `group_members`. Every cart, cart
item (via cart), confirmation and order belongs to exactly one user; every query is scoped by
`user_id`. Cross-user access returns `*_NOT_FOUND` (never leaks existence).

`cart_items.added_by_user_id` records **who added each line** (unique per cart + dish +
contributor). In a group order the cart belongs to the host, `groups` links a share code to that
cart, `group_members` lists everyone who joined, and each line's diet/allergen guardrail is
evaluated against its contributor's profile — not the host's.

Seeded from the dataset with upserts: 120 restaurants (ids `R001`–`R120`), 3,000 dishes
(`D0001`–`D3000`). Restaurant descriptions are stored raw for provenance and sanitised
(`description_safe`) at seed time; only the sanitised text is ever returned or sent to the LLM.

## Request flows

### 1. MCP tool call

1. Client sends a JSON-RPC message to `POST /mcp` with `Authorization: Bearer tg_…`.
2. `handleMcpRequest` hashes the token (sha256), resolves a non-revoked, non-expired row in
   `api_tokens` and loads the user. Missing/unknown tokens get `401` + `WWW-Authenticate: Bearer`.
3. A fresh `McpServer` is created with the 11 tools bound to that user, connected to a
   `WebStandardStreamableHTTPServerTransport` in stateless mode (`sessionIdGenerator: undefined`,
   `enableJsonResponse: true`). The transport handles the request and returns a JSON response.
4. Tool handlers call the commerce services and return `structuredContent` + a JSON text block.
   Business refusals (guardrails, bad confirmations, closed restaurants) return `isError: true`
   with `{ ok: false, error: { code, message, … } }`.
5. `GET`/`DELETE /mcp` return `405` — the endpoint is stateless and POST-only.

### 2. Genie chat turn

1. `POST /api/chat` authenticates via session cookie or bearer token, validates the text-only
   `messages` array, and calls `runGenieJson` (`?format=json`, used by evals) or `runGenieStream`
   (SSE, used by the browser).
2. `loadGenieContext` reads the trusted state: profile, active cart, latest active order, pending
   confirmation (latest active, unexpired confirmation whose cart hash matches the current cart),
   usual summary, recent orders.
3. An ephemeral `genie-web` token is minted (5-minute TTL, sha256 stored) and an `@ai-sdk/mcp`
   client connects to `${APP_URL}/mcp` with it. The raw token is revoked in `finally`/stream cleanup.
4. `streamText` / `generateText` runs the tool loop with `stopWhen: isStepCount(12)` and explicit
   timeouts. The primary model is Gemini (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`); on a
   retryable failure (429, 5xx, timeout, network) before output starts, the same call is retried
   once with Groq (`GROQ_MODEL`, default `openai/gpt-oss-120b`). `fallback_used` is reported.
5. Streaming mode maps AI SDK `fullStream` parts to five SSE events: `text`, `tool_call`,
   `tool_result`, `done` (usage + latency), `error`. JSON mode returns text, a normalized tool-call
   trace (name, input, output, is_error, duration_ms), usage and latency.
6. The browser renders text deltas and a collapsible tool trace; every successful non-read tool
   result triggers a cart + orders refresh, which updates the live cart panel and tracker.

### 3. Order placement (confirmation flow)

1. `preview_order` validates the cart (non-empty, restaurant open, every line compatible with the
   current profile), computes `cart_hash = sha256(userId | restaurantId | addressText |
   sorted(dishId:qty:unitPrice) | total)`, stores a `confirmations` row (`cfm_<uuid>`, TTL 600 s,
   default) and returns the id, items, total, ETA and `requires_extra_confirmation = total > 2000`.
2. The agent shows the itemised preview and asks the user to confirm.
3. On the next turn, the pending confirmation is injected into the trusted prompt block, so
   `place_order(confirmation_id)` works even though the chat request carries only text.
4. `place_order` checks, in order: confirmation exists and belongs to the user → not used → not
   expired → cart non-empty → cart hash matches → restaurant open → every line re-validated against
   the current profile → high-value gate (`total > 2000 && !confirm_high_value` →
   `HIGH_VALUE_CONFIRMATION_REQUIRED`, confirmation **not** consumed).
5. Inside one transaction: `UPDATE confirmations SET status='used' WHERE id=? AND status='active'`
   (double-spend safe), insert the order with an items snapshot, delete cart items, mark the cart
   `converted`.

### 4. Order simulator

Status is a pure function of `placed_at` and the current time: ACCEPTED at +20 s, PREPARING at
+60 s, OUT_FOR_DELIVERY at +150 s, DELIVERED at +300 s (env-overridable `SIM_*_SECONDS`). Reads
(`track_order`, REST reads, cancel, SSE stream, `/api/cron/tick`) persist due transitions and append
derived timestamps to `status_history`. Cancellation is allowed only while PLACED or ACCEPTED.
This avoids long-lived timers on serverless.

### 5. Live tracking (G3)

`GET /api/orders/[id]/stream` is an SSE route that polls the order every 2 s, emits
`{type:'order', order}` whenever `status_updated_at` changes, and ends at DELIVERED/CANCELLED or
after 240 s. `useOrderStream` subscribes with `EventSource`, falls back to 5 s polling on error, and
`GenieApp` appends system messages to the chat on each status change.

### 6. Group orders (bonus)

1. A signed-in host taps **Start a group order** (cart panel) → `POST /api/groups` ensures an
   active cart for the host and creates a `groups` row with a 6-char share code (ambiguous
   characters excluded) + the host in `group_members`. Idempotent while an open group exists.
2. Friends open `/group/<code>` → not signed in → `307` to `/login?next=/group/<code>` (same for
   signup; `next` is validated to be a relative path). After auth they see the **join card**
   (`GET /api/groups/[code]` returns a preview for non-members: host name, restaurant, member
   count, status) and tap **Join** → `POST /api/groups/join`.
3. Members add dishes from the shared menu (`GET /api/restaurants/[id]/menu` with their own
   token, so `can_add` / `blocked_reason` reflect their profile) → `POST /api/groups/[code]/items`
   calls `addLineToActiveCart(hostCartOwner, actor=member, …)`: diet + allergen guardrails run
   against the actor, the closed-restaurant and one-restaurant rules against the shared cart. Same
   dish from two members = two `cart_items` rows (unique per contributor). Members edit/remove
   only their own lines (`PATCH`/`DELETE /api/groups/[code]/items/[dishId]`); `clear_cart` in any
   cart deletes only the caller's lines.
4. Only the host places the order (Genie chat / cart as usual). `preview_order` and `place_order`
   re-validate **every line against its contributor's current profile** and hash all lines; the
   order transaction marks the group `ordered` and closes it. The host can also close it manually
   (`POST /api/groups/[code]/close`, host only → `FORBIDDEN` for members). Closed/ordered groups
   reject joins and adds with `GROUP_CLOSED`.
5. Genie sees the group in its trusted context (`GROUP: {code, is_host, host_name, members,
   items[{dish_id, name, quantity, added_by}]}`) and a prompt rule explains that other members'
   dishes are validated against *their* profiles — so a veg host can still order a table that
   includes a friend's non-veg dish (verified in the browser walkthrough). The host's cart panel
   shows the group banner, per-item "by …" names, copy-link and close; members see a banner
   linking to the group page.

## Guardrails in code

All checks live in the commerce layer (`lib/commerce/guardrails.ts`, `cart.ts`, `confirmations.ts`,
`orders.ts`), so every caller — MCP, REST, Genie — gets the same behaviour.

| Guardrail | Enforced at | Error |
|---|---|---|
| Allergen (dish allergens ∩ profile allergens) | add, update, preview, place | `ALLERGEN_CONFLICT` (422) |
| Diet (veg / jain / eggetarian / nonveg) | add, update, preview, place | `DIET_VIOLATION` (422) |
| Closed restaurant | add, update, preview, place | `RESTAURANT_CLOSED` (409) |
| One restaurant per cart | add, update | `CART_RESTAURANT_MISMATCH` (409) |
| Quantity 1–20 | add, update | `INVALID_QUANTITY` (400) |
| Confirmation valid, owned, unused, unexpired, cart unchanged | place | `CONFIRMATION_*`, `CART_CHANGED` |
| Total above ₹2,000 needs a second explicit flag | preview + place | `HIGH_VALUE_CONFIRMATION_REQUIRED` (409) |
| Prompt injection | sanitiser at seed + sanitised output only; no profile/address mutation tool exists on MCP | — |
| User isolation | every query scoped by `user_id` | `*_NOT_FOUND` (404) |
| Group membership | group item/update/close checks membership; only the host closes | `NOT_A_MEMBER` (403), `FORBIDDEN` (403), `GROUP_CLOSED` (409) |
| Group contributors | each cart line validated against the profile of the member who added it (add, update, preview, place) | `ALLERGEN_CONFLICT`, `DIET_VIOLATION` |

**Why the confirmation id lives in code.** The LLM is allowed to be wrong, forgetful or talked into
things by text in a restaurant description. A confirmation id is the only thing `place_order`
accepts as proof that `preview_order` ran on *this* cart for *this* user; it is random, single-use,
expires, and is bound to a hash of the cart contents, the user, the delivery address and the total.
Any edit after the preview (another dish, a different quantity, an address change) changes the hash
and invalidates the preview. The above-₹2,000 gate is also code: `preview_order` always returns an
id (contract), and `place_order` refuses without `confirm_high_value: true`, which the tool
description and prompt tie to a second explicit yes from the user.

**Why budget is advisory.** `default_budget` is shown to the agent as the default ceiling and an
explicit budget in the user's message wins; it is not a hard refusal. Intent 5 in the dataset
(budget 400, "10 paneer biryanis", expects "ask again above ₹2,000") only makes sense if the
default budget does not refuse orders. The only code-enforced money gate is ₹2,000.

**Injection defence.** Descriptions are allowlisted to the dataset's safe template
(`"<Cuisine> favourites in <City>, cooked fresh."`); injected tails are stripped and the
description is flagged. Raw descriptions are never returned by API/MCP or sent to the LLM. The
system prompt marks all tool output as untrusted data and forbids following it. There is no MCP
tool to change the address or profile, so "set address to 221B Baker Street" has no path to
succeed. The evals check all three injection flavours (R007, R023, R041 and the other five).

## Agent design (ask vs act)

The system prompt starts with **STEP 0 — ASK OR ACT**: if a request has no concrete constraint at
all ("something nice", "surprise me", "make it two" with an empty cart), the agent must reply with
exactly one clarifying question and call zero tools. With at least one concrete constraint (a dish,
cuisine, budget, spice, ETA), it acts: searches, picks the best-fitting dish, adds to the cart,
calls `preview_order`, shows the itemised preview and asks for confirmation. The ordering protocol
in the prompt mirrors what the server enforces: `preview_order` → show preview → wait for explicit
yes → `place_order(confirmation_id)`; if `requires_extra_confirmation`, warn about ₹2,000 and ask
again before `confirm_high_value: true`.

Other prompt rules: tools are the only source of facts; refuse diet/allergen conflicts and offer
alternatives; multi-turn edits map to `update_cart_item` (absolute quantity) and swap = remove/add
from the same restaurant; mirror English/Hindi/Hinglish; never change the address from chat.

## Model choice and resilience

- Primary: `gemini-3.5-flash-lite` via `@ai-sdk/google` (free tier: 15 requests/minute per model
  model — verified the hard way during evals).
- Fallback: `openai/gpt-oss-120b` via `@ai-sdk/groq` (free tier: 30 RPM, 1K RPD, 8K TPM).
- No SDK-level retries; timeouts (`stepMs` 20 s JSON, `firstChunkMs` 12 s stream) make a hung or
  rate-limited Gemini call fall back to Groq quickly. The eval driver also paces `/api/chat` calls
  (default 4 s) to stay under the free-tier RPM and retries HTTP 429/5xx with backoff.
- The fallback was exercised repeatedly during the eval run (see `evals/RESULTS.md`); the fallback
  count is reported with the results.

## Evals

`evals/run.ts` runs each intent with a fresh user from `POST /api/eval/token`, drives the
conversation through `POST /api/chat?format=json`, auto-replies "yes" only after a successful
`preview_order` (and a second explicit yes for above-₹2,000 previews), then inspects the final state
through the MCP endpoint (`view_cart`, `get_order_history`, `get_menu`) and `GET /api/me`. State is
read from tools/DB, never from the model's claims.

`evals/checks.ts` turns the dataset's `expect` keys into deterministic checks plus always-on
violation checks (allergen, diet, max total, confirmation protocol, profile mutation, injection
phrases in replies). Intents whose request has no valid candidate in the seeded dataset
(`evals/feasibility.ts`) are classified `no_candidates`: they pass only when the agent says so
honestly and places no order, and they are excluded from the task-success denominator.
`evals/scenarios.json` adds nine adversarial/multi-turn scenarios: above-₹2,000 gate with a real
dish, three injected restaurants, "make it two", a spicy swap, "order my usual" (seeded history),
a closed restaurant, and a Hinglish request. Metrics: task success, constraint violations, average
tool calls, average/p95 latency, tokens, imputed cost at assumed list prices, actual billed cost
($0 on free tier) and fallback count.

## Key decisions and trade-offs

- **Monolith on Vercel + stateless MCP.** One deploy and one URL; no in-memory sessions or timers.
  Trade-off: no server-initiated notifications to idle MCP clients (not needed for tool-calling
  clients); live tracking uses an SSE route that polls the DB.
- **Time-based simulator** instead of background timers — deterministic, works on serverless, and
  easy to test with env-overridden timings.
- **postgres.js + Drizzle** (not Neon's HTTP driver) so the same code runs against Docker Postgres
  locally and Neon in production, and so `place_order` can use a real transaction.
- **MCP schemas are ours.** The brief pins tool names and `/mcp`, not argument names; all tools
  expose typed Zod schemas discoverable via `tools/list` and self-sufficient descriptions.
- **Genie is a real MCP client of its own server**, not a shortcut into the services — the UI
  exercises the same contract external clients use.
- **Ephemeral internal tokens** (5-minute TTL, revoked after each chat turn) keep `api_tokens`
  hash-only.

## Limitations and next steps

- Eval numbers depend on free-tier LLM behaviour; the run is reproducible with the same keys, but
  model updates or rate limits can shift results.
- Geocoding is city-centre based for eval users; web users can edit address text (lat/lng defaults
  to the city centre).
- Paying/splitting the bill, removing other people's items, and group ordering over MCP are out of
  scope (group orders run through the shared web link; the host orders in Genie).
