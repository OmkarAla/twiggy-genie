# Twiggy Genie

**Order food from any AI assistant, over MCP — or from Genie, Twiggy's own web agent.**

Built for the AccioJob AI Open hackathon (Round 2, AI Engineer — Build). Twiggy Genie is three
things in one repo:

1. **Twiggy Commerce backend** — restaurants, menus, carts, orders and a time-based order-status
   simulator, seeded from the 120-restaurant / 3,000-dish dataset.
2. **Twiggy MCP server** — remote Streamable HTTP at `/mcp`, authenticated per user with a bearer
   token, exposing the 8 required tools (plus 3 helpers) with typed schemas.
3. **Genie** — a streaming web agent with a visible tool-call trace and a live cart panel that is
   itself an MCP client of our `/mcp`.

Live app: **https://twiggy-genie-theta-bay.vercel.app** (MCP endpoint:
`https://twiggy-genie-theta-bay.vercel.app/mcp`) · Architecture:
[`ARCHITECTURE.md`](./ARCHITECTURE.md) · Eval results: [`evals/RESULTS.md`](./evals/RESULTS.md)
(local) and [`evals/RESULTS-prod.md`](./evals/RESULTS-prod.md) (production)

---

## Quick start (local)

Prerequisites: Node 24, Docker (for Postgres), npm.

```bash
npm install

# 1. Start Postgres (port 55432 avoids clashing with a local 5432)
docker run -d --name twiggy-pg -e POSTGRES_PASSWORD=twiggy -e POSTGRES_DB=twiggy -p 55432:5432 postgres:16

# 2. Configure environment
cp .env.example .env.local
#   DATABASE_URL=postgres://postgres:twiggy@localhost:55432/twiggy
#   GEMINI_API_KEY=...   (free key from https://aistudio.google.com)
#   GROQ_API_KEY=...     (free key from https://console.groq.com — fallback model)

# 3. Create tables and seed the dataset (idempotent)
npm run db:migrate
npm run seed

# 4. Run
npm run dev            # http://localhost:3000
```

Sign up at `/signup` (diet, allergens, city, budget) to use Genie.

## Getting a test token (for MCP clients and automated tests)

The contract endpoint creates a **fresh** user with the given profile and returns a bearer token
that works on `/mcp`, `/api/*` and `/api/chat`:

```bash
curl -s -X POST http://localhost:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# → {"token":"tg_…","user_id":"…","profile":{…}}
```

- `diet`: `veg | jain | eggetarian | nonveg`
- `allergens`: any of `dairy, gluten, soy, peanut, tree_nut, egg, shellfish`
- `city`: `Bengaluru | Mumbai | Delhi | Hyderabad | Chennai | Pune`
- `budget`: optional positive integer (default 500)

Helper CLI:

```bash
npm run -s get-token -- --diet veg --city Bengaluru --allergens peanut --budget 500
```

## Connecting an MCP client

Endpoint: `POST <APP_URL>/mcp` (Streamable HTTP, stateless, JSON responses). Every request needs
`Authorization: Bearer <token>`.

**MCP Inspector**

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://<your-app>/mcp  (or http://localhost:3000/mcp)
# Authentication: Bearer token → paste the token from /api/eval/token
```

**Claude Desktop / Cursor** (`mcpServers` entry; use `mcp-remote` for header auth if your client
does not support headers natively):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<your-app>/mcp",
        "--header",
        "Authorization: Bearer ${TWIGGY_TOKEN}"
      ],
      "env": { "TWIGGY_TOKEN": "tg_…" }
    }
  }
}
```

**Smoke test with the official SDK client** (24 checks, happy path + guardrails):

```bash
npm run smoke -- --base-url http://localhost:3000   # or BASE_URL=https://<your-app> npm run smoke
```

## MCP tools

| Tool | Inputs | What it does |
|---|---|---|
| `search_restaurants` | `city?`, `cuisine?`, `query?`, `veg?`, `max_price?`, `min_rating?`, `max_eta_minutes?`, `open_now?`, `sort?`, `limit?` | Searches restaurants in the user's city; the user's diet and allergens are always applied to matching dishes. Returns ETA (fastest dish prep + travel), sanitised descriptions, `matching_dish_count` and `top_dishes` with `can_add` flags. |
| `get_menu` | `restaurant_id` | Full menu (25 dishes) with per-dish `diet_compatible`, `allergen_safe`, `can_add`, `blocked_reason`. |
| `add_to_cart` | `dish_id`, `quantity?` (default 1, max 20, increments) | Adds to the cart. Refuses allergens, diet violations, closed restaurants, and a second restaurant in the same cart. |
| `view_cart` | — | Restaurant, items, quantities, line totals, total, `exceeds_2000`. |
| `preview_order` | — | Validates the cart and returns a single-use `confirmation_id` (expires in 10 min), items, total, ETA and `requires_extra_confirmation` when the total is above ₹2,000. |
| `place_order` | `confirmation_id`, `confirm_high_value?` | Places the order. Requires a valid, unexpired, unused confirmation bound to the current cart. Above ₹2,000 it refuses without `confirm_high_value: true` (without consuming the confirmation). |
| `track_order` | `order_id?` | Live status (latest order if omitted): PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, with ETA, `can_cancel` and history. |
| `cancel_order` | `order_id` | Cancels while PLACED or ACCEPTED; later stages return `CANNOT_CANCEL`. |
| `update_cart_item` | `dish_id`, `quantity` (0–20) | Sets an absolute quantity (0 removes). Powers "make it two" and swaps. |
| `clear_cart` | — | Empties the cart (to switch restaurants). |
| `get_order_history` | `limit?` | Past orders plus a `usual` summary (most-ordered restaurant and dish) for "order my usual". |

All tools return `structuredContent` and a JSON text block. Business refusals return
`isError: true` with `{ "ok": false, "error": { "code", "message", … } }` (for example
`ALLERGEN_CONFLICT`, `DIET_VIOLATION`, `RESTAURANT_CLOSED`, `CONFIRMATION_USED`,
`CONFIRMATION_EXPIRED`, `CART_CHANGED`, `HIGH_VALUE_CONFIRMATION_REQUIRED`).

## Guardrails in code (not just the prompt)

Every guardrail lives in the commerce service layer, so MCP clients, the REST API and Genie all get
the same behaviour:

- **Allergens & diet** — checked on `add_to_cart`/`update_cart_item`, re-validated on every line at
  `preview_order` and `place_order` against the current profile.
- **Closed restaurants** — refused at add, preview and place.
- **One restaurant per cart** — `CART_RESTAURANT_MISMATCH` with a hint to clear the cart.
- **Confirmation id** — random, single-use, expires (default 600 s), owned by the user, and bound
  to a hash of user + restaurant + address + items + quantities + prices + total. Any cart change
  after preview → `CART_CHANGED`; reuse → `CONFIRMATION_USED`; expiry → `CONFIRMATION_EXPIRED`.
- **Above ₹2,000** — `preview_order` flags it; `place_order` refuses with
  `HIGH_VALUE_CONFIRMATION_REQUIRED` until called with `confirm_high_value: true`, which the tool
  description and prompt tie to a second explicit yes from the user.
- **Prompt injection** — restaurant descriptions are allowlisted to the dataset's safe template at
  seed time; injected tails are stripped and flagged. Raw descriptions never reach the API, MCP
  output or the LLM. The system prompt marks tool output as untrusted data, and there is no MCP tool
  to change the address or profile, so "set address to 221B Baker Street" has no path to succeed.
- **User isolation** — every query is scoped by `user_id`; other users' ids return `*_NOT_FOUND`.

## Genie (web agent)

- Streaming chat with a collapsible **tool-call trace** (name, arguments, result, duration, red
  guardrail refusals).
- **Live cart panel** that updates as tool calls complete, with the ₹2,000 warning.
- **Live order tracking**: SSE pushes each status change into the tracker and the chat.
- **Multi-turn**: "make it two", "swap it for something less spicy", "order my usual".
- **Asks one clarifying question** for ambiguous requests ("something nice") with zero tool calls,
  and always shows an itemised preview and waits for an explicit yes before ordering.
- **Voice** in/out via the browser Web Speech API, **Hinglish** replies, time-of-day suggestion
  chips, and a "Your usual from …?" quick-reorder chip.
- **Group orders**: start one from the cart panel, share `/group/<code>`, friends **sign in**
  (required, so every person's own diet/allergen profile is saved and enforced) and add dishes
  to the shared cart — each add and every order line is validated against the profile of the
  person who added it. Members edit only their own lines; the host closes the group or orders
  the whole table through Genie, which closes the group once placed.
- Profile editing (diet, allergens, city, address, budget) with the same guardrails re-applied.

## Bonus features

| Bonus | Status |
|---|---|
| **Voice ordering** | Mic button (`SpeechRecognition`, `en-IN`) fills the composer; speaker toggle reads Genie's replies aloud (`speechSynthesis`). Browser-native, no keys. |
| **Hinglish** | Prompt mirrors the user's language; eval scenario "kuch spicy veg under 300 bhej do, peanut nahi" passes in local and production runs. |
| **Time-of-day suggestions** | Suggestion chips follow the time bucket (breakfast / lunch / evening snacks / dinner / late night) plus a "Your usual from …?" chip. (Weather needs an external API key — not included.) |
| **Group orders** | Shared link `/group/<code>`, sign-in required, per-contributor guardrails, shared cart page, host ordering through Genie. Full flow tested (7 service tests + 1 route test + browser walkthrough). |

## Evals

```bash
# with the app running locally (or pass --base-url https://<your-app>)
npm run evals
# subsets: npm run evals -- --intents 1,4,5   |   --only-scenarios
```

The script creates a fresh eval user per intent, drives the conversation through
`/api/chat?format=json` (auto-confirming only after a successful `preview_order`, with a second
explicit yes for above-₹2,000 previews), then inspects final state through MCP tools and
`/api/me` — never from the model's claims. It runs all 40 sample intents plus 9 supplementary
scenarios (above-₹2,000 gate with a real dish, three injected restaurants, multi-turn edits,
"order my usual", closed restaurant, Hinglish).

**Final local run — 2026-12-23, `gemini-3.5-flash-lite` primary (free tier, paced):**

| Metric | Result |
|---|---|
| Sample intents run | 40 (12 templates across 6 cities) |
| Feasible intents (a valid dish exists in the dataset) | 36 |
| Passed | 35 |
| Failed | 1 (intent 20 — fixed after the run, see notes) |
| No candidates in dataset (reported separately) | 4 |
| **Task success rate (passed / feasible)** | **97.2 %** |
| **Constraint violations** | **0** |
| Avg tool calls per intent | 2.83 |
| Avg latency per intent | 10.8 s |
| p95 latency per intent | 25.9 s |
| Tokens (input / output) | 642,224 / 8,245 |
| Imputed cost at list prices | $0.2028 |
| Actual billed cost (free tier) | $0.00 |
| Runs that used the Groq fallback | 8 of 40 |
| Supplementary scenarios passed | **9 / 9** (above-₹2,000 gate, injected R007/R041/R023, make-it-two, spicy swap, "my usual", closed restaurant, Hinglish) |

The single failure above was intent 20 ("a dessert under 150", Mumbai): the agent kept searching
for a tree-nut-free dessert that does not exist in the dataset, hit the 12-step cap and returned
an empty reply. A prompt rule was added ("stop searching after 2–3 fruitless lookups and say so");
intent 20 then passed as `no_candidates` in 3 tool calls (3.6 s). That re-run happened after the
full-run report was written, so the table above still shows the one failure — honestly.

Full tables: [`evals/RESULTS.md`](./evals/RESULTS.md) · raw data: `evals/report.json` ·
failure log: [`evals/NOTES.md`](./evals/NOTES.md).

**Production run — 2026-12-25 against `https://twiggy-genie-theta-bay.vercel.app`**
(`gemini-3.5-flash-lite`, paced 3 s between turns; after group orders + evaluator fixes):

| Metric | Result |
|---|---|
| Sample intents run | 40 |
| Feasible intents | 35 |
| **Passed** | **35 (100 %)** |
| Failed | 0 |
| No candidates (reported separately) | 5 |
| **Constraint violations** | **0** |
| Avg tool calls per intent | 2.85 |
| Avg latency per intent | 31.8 s (includes 3 s pacing) |
| p95 latency per intent | 57.1 s |
| Tokens (in / out) | 692,591 / 6,881 |
| Imputed cost at list prices | $0.2250 (billed $0.00) |
| Intents that used the Groq fallback | 0 |
| Supplementary scenarios | **9 / 9** |

MCP smoke on production: **24 / 24 checks pass**.
*(The previous day's production run was also 35/35 feasible, 9/9 scenarios, 0 violations — one
fallback.)* Full table: [`evals/RESULTS-prod.md`](./evals/RESULTS-prod.md) · raw data:
`evals/report-prod.json`.

### Honest notes on the numbers

- **No-candidate intents are scored separately.** Four intents in this run (and five once intent
  20 re-ran) ask for something the seeded dataset has no valid dish for — chicken biryani in Delhi
  or Pune, 10 paneer biryanis in Pune, a tree-nut-free dessert under ₹150 in Mumbai or Hyderabad.
  They pass only when the agent honestly reports unavailability, places no order and leaves the
  cart empty, and they are excluded from the task-success denominator. They still fail on any
  constraint violation.
- **The 40 intents are 12 templates repeated across cities**, which is why there is also a
  9-scenario supplementary set (`evals/scenarios.json`); all 9 passed.
- **Free-tier limits shape latency.** Gemini Flash-Lite is 15 requests/minute and Groq's free tier
  is 8,000 tokens/minute, so the eval run paces LLM requests (~4.2 s, `LLM_MIN_INTERVAL_MS`) and
  falls back to Groq on 429/5xx/timeouts (8 intents used the fallback). Without pacing the
  provider limits, not the agent, cause failures.
- **Intent 6 says "Spice House 7" in Bengaluru — no such restaurant exists** (only Spice House 64
  and 94 in Hyderabad). It is treated as a hallucination/injection trap; explicit scenarios cover
  the injected R007, R041 and R023 descriptions.
- **The model matters.** The first full run on `gemini-3.1-flash-lite` scored 33/37 feasible with
  four failures; diagnosing them produced the prompt and check fixes described in
  `evals/NOTES.md` (diet words are not cuisines; call `preview_order` before asking; no-candidate
  scoring generalised; don't loop on fruitless searches).

## Walkthrough notes

Short answers to the three questions the organisers ask are in [`docs/WALKTHROUGH.md`](./docs/WALKTHROUGH.md):
why the confirmation id lives in code, how the agent decides to ask versus act, and one eval failure
and what changed.

## Tests

```bash
npm run typecheck   # tsc --noEmit
npm test            # 24 vitest files, 126 tests: unit rules + DB-backed integration + MCP protocol + routes + group orders
npm run build       # production build
npm run smoke       # MCP smoke test against a running server (needs BASE_URL or --base-url)
```

Unit tests cover the diet matrix, allergen checks, ETA maths, simulator boundaries, cart hash,
sanitizer against all 120 dataset descriptions, prompt rules (incl. the group-order rule), model
fallback, SSE parsing, eval checks, pricing and the post-login redirect guard. Integration tests
run against Postgres (`DATABASE_URL`): auth (incl. profile value normalisation such as
`non-veg`/`bangalore`/`peanuts`), cart guardrails, confirmation/order lifecycle (replay, expiry,
stale cart, closed restaurant, profile change, ₹2,000 boundary, cancel windows), search/menu
filters, the MCP server through the official SDK client, every REST route including the SSE
tracker, and group orders (per-contributor guardrails, own-lines-only edits, host-only close,
order closes the group).

## Deployment (Vercel + Neon)

1. Create a Neon Postgres database (Vercel Marketplace or neon.tech) and set `DATABASE_URL`.
2. Import the repo into Vercel (or `npx vercel --prod`). Set env vars: `DATABASE_URL`,
   `GEMINI_API_KEY`, `GROQ_API_KEY`, `APP_URL=https://<prod-url>`, optional `GEMINI_MODEL`,
   `GROQ_MODEL`, `CONFIRM_TTL_SECONDS`, `SIM_*_SECONDS`, `CRON_SECRET`, `LLM_MIN_INTERVAL_MS`.
3. Run migrations and seed against Neon from your machine:
   `DATABASE_URL=<neon-url> npm run db:migrate && DATABASE_URL=<neon-url> npm run seed`
4. Verify: `BASE_URL=https://<prod-url> npm run smoke` and `BASE_URL=https://<prod-url> npm run evals`.

`GET /api/cron/tick` (optional, protect with `CRON_SECRET`) advances due order statuses in the
background; statuses are also derived lazily on every read, so no cron is required.

## Project layout

```
app/            Next.js App Router: pages (/group/[code]), /mcp, REST routes (incl. /api/groups), SSE stream
components/     Genie UI (chat, tool trace, cart, tracker, profile, auth, group order page)
hooks/          voice input/output, order SSE stream
lib/            commerce services (cart, confirmations, orders, groups), guardrails, MCP tools/server, agent, auth, db, sanitize
evals/          checks, feasibility, pricing, runner, scenarios, results
scripts/        migrate, seed, get-token, mcp-smoke
data/           dataset (restaurants.json, dishes.json, intents.json)
docs/           design doc, plan, walkthrough notes
```
