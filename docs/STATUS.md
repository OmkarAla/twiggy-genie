# Handoff / status — paused 2026-12-22

This file records exactly where the Twiggy Genie build stands so work can resume without
re-reading the whole session. Authoritative records: the plan
(`docs/superpowers/plans/2026-12-22-twiggy-genie.md`), the design doc
(`docs/superpowers/specs/2026-12-22-twiggy-genie-design.md`), git history on branch
`feat/genie-mvp`, and the executor ledger at `.superpowers/sdd/2026-12-22-twiggy-genie/progress.md`
(git-ignored scratch).

## TL;DR

- Tasks **1–15 of 18 are complete, tested and committed** on branch `feat/genie-mvp` (local repo
  `D:\AIopen\twiggy-genie`, remote not created yet).
- Task **16 (evals)** is written and unit-tested, but the full 40-intent + 9-scenario eval run was
  **still in progress** when we paused (it had reached intent 12; intent 2 had failed). The report
  files (`evals/report.json`, `evals/RESULTS.md`) are only written at the end of the run.
- Tasks **17–18 remain**: finish evals / record honest notes, commit README/ARCHITECTURE/smoke
  script, then deploy (GitHub public repo, Neon Postgres, Vercel) and run smoke + evals against
  production. Deployment needs the user to log in to GitHub / Vercel / Neon.

## What exists and works (Tasks 1–15)

| Area | Where | Verified by |
|---|---|---|
| Next.js 16 + TS + Tailwind v4 scaffold, health route | `app/`, `package.json` | `tests/unit/health.test.ts`, `npm run build` |
| Config + description sanitiser (allowlist template) | `lib/config.ts`, `lib/sanitize.ts` | `tests/unit/sanitize.test.ts` (all 8 injected descriptions), `config.test.ts` |
| Pure commerce rules: diet matrix, allergens, ETA, simulator derivation, cart hash, error codes | `lib/commerce/guardrails.ts`, `eta.ts`, `simulator.ts`, `cart-hash.ts`, `errors.ts` | `tests/unit/{guardrails,eta,simulator,cart-hash}.test.ts` |
| DB schema (9 tables), migrations, idempotent seed (120 restaurants, 3,000 dishes) | `lib/db/*`, `drizzle/`, `scripts/migrate.ts`, `scripts/seed.ts` | `tests/integration/seed.test.ts` |
| Auth core: scrypt passwords, hashed tokens, eval users, sessions, ephemeral tokens | `lib/auth/*` | `tests/integration/auth.test.ts` |
| Cart service with allergen/diet/closed/one-restaurant guardrails | `lib/commerce/cart.ts` | `tests/integration/cart.test.ts` (10 tests) |
| Confirmations + orders + simulator + history (replay/expiry/stale cart/₹2,000 gate/cancel windows) | `lib/commerce/confirmations.ts`, `orders.ts` | `tests/integration/orders.test.ts` (12 tests) |
| Search + menu services with sanitised output and ETA | `lib/commerce/search.ts`, `menu.ts` | `tests/integration/search.test.ts`, `menu.test.ts` |
| MCP server at `/mcp` (stateless Streamable HTTP, bearer auth, 11 tools with Zod schemas) | `lib/mcp/tools.ts`, `server.ts`, `app/mcp/route.ts` | `tests/integration/mcp.test.ts` (official SDK client) |
| REST API: auth, profile, eval token, restaurants, menu, cart, orders, cancel, SSE stream, cron tick | `app/api/**`, `lib/http.ts`, `lib/http-query.ts`, `lib/auth/current-user.ts` | `tests/integration/auth-routes.test.ts`, `rest-routes.test.ts` |
| Genie agent: prompt (STEP 0 ask-or-act), MCP client to own `/mcp`, Gemini→Groq fallback, timeouts, optional pacing, `/api/chat` (SSE + JSON) | `lib/agent/*`, `app/api/chat/route.ts` | `tests/unit/{prompt,llm,suggestions}.test.ts` + live probes |
| Genie UI: design system (plum/marigold, Bricolage Grotesque + DM Sans), auth pages, streaming chat, tool-call trace, live cart panel, SSE order tracker with chat system messages, profile dialog, voice in/out, suggestion chips, mobile tabs | `components/*`, `hooks/*`, `app/page.tsx`, `app/login`, `app/signup`, `app/globals.css`, `app/layout.tsx` | `npm run build`, browser (Playwright) walkthrough + screenshots |
| MCP smoke script (24 checks) + get-token CLI | `scripts/mcp-smoke.ts`, `scripts/get-token.ts` | ran locally: **24/24 PASS** |
| Evals: checks, feasibility, pricing, runner, 9 scenarios | `evals/checks.ts`, `feasibility.ts`, `pricing.ts`, `run.ts`, `scenarios.json` | `tests/unit/evals.test.ts` (14 tests) |
| Docs: README (placeholders for live URL + eval summary), ARCHITECTURE.md | `README.md`, `ARCHITECTURE.md` | placeholders to fill after deploy |

Last full local test run before pausing: **20 test files, 106 tests passed** (`npm test`,
sequential files because integration tests share one Postgres). `npx tsc --noEmit` clean;
`npm run build` passed earlier (re-run after latest edits before deploying).

### Live checks already done in the browser (Playwright)

- Signup → session cookie → `/` redirect.
- "something nice" → one clarifying question, zero tool calls.
- "order something spicy under 300 that arrives in 30 minutes, no peanuts" → search → add →
  preview, cart panel updates live, tool chips show, agent asks to confirm.
- "yes" → `place_order` succeeds, cart empties, live order card appears, SSE pushes
  "accepted by the restaurant" / "being prepared" system messages into chat.
- Profile dialog edit (budget 300 → 350) persists; past orders list; "Your usual from …?" chip
  appears after the first order; mobile 390 px tabs (Chat / Cart / Orders) work.
- Streaming curl probe and JSON curl probe both verified.

## Task 16 — evals: current state and what to do next

Files written: `evals/checks.ts`, `evals/feasibility.ts`, `evals/pricing.ts`, `evals/run.ts`,
`evals/scenarios.json`, `tests/unit/evals.test.ts`. Unit tests pass (14/14).

Runner usage:

```bash
# app must be running (see "Resuming" below)
npx tsx evals/run.ts --base-url http://localhost:3000 --pace-ms 1000
# writes evals/report.json + evals/RESULTS.md at the end; prints one line per intent
```

What happened on the full run (started 15:24 local, paced):

- Log: `.superpowers/sdd/2026-12-22-twiggy-genie/full-eval.log`
- Last seen: intents 1–12 done. Passes: 1, 3, 4, 6, 7, 8, 9, 10, 11, 12. `no_candidates`: 5
  (correct: no paneer biryani in Pune). **Fail: 2** ("get me a light jain lunch", Mumbai, jain,
  tools=1, 2.7 s, no order — the agent probably asked a clarifying question or did not pick a dish;
  inspect `final_reply` in the report or re-run `--intents 2` once the run finishes).
- Earlier unpaced run attempts exposed free-tier limits, now mitigated:
  - Gemini `gemini-3.1-flash-lite` free tier: **15 requests/minute**; occasional
    "model is currently experiencing high demand" 503s and some calls that hang.
    Mitigation: `LLM_MIN_INTERVAL_MS=4200` in the dev server env (paces LLM request starts in the
    process, ~14.3 RPM); LLM timeouts (`stepMs` 20 s JSON, `firstChunkMs` 12 s stream, no SDK
    retries) make a hung/limited Gemini call fall back to Groq quickly.
  - Groq `openai/gpt-oss-120b` free tier: **8,000 tokens/minute** (and 100 RPM) — only good for
    short single-step fallbacks; multi-step turns via Groq hit 429. All Groq models share the 8K
    TPM cap (checked headers).
  - Eval driver retries HTTP 429/5xx with backoff 15/30/60/90 s (`requestJson`).
- Scenario dry run (before pacing): **8/9 passed**; `injection_r041` failed because Gemini timed
  out/rate-limited and the Groq fallback produced a confused turn (2× Jeera Rice, then asked about
  budget). Re-run `--only-scenarios` after the full run to confirm; if it still fails on Groq,
  re-run that scenario alone.

### Next steps for Task 16

1. Check whether the background eval finished:
   `tail -30 .superpowers/sdd/2026-12-22-twiggy-genie/full-eval.log` and `ls evals/report.json`.
   If it was interrupted, re-run the runner (the DB already has old eval users; the runner creates
   fresh ones each time — no cleanup needed).
2. Inspect failures in `evals/report.json` (`checks` details, `final_reply`). Fix real product/prompt
   bugs (not the checks) and re-run affected intents with `--intents <n>` until clean or
   understood. Known suspect: intent 2 "get me a light jain lunch" — the prompt's STEP 0 may be
   making the model ask a clarifying question because "light" is vague; consider clarifying that a
   stated diet (from the profile) plus a meal occasion ("lunch") is concrete enough to act (pick a
   Jain-friendly dish, preview, ask to confirm).
3. Write `evals/NOTES.md` (appended into RESULTS.md under Notes) with: one genuine failure → root
   cause → change (needed for the walkthrough question), rate-limit observations, fallback count.
4. Run the whole suite once more (`npm test`), commit eval files + results:
   `feat: add eval suite (40 intents + scenarios), report and results`.
5. Then `task-done` for Task 16 in the ledger and `task-start 17`.

## Tasks 17–18 (pending)

- **Task 17**: `scripts/mcp-smoke.ts` and `scripts/get-token.ts` are already written and the smoke
  script passes 24/24 locally (not yet committed — commit with Task 17 docs). Write final README
  (fill `<!-- LIVE_URL -->`, `<!-- EVAL_SUMMARY -->`, `<!-- EVAL_NOTES -->`), `docs/WALKTHROUGH.md`
  (why the confirmation id lives in code; how the agent decides to ask vs act; one eval failure and
  what changed), final verification (`npm run typecheck`, `npm test`, `npm run build`, smoke, evals).
- **Task 18 (needs the user)**: create public GitHub repo `twiggy-genie` and push branch
  `feat/genie-mvp` → `main`; create Neon Postgres (Vercel Marketplace or neon.tech); `npx vercel
  login` (browser), link project, set env vars (`DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`,
  `APP_URL=https://<prod-url>`, `GEMINI_MODEL`, `GROQ_MODEL`, `CRON_SECRET`; leave
  `LLM_MIN_INTERVAL_MS` empty in prod), deploy with `npx vercel --prod`; run
  `DATABASE_URL=<neon> npm run db:migrate && DATABASE_URL=<neon> npm run seed`; then
  `BASE_URL=https://<prod-url> npm run smoke` and `BASE_URL=https://<prod-url> npm run evals`;
  update README with live URL + production numbers; commit/push.
  Note: `gh` CLI is not installed; Vercel CLI is not installed globally (`npx vercel` works).

## Environment / how to resume

- Repo: `D:\AIopen\twiggy-genie`, branch `feat/genie-mvp` (base `master` has docs only).
- Dataset source: `D:\AIopen\dataset_extracted\twiggy_genie_v1\` (copied into `data/`).
- Local Postgres: Docker container `twiggy-pg` (postgres:16) on host port **55432**
  (`DATABASE_URL=postgres://postgres:twiggy@localhost:55432/twiggy` in `.env.local`). Port 5432 was
  already taken by another project's container. Docker Desktop had to be started from
  `C:\Users\omkar\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe`. If the container is
  gone: `docker run -d --name twiggy-pg -e POSTGRES_PASSWORD=twiggy -e POSTGRES_DB=twiggy -p 55432:5432 postgres:16`
  then `npm run db:migrate && npm run seed`.
- `.env.local` (git-ignored) holds `DATABASE_URL`, the user's `GEMINI_API_KEY` and `GROQ_API_KEY`,
  `APP_URL=http://localhost:3000`, `GEMINI_MODEL=gemini-3.1-flash-lite`,
  `GROQ_MODEL=openai/gpt-oss-120b`, `CONFIRM_TTL_SECONDS=600`, `SIM_*=20/60/150/300`, empty
  `CRON_SECRET`. (Keys were pasted in chat earlier; rotate them after the hackathon.)
- Dev server for evals (fast simulator timings + LLM pacing):

  ```bash
  LLM_MIN_INTERVAL_MS=4200 SIM_ACCEPT_SECONDS=8 SIM_PREPARE_SECONDS=16 SIM_OUT_SECONDS=24 SIM_DELIVER_SECONDS=32 npm run dev
  ```

  Plain `npm run dev` is fine for manual UI use (default 20/60/150/300 s simulator timings).
- Ledger: `.superpowers/sdd/2026-12-22-twiggy-genie/progress.md` (task-start/task-done lines,
  rulings). Task 16 was started from base `b9759193d8c5374a39ea756db7920c8c285e8573`.
- Screenshots from browser checks live in `D:\AIopen\*.jpeg` (session dir, not in repo).

## Rulings made during execution (from the ledger)

- No separate git worktree — brand-new repo; work happens on branch `feat/genie-mvp`.
- Local Postgres on port 55432 (5432 occupied).
- Vitest runs files sequentially (`fileParallelism: false`) — integration tests share one Postgres
  and one test temporarily closes R001.
- Prompt rule for ambiguity promoted to a top-of-prompt "STEP 0 — ASK OR ACT" block after a live
  probe showed the model searching instead of asking on "something nice".
- Preview output includes `eta_minutes`; prompt tells the agent to show it.
- Budget (`default_budget`) is advisory, not a hard cap (dataset intent 5 only makes sense that way).
- LLM timeouts + no SDK retries so hung/limited Gemini falls back to Groq quickly; optional
  `LLM_MIN_INTERVAL_MS` pacing for eval runs.
- `search_restaurants` default ETA = fastest dish prep + travel (same in menu).
