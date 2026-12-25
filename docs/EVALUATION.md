# Evaluator review — 2026-12-25

Reviewer pass over the shipped Twiggy Genie repo (brief, design, code, tests, evals, production).
Scope: contract compliance (M1–M6), MCP/API/server correctness, security & privacy, agent/AI
quality, accessibility/UX, docs consistency, shipping risk.

## Verdict

**Approve** (after the fixes below, all verified). Confidence: high on contract/guardrails/tests;
medium on third-party free-tier behaviour (Gemini/Groq quotas).

Fixed during this pass (commit `07b12de`), all covered by tests and re-verified:

1. **Profile value normalisation on every auth/profile route (P1).** `/api/eval/token`, signup and
   `PATCH /api/me` used strict `z.enum` for diet/city/allergens, so a caller sending `"non-veg"`,
   `"bangalore"`, `"Peanuts"` or an extra allergen name got a `400`. Now values are normalised in
   `lib/auth/users.ts` (case, spacing, common aliases: `vegetarian→veg`, `non-veg/non_veg→nonveg`,
   `bangalore→Bengaluru`, `new_delhi→Delhi`, `bombay→Mumbai`, `madras→Chennai`, `peanuts→peanut`,
   `tree nuts→tree_nut`, `milk/lactose→dairy`, `wheat→gluten`, `soya→soy`, `prawns/shrimp→shellfish`,
   …); unknown allergen strings are kept (they simply match nothing) so a profile never fails to be
   created; unknown diet/city still return `400 INVALID_INPUT`.
2. **Post-login open redirect via backslash (P2 security).** `next` accepted `/…` unless it started
   with `//`; `/\evil.example` is normalised by browsers to `//evil.example`. Replaced with
   `lib/safe-next.ts` (`safeNextPath`) rejecting `//`, backslashes, control chars and over-long
   values; used by login, signup and the auth form. Unit tests added.
3. **Group-chat rule for non-host members (P2 agent correctness).** MCP cart tools act on the
   caller's own cart; a group member asking Genie to add a dish would have added to their solo cart.
   Prompt rule 11 now tells Genie: hosts preview/order the shared cart; non-hosts point to
   `/group/<code>` and never claim to have added to the group cart. Prompt unit test added.
4. **Dead code / stale docs (P3).** Removed unused `UserRow` re-exports (`orders.ts`, `groups.ts`),
   the unused `blockedReason` re-export (`cart.ts`), and a comment in `evals/pricing.ts` claiming an
   `EVAL_PRICE_*` override that does not exist. README test list updated (24 files / 126 tests).
5. **Valid button markup + header hygiene (P3).** `<p>` children inside `<button>` in the group
   restaurant picker replaced with block `<span>`s; `poweredByHeader: false` in `next.config.ts`.

## What works (evidence)

- **Contract:** `POST /api/eval/token` creates a fresh user per call and returns a `tg_` bearer
  token (`app/api/eval/token/route.ts`); `/mcp` is stateless Streamable HTTP with bearer auth
  (`lib/mcp/server.ts`, 401 + `WWW-Authenticate: Bearer`); all 8 required tools + 3 helpers exist
  with typed Zod input/output schemas (`lib/mcp/tools.ts`); dataset ids untouched. Verified by the
  official MCP SDK client (`scripts/mcp-smoke.ts`, 24/24 on local, `next start` and production)
  and `tests/integration/mcp.test.ts`.
- **Guardrails in the service layer** (`lib/commerce/*`): diet matrix, allergen conflicts, closed
  restaurants, one restaurant per cart, quantity bounds, per-contributor validation for group
  carts. Confirmation id is single-use, expiring, bound to `sha256(user|restaurant|address|
  lines|total)` and consumed inside the order transaction with `UPDATE … WHERE status='active'`
  (`orders.ts`), so replay/concurrent double-place fails `CONFIRMATION_USED`. Above ₹2,000 requires
  `confirm_high_value` without consuming the confirmation (`HIGH_VALUE_CONFIRMATION_REQUIRED`).
- **Injection defence:** description allowlist sanitizer at seed time; raw descriptions never in
  API/MCP output or prompts; prompt marks tool output as untrusted; no MCP tool mutates profile or
  address. Covered by `tests/unit/sanitize.test.ts` (all 8 injected descriptions), menu/search
  tests, smoke and eval scenarios.
- **Group orders:** per-contributor lines (`cart_items.added_by_user_id`), own-lines-only edits
  and clears, host-only close, order placement closes the group in the same transaction,
  membership checks (`NOT_A_MEMBER`), backfill migration for existing rows. 8 tests + browser +
  production API walkthrough.
- **Evals:** roster of 40 intents with deterministic checks plus 9 adversarial scenarios; honest
  separation of `no_candidates`; failures documented in `evals/NOTES.md` with root cause + fix
  (no-candidate classification, diet words vs cuisines, preview before asking, step-cap loops,
  over-specified scenario check). Production run: see `evals/RESULTS-prod.md`.
- **Tests:** 24 files / 126 tests, sequential files to avoid shared-Postgres races; typecheck and
  `next build` clean; `npm audit --omit=dev` 0 vulnerabilities; no secrets in tracked files.
- **UI/UX:** distinctive plum/marigold system, responsive three-pane + mobile tabs, labelled
  controls, `aria-pressed`/`aria-current`, focus-visible ring, reduced-motion media query,
  labelled loading/empty/error states. Production console: 0 errors after fixing the two hydration
  mismatches (post-mount suggestion bucket; IST timestamps).

## Remaining findings (not fixed; accepted or backlog)

- **P2 — No rate limiting** on `/api/eval/token` (unauthenticated per contract), `/api/auth/*` or
  `/api/chat` (triggers LLM calls). Mitigation for the hackathon: low traffic; next step: Vercel
  WAF / token bucket per IP and per user.
- **P2 — Group carts are web-only.** Members can't add to the host's group cart from their own
  MCP/Genie chat; the prompt now directs them to `/group/<code>`. Documented in the design note.
- **P2 — Security headers.** Only `X-Powered-By` was disabled; add CSP, `frame-ancestors`,
  `Referrer-Policy` for production hardening.
- **P3 — `get_menu` shows `can_add: true` for dishes of a closed restaurant** (the restaurant-level
  `is_open` flag is false and the server refuses adds with `RESTAURANT_CLOSED`). Consider folding
  the open state into `can_add`.
- **P3 — Housekeeping:** expired sessions/confirmations/ephemeral tokens are never purged;
  `signUp` and `addToCart` have check-then-insert races that could surface as 500 instead of
  `EMAIL_TAKEN` / merged quantity; `updateProfile` accepts `lat` without `lng`.
- **P3 — Accessibility polish:** some hint text uses `text-paper/50` (~low contrast) and a few
  icon/qty targets (28–36 px) are below 44 px; voice relies on Chrome/Edge Web Speech (button is
  hidden elsewhere with no explanation).
- **P3 — Eval coverage gaps:** group orders, voice and other browser-only paths are verified by
  integration tests + browser walkthrough, not by the automated eval runner; list prices in
  `evals/pricing.ts` are assumptions (documented).

## Cut list (for a time-boxed submission)

- Must ship: the guards above (confirmation flow, allergen/diet/closed-restaurant checks,
  sanitizer, per-contributor group validation, `/api/eval/token`), MCP smoke, tests, README.
- If stable: group orders, Hinglish/voice/time suggestions, live SSE tracker.
- First to cut: voice toggle, `CRON_SECRET` tick endpoint, group polling (6 s) — all optional.

## Verification commands

```bash
npx tsc --noEmit && npx vitest run        # 24 files / 126 tests
npm run build
BASE_URL=https://twiggy-genie-theta-bay.vercel.app npm run smoke
BASE_URL=https://twiggy-genie-theta-bay.vercel.app npx tsx evals/run.ts --base-url $BASE_URL --pace-ms 3000
```
