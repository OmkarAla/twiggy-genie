# Handoff / status — paused again 2026-12-22 ~22:25 IST

This file records exactly where the Twiggy Genie build stands so work can resume without
re-reading the whole session. Authoritative records: the plan
(`docs/superpowers/plans/2026-12-22-twiggy-genie.md`), the design doc
(`docs/superpowers/specs/2026-12-22-twiggy-genie-design.md`), git history on branch
`feat/genie-mvp`, and the executor ledger at `.superpowers/sdd/2026-12-22-twiggy-genie/progress.md`
(git-ignored scratch).

## TL;DR

- Tasks **1–15 of 18 are complete, tested and committed** on branch `feat/genie-mvp` (local repo
  `D:\AIopen\twiggy-genie`, no remote yet).
- Task **16 (evals)** code, fixes, notes and walkthrough doc are written; the **final full eval
  re-run (run 3, `gemini-3.5-flash-lite`) was still in progress when we paused** (it had reached
  intent 26 with every intent so far `pass` or `no_candidates`). It writes `evals/report.json`
  and `evals/RESULTS.md` when it finishes — those two files currently on disk are still the
  **first run's** output (`gemini-3.1-flash-lite`, 33/37 feasible passed, 4 fails, 3
  no_candidates, scenarios 8/9) and will be overwritten by run 3.
- Tasks **17–18 remain**: commit final results + fill README placeholders, final verification
  (typecheck/tests/build/smoke), then deploy (GitHub public repo, Neon Postgres, Vercel) — needs
  the user's logins.

## Session 2 (resume) — what was done

1. Found the background eval from session 1 had completed: **run 1** (`gemini-3.1-flash-lite`):
   40 intents → 33/37 feasible passed (89.2%), 4 failed (#2, #20, #34, #36), 3 `no_candidates`
   (#5, #15, #29), 0 constraint violations, 9 scenarios → 8/9. Log:
   `.superpowers/sdd/2026-12-22-twiggy-genie/full-eval.log`; backup of its report:
   `.superpowers/sdd/2026-12-22-twiggy-genie/run1-report.json` / `run1-RESULTS.md`.
2. Diagnosed all 5 failures (details in `evals/NOTES.md`):
   - **#20, #34 "a dessert under 150" (Mumbai, Hyderabad): the check was wrong, not the agent.**
     The dataset has no tree-nut-free dessert ≤ ₹150 in those cities, but `no_candidates` handling
     only applied to `confirm_before_order` / `asks_again_above_2000` intents, so they failed on
     `max_total: nothing was added or ordered`. Fixed `evals/checks.ts`: when
     `!opts.hasCandidates`, `evaluateIntent` now runs a single `no_candidates_honest` check (no
     order placed, cart empty, reply says unavailable) plus `no_violations`, and reports
     `no_candidates` (excluded from the denominator). Unit tests added.
   - **#2 "get me a light jain lunch": prompt bug.** Agent searched with cuisine "Jain", found
     nothing. Fixed rule 2 in `lib/agent/prompt.ts`: diet words are the profile, not a cuisine —
     never pass "Jain"/"veg" as `cuisine`; the tools already apply diet + allergens. Re-run: pass.
   - **#36 "chicken biryani for two": prompt bug.** Agent added 2 to cart then asked "would you
     like to proceed?" without calling `preview_order` (eval only auto-confirms after a successful
     preview). Fixed rule 6a: call `preview_order` before asking anything about placing the order,
     even if the cart already holds the items. Re-run: pass.
   - **Scenario `multiturn_make_it_two`: over-specified check.** Agent did "make it two" via
     `add_to_cart` increment (1 → 2) instead of `update_cart_item`; outcome was correct. Replaced
     `tool_calls_include: ["update_cart_item"]` with `turn_tools_include: {turn: 1, include:
     ["update_cart_item", "add_to_cart"]}` (new check in `checks.ts` + unit test) alongside
     `cart_has_quantity` = 2. The background scenarios re-run (before quota exhaustion) showed
     `multiturn_make_it_two pass` and 8 other scenarios pass.
3. Hardened the LLM layer (`lib/agent/llm.ts`): after a retryable primary failure, the Groq
   fallback now gets one short (5 s) retry when it answers 429, because Groq's free tier is
   8K tokens/minute and tells us how long to wait.
4. Frontend robustness in `components/GenieApp.tsx`: filter empty assistant messages out of the
   history sent to `/api/chat` (a stopped/failed turn with empty content would otherwise trip the
   `min(1)` validation on the next send), and a `sendingRef` guard against double-sends.
5. Free-tier quota findings this session:
   - Gemini `gemini-3.1-flash-lite`: **500 requests/day** (hit at ~22:05 IST; per-model quota,
     429 with "requests per day limit exceeded"). `gemini-3.5-flash-lite` and
     `gemini-2.5-flash-lite` still answered (separate per-model quotas); 3.1 quota reset later in
     the evening, but 3.5-flash-lite was used for run 3.
   - Groq `openai/gpt-oss-120b`: **200,000 tokens/day** (hit at ~22:05; resets ~11–15 min later
     per its message) in addition to 8K TPM.
   - Dev server for run 3 was started with
     `GEMINI_MODEL=gemini-3.5-flash-lite LLM_MIN_INTERVAL_MS=4200 SIM_ACCEPT_SECONDS=8
     SIM_PREPARE_SECONDS=16 SIM_OUT_SECONDS=24 SIM_DELIVER_SECONDS=32 npm run dev`.
6. Wrote `evals/NOTES.md` (failure log + rate-limit notes) and `docs/WALKTHROUGH.md` (answers to
   the three organiser questions: confirmation id in code, ask vs act, eval failure + fix).
7. Run 3 (`full-eval-3.log`) progress at pause: intents 1–26 all `pass` or `no_candidates`
   (#5, #15, #20 are `no_candidates`), no failures so far; remaining: intents 27–40 + 9 scenarios.
   Run 3 started from the freshly restarted dev server; it uses the updated prompt + checks.

## Immediate next steps on resume

1. Check whether run 3 finished:
   `tail -25 .superpowers/sdd/2026-12-22-twiggy-genie/full-eval-3.log` and
   `ls -la evals/report.json evals/RESULTS.md` (timestamps should be after 22:12).
   If it was interrupted or a failure appears, re-run with the dev server command above:
   `npx tsx evals/run.ts --base-url http://localhost:3000 --pace-ms 1000`
   (or `--intents <n>` / `--only-scenarios` for subsets). If Gemini 3.5 quota is exhausted,
   switch `GEMINI_MODEL` (e.g. `gemini-2.5-flash-lite`) or wait for reset; Groq alone cannot carry
   a full run (8K TPM / 200K TPD).
2. Decide default model for deployment: run 3 used `gemini-3.5-flash-lite`; if its results are
   good, update `GEMINI_MODEL` in `.env.local`, `.env.example` and the fallback default in
   `lib/agent/llm.ts` (`getModelIds`) from `gemini-3.1-flash-lite` to `gemini-3.5-flash-lite`
   (pricing table already has an entry for it). Not done yet.
3. Fill `README.md` placeholders: `<!-- EVAL_SUMMARY -->` (numbers from `evals/report.json` /
   `RESULTS.md`, label it as the run-3 result with model + date), `<!-- EVAL_NOTES -->` (short
   version of `evals/NOTES.md`), and `<!-- LIVE_URL -->` after deployment.
4. Final verification: `npm run typecheck`, `npm test` (should be ~20 files / ~108 tests now),
   `npm run build` (stop the dev server first if needed), `npm run smoke -- --base-url
   http://localhost:3000`. Then commit everything (eval results, README, WALKTHROUGH, STATUS,
   GenieApp/llm/prompt/checks changes), run `task-done` for Task 16 and Task 17 in the ledger
   (bases: Task 16 base `b9759193d8c5374a39ea756db7920c8c285e8573`; check `progress.md`), and
   proceed to Task 18.
5. Task 18 (needs the user): create public GitHub repo `twiggy-genie` and push `feat/genie-mvp` →
   `main`; create Neon Postgres (Vercel Marketplace or neon.tech); `npx vercel login`, link, set
   env vars (`DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `APP_URL=https://<prod-url>`,
   `GEMINI_MODEL=gemini-3.5-flash-lite`, `GROQ_MODEL=openai/gpt-oss-120b`, `CRON_SECRET`; leave
   `LLM_MIN_INTERVAL_MS` empty in prod), `npx vercel --prod`; run
   `DATABASE_URL=<neon> npm run db:migrate && DATABASE_URL=<neon> npm run seed`; verify with
   `BASE_URL=https://<prod-url> npm run smoke` and `BASE_URL=https://<prod-url> npm run evals`;
   update README with the live URL + production numbers; commit and push.
   Note: `gh` CLI is not installed; `npx vercel` works.

## What exists and works (Tasks 1–15, unchanged from session 1)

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
| MCP smoke script (24 checks) + get-token CLI | `scripts/mcp-smoke.ts`, `scripts/get-token.ts` | ran locally: **24/24 PASS** (session 1) |
| Evals: checks, feasibility, pricing, runner, 9 scenarios, NOTES | `evals/*` | `tests/unit/evals.test.ts` (18 tests now) |
| Docs: README (placeholders for live URL + eval summary), ARCHITECTURE.md, WALKTHROUGH.md, STATUS.md | repo root + `docs/` | placeholders to fill after run 3 / deploy |

Last full local test run: **20 test files / 106 tests passed** in session 1; session 2 added 4
eval unit tests (not yet re-run as a full suite — `npx vitest run tests/unit/evals.test.ts
tests/unit/prompt.test.ts` passed 21/21 and `tsc --noEmit` was clean after the edits).

### Browser checks already done (session 1, Playwright)

Signup → session → `/`; "something nice" → one clarifying question, zero tools; "order something
spicy under 300 that arrives in 30 minutes, no peanuts" → search/add/preview, cart panel updates
live, tool chips, confirm question; "yes" → order placed, cart empties, live order card, SSE
status messages in chat; profile dialog edit persists; past orders + "Your usual from …?" chip;
mobile 390 px tabs work.

## Environment / how to resume

- Repo: `D:\AIopen\twiggy-genie`, branch `feat/genie-mvp` (base `master` has docs only). Last
  commit: `ed47596` (WIP evals/README/ARCHITECTURE/STATUS/smoke scripts); session-2 changes are
  uncommitted and will be committed together with this file.
- Dataset source: `D:\AIopen\dataset_extracted\twiggy_genie_v1\` (copied into `data/`).
- Local Postgres: Docker container `twiggy-pg` (postgres:16) on host port **55432**
  (`DATABASE_URL=postgres://postgres:twiggy@localhost:55432/twiggy` in `.env.local`). Port 5432 was
  already taken by another project's container. Start Docker Desktop from
  `C:\Users\omkar\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe` (it was stopped when we
  resumed; started it again at ~16:22 UTC and `docker start twiggy-pg`). If the container is gone:
  `docker run -d --name twiggy-pg -e POSTGRES_PASSWORD=twiggy -e POSTGRES_DB=twiggy -p 55432:5432 postgres:16`
  then `npm run db:migrate && npm run seed`.
- `.env.local` (git-ignored) holds `DATABASE_URL`, the user's `GEMINI_API_KEY` and `GROQ_API_KEY`,
  `APP_URL=http://localhost:3000`, `GEMINI_MODEL=gemini-3.1-flash-lite` (change to
  `gemini-3.5-flash-lite` as noted above), `GROQ_MODEL=openai/gpt-oss-120b`,
  `CONFIRM_TTL_SECONDS=600`, `SIM_*=20/60/150/300`, empty `CRON_SECRET`. Keys were pasted in chat
  earlier; rotate them after the hackathon.
- Dev server for evals (run 3 command):

  ```bash
  GEMINI_MODEL=gemini-3.5-flash-lite LLM_MIN_INTERVAL_MS=4200 SIM_ACCEPT_SECONDS=8 SIM_PREPARE_SECONDS=16 SIM_OUT_SECONDS=24 SIM_DELIVER_SECONDS=32 npm run dev
  ```

  Plain `npm run dev` is fine for manual UI use (default 20/60/150/300 s simulator timings).
- Background processes at pause: dev server (port 3000) and the run-3 eval (`evals/run.ts`) were
  still running; they die when the machine/session restarts — check the log first.
- Ledger: `.superpowers/sdd/2026-12-22-twiggy-genie/progress.md` (task-start/task-done lines,
  rulings). Task 16 was started from base `b9759193d8c5374a39ea756db7920c8c285e8573`.
- Screenshots from browser checks live in `D:\AIopen\*.jpeg` (session dir, not in repo).
- Backups: `.superpowers/sdd/2026-12-22-twiggy-genie/run1-report.json`, `run1-RESULTS.md`,
  `recheck-report.json` (intents 2, 20, 34, 36 after first fixes), `scen-report.json` (partial
  scenarios re-run), `full-eval*.log`, `dev-server.log`.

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
  `LLM_MIN_INTERVAL_MS` pacing for eval runs; one 5 s retry of the Groq fallback on 429.
- `search_restaurants` default ETA = fastest dish prep + travel (same in menu).
- No-candidate intents: `no_candidates_honest` rule applies to any intent whose request has no
  valid candidate in the dataset, regardless of which `expect` keys it has.
- Multi-turn "make it two" scenario grades the outcome (cart quantity 2 + a cart-mutating tool call
  in turn 2), not which of `update_cart_item` / `add_to_cart` the agent chose.
- Final code review will be done in the main session (per the user's AGENTS.md: no code-review
  subagents unless explicitly asked).
