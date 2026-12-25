# Status — 2026-12-25 — ALL TASKS (1–18) + BONUSES + EVALUATOR PASS DONE

Twiggy Genie is built, tested, evaluated, deployed — all four bonus features are live (voice
in/out, Hinglish, time-of-day suggestions, group orders) and an evaluator review pass has been
run and its fixes deployed (`docs/EVALUATION.md`, verdict Approve; commits `07b12de`, `027799a`).
Deployed production code = `027799a` on `main` (GitHub pushed). Optional polish only (see
"Ideas if there is time" at the end). Plan: `docs/superpowers/plans/2026-12-22-twiggy-genie.md`;
design: `docs/superpowers/specs/2026-12-22-twiggy-genie-design.md`; group-orders design note:
`docs/superpowers/specs/2026-12-24-group-orders-design.md`; evaluation:
`docs/EVALUATION.md`; architecture: `ARCHITECTURE.md`; executor ledger (git-ignored):
`.superpowers/sdd/2026-12-22-twiggy-genie/progress.md`.

## Final production eval (2026-12-25, after group orders + evaluator deploy)

- `evals/run.ts --base-url https://twiggy-genie-theta-bay.vercel.app --pace-ms 3000` →
  `evals/report-prod.json` + `evals/RESULTS-prod.md`: **35/35 feasible passed (100 %), 0 failed,
  5 no_candidates, 0 constraint violations, scenarios 9/9**, avg 2.85 tool calls, avg 31.8 s
  (3 s pacing included), p95 57.1 s, 692,591 in / 6,881 out tokens, imputed $0.2250 (billed
  $0.00), 0 Groq fallbacks. README production table updated.
- MCP smoke on production: 24/24.

## Evaluator pass (2026-12-25) — fixed & deployed

- **Profile normalisation (P1):** `/api/eval/token`, signup and `PATCH /api/me` accept variants
  (`non-veg`, `vegetarian`, `bangalore`/`bombay`/`madras`/`new_delhi`, `Peanuts`, `tree nuts`,
  `milk`, `wheat`, `soya`, `eggs`, `prawns`…); unknown allergens are kept (match nothing), unknown
  diet/city still 400. Verified on production: `{"diet":"non-veg","city":"bangalore",
  "allergens":["Peanuts","tree nuts"]}` → `nonveg` / `Bengaluru` / `["peanut","tree_nut"]`.
- **Open-redirect hardening (P2):** `lib/safe-next.ts` rejects `//`, backslashes and control chars
  in `?next=`; unit tests.
- **Group member chat rule (P2):** prompt rule 11 now tells Genie that non-host members' cart
  tools act on their own cart and to point them to `/group/<code>`; prompt test.
- **Hygiene (P3):** removed dead re-exports + stale `EVAL_PRICE_*` comment; valid button markup in
  the group restaurant picker; `poweredByHeader: false`.
- Tests after fixes: **24 files / 126 tests pass**, `tsc` clean, build passes, **prod smoke 24/24**.
- Remaining accepted/backlog findings (rate limits, security headers, group carts web-only,
  housekeeping, contrast/touch-size polish) are listed in `docs/EVALUATION.md`.

## Group orders (bonus) — shipped & deployed 2026-12-25

- **What:** host taps "Start a group order" (or "Order with friends") in the cart panel → 6-char
  share code + `/group/<code>` link. Friends open the link, **must sign in** (redirect back via
  `?next=`), see a join card, join, then browse the shared restaurant menu and add dishes. Every
  add/update/order line is validated against **the contributor's own diet + allergens**; same
  dish from two people = two lines. Members edit only their own lines; `clear_cart` clears only
  the caller's lines. Host closes the group or places the order through Genie (the prompt now
  carries a trusted `GROUP` block and rule 11, so a veg host won't refuse a friend's non-veg dish);
  placing the order marks the group `ordered` and closes it.
- **Schema:** `groups`, `group_members`, `cart_items.added_by_user_id` (+ unique per contributor);
  migration `drizzle/0001_needy_zaran.sql` backfills existing rows through `carts.user_id` —
  applied locally and on Neon.
- **API:** `POST /api/groups`, `GET /api/groups/active`, `GET /api/groups/[code]`,
  `POST /api/groups/join`, `POST /api/groups/[code]/items`,
  `PATCH|DELETE /api/groups/[code]/items/[dishId]`, `POST /api/groups/[code]/close`.
- **Tests:** `tests/integration/groups.test.ts` (7) + `tests/integration/group-routes.test.ts`
  (1) + prompt test for the GROUP block → **23 files / 121 tests pass**; build + MCP smoke 24/24
  pass; solo eval intents 1 & 4 still pass.
- **Browser walkthrough (local):** host created group `Q8FAYT`, picked Chaat Hub 1, added Idli
  Sambar; friend signed up via `?next=/group/Q8FAYT`, joined, added a non-veg dish (allowed,
  harsher check would have blocked it for the veg host); host's panel showed the group cart with
  "by you" / "by Ravi Kumar"; host asked Genie to order the group cart → preview showed both
  lines → "yes" → order `ord_ccb1e165…` placed (₹686, 2 lines, one non-veg), group → `ordered`.
  Found & fixed in that pass: Genie refusing group carts because the host's profile saw a
  friend's non-veg dish (added GROUP context + prompt rule 11).
- **Production verification:** deploy `d6aca0d` + hydration/favicon fix `8a192e2`; API flow on
  prod: create group → outsider preview → join → friend adds non-veg → host adds veg → host
  blocked from non-veg (DIET_VIOLATION) → host can't edit friend's line (404) → friend qty 2 →
  host previews ₹858 → places (PLACED) → group `ordered` → friend add gets GROUP_CLOSED →
  non-host close 403 FORBIDDEN. Prod UI: group banner + "Start a group order" render; past-order
  timestamps now formatted in IST (`timeZone: 'Asia/Kolkata'`) and an `app/icon.svg` favicon was
  added — production console errors now **0** (previously one hydration mismatch on pages with
  past orders because SSR used UTC).

## Deployed (2026-12-24, updated 2026-12-25)

- **GitHub (public):** https://github.com/OmkarAla/twiggy-genie — branch `main` tracks
  `feat/genie-mvp` (now at `8a192e2` + docs commit).
- **Production URL:** https://twiggy-genie-theta-bay.vercel.app — MCP endpoint
  `https://twiggy-genie-theta-bay.vercel.app/mcp`.
- **Neon Postgres:** migrated + seeded (120 restaurants, 3,000 dishes; 8 injected descriptions
  sanitised).
- **Vercel project:** `twiggy-genie` (`prj_th4edmMqmQOO0Hs7FCsfwSyG7M0O`, team
  `team_CHjfnnUjqfplmjA2LIxbUO1z`); production env vars set: `DATABASE_URL`, `GEMINI_API_KEY`,
  `GROQ_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `GROQ_MODEL=openai/gpt-oss-120b`,
  `APP_URL=https://twiggy-genie-theta-bay.vercel.app`, `CRON_SECRET`. `LLM_MIN_INTERVAL_MS` not
  set in prod. Deploy command: `npx vercel@latest deploy --prod --yes --token <token>`.
- **Verified on production:** `/api/health` 200; `/login` + `/signup` 200; `npm run smoke --
  --base-url https://twiggy-genie-theta-bay.vercel.app` → **24/24 PASS**; browser signup + chat
  ("something nice" → one clarifying question, streaming) works; Gemini chat probe works
  (fallback False). Fixed a React hydration mismatch (time-of-day suggestions computed from
  `new Date()` during SSR) by computing suggestions after mount — redeployed, console errors 0.
- **Secrets:** Vercel token, Neon URL and prod URL are in the git-ignored scratch file
  `.superpowers/sdd/2026-12-22-twiggy-genie/deploy-env.sh` (not in the repo). Rotate the Vercel
  token + Gemini/Groq keys after the hackathon (they were shared in chat).
- **Production eval (completed 2026-12-24 19:58 IST):** `evals/run.ts --base-url <prod>
  --pace-ms 3000 --out evals/report-prod.json --md evals/RESULTS-prod.md` → **35/35 feasible
  passed (100 %), 0 failed, 5 no_candidates, 0 constraint violations, scenarios 9/9**, avg 2.80
  tool calls, avg latency 31.3 s (includes 3 s pacing), p95 60.5 s, 656,384 in / 6,895 out
  tokens, imputed $0.2103 (billed $0.00), 1 Groq fallback. Results committed and linked from
  README. (An earlier detached prod run was killed at intent 25; the harness-tracked rerun
  completed cleanly.)

## Ideas if there is time (optional, not required)

- Connect the GitHub repo to the Vercel project so pushes to `main` auto-deploy (currently
  deployed with `npx vercel --prod`).
- Add a Vercel cron for `/api/cron/tick` (optional — statuses already advance lazily on read).
- Rotate the Vercel token and the Gemini/Groq keys after the hackathon (they were pasted in chat).
- Group orders shipped 2026-12-25 (see above); payment splitting and removing other members'
  items remain out of scope by design.

## Final verification (just run, all green)

- `npx tsc --noEmit` — clean.
- `npx vitest run` — **21 files, 112 tests passed**.
- `npm run build` — succeeded.
- `npm run start` + `npm run smoke -- --base-url http://localhost:3000` — **24/24 checks PASS**
  (auth 401s, tools/list 11 tools, search/menu, guardrails, preview→place→track→cancel, replay,
  cart-changed, above-₹2,000 gate, cart edit helpers, history).
- Pages: `/login` 200, `/signup` 200, `/` 307 to `/login` when signed out.
- No API keys in tracked files (grep for `AIza…` / `gsk_…` clean); `.env.local` git-ignored.

## Final eval run (run 4, 2026-12-23, `gemini-3.5-flash-lite`, free tier, paced)

`evals/report.json` + `evals/RESULTS.md` committed:

- 40 intents: **35 passed, 1 failed, 4 no_candidates**; feasible = 36 → **task success 97.2 %**;
  **0 constraint violations**; avg 2.83 tool calls; avg latency 10.8 s; p95 25.9 s; tokens
  642,224 in / 8,245 out; imputed cost $0.2028 at list price; **actual billed $0.00**; 8 intents
  used the Groq fallback.
- 9 supplementary scenarios: **9/9 passed**.
- The one failure: **intent 20** ("a dessert under 150", Mumbai — no valid dish exists): agent
  looped 12 tool calls and hit `MAX_STEPS` with an empty reply. Fix: prompt rule 3 ("do not run
  more than 2–3 searches/menu lookups… stop and tell the user honestly"). Re-run of intents 1 + 20
  after the change: intent 20 → `no_candidates` in 3 tool calls (3.6 s), intent 1 → pass.
- All failures and fixes across both runs are written up in `evals/NOTES.md`; walkthrough answers
  in `docs/WALKTHROUGH.md`; README has the summary table + honest notes.
- Run 1 backup (gemini-3.1-flash-lite, 33/37, pre-fix): `.superpowers/.../run1-report.json`.

## Task 18 — deploy (needs the user)

1. **GitHub (public repo, required by the brief).** Create an empty public repo `twiggy-genie`
   on github.com (no README/gitignore), then either let Git Credential Manager prompt on push, or
   add a deploy key/HTTPS token:
   ```bash
   cd /d/AIopen/twiggy-genie
   git remote add origin https://github.com/<user>/twiggy-genie.git
   git push -u origin feat/genie-mvp:main
   ```
   (`gh` CLI is not installed. `ssh -T git@github.com` may already work via ~/.ssh/known_hosts —
   check first.)
2. **Neon Postgres.** Create a free Neon project (neon.tech) or add Neon from the Vercel
   Marketplace; copy the pooled connection string (`postgresql://…@…neon.tech/neondb?sslmode=require`).
3. **Vercel.** `npx vercel login` (user completes the browser/email step), then
   `npx vercel link` (create project `twiggy-genie`), then set env vars for production:
   `DATABASE_URL=<neon>`, `GEMINI_API_KEY=<key>`, `GROQ_API_KEY=<key>`,
   `APP_URL=https://<prod-url>`, `GEMINI_MODEL=gemini-3.5-flash-lite`,
   `GROQ_MODEL=openai/gpt-oss-120b`, `CRON_SECRET=<random>`; leave `LLM_MIN_INTERVAL_MS` empty.
   Deploy: `npx vercel --prod` (or connect the GitHub repo to Vercel for auto-deploy).
4. **Migrate + seed Neon** from this machine:
   ```bash
   cd /d/AIopen/twiggy-genie
   DATABASE_URL=<neon> npx tsx scripts/migrate.ts
   DATABASE_URL=<neon> npx tsx scripts/seed.ts     # 120 restaurants, 3000 dishes
   ```
5. **Verify production:**
   ```bash
   BASE_URL=https://<prod-url> npm run smoke
   BASE_URL=https://<prod-url> npx tsx evals/run.ts --base-url https://<prod-url> --pace-ms 1000
   ```
   (Mind the Gemini free-tier daily quota — 500 req/day per model; if exhausted use
   `GEMINI_MODEL=gemini-2.5-flash-lite` on Vercel or wait for Pacific midnight (~1:30 PM IST).)
   Open the site, sign up, place one test order, check live tracking.
6. **Finish docs:** replace the "deployment pending" note at the top of `README.md` with the live
   URL; add production smoke/eval numbers to the README/RESULTS note; commit and push.

## Local environment (for reference)

- Repo `D:\AIopen\twiggy-genie`, branch `feat/genie-mvp`. Local Postgres: Docker container
  `twiggy-pg` on port **55432** (`DATABASE_URL=postgres://postgres:twiggy@localhost:55432/twiggy`).
  Start Docker Desktop from `C:\Users\omkar\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe`
  then `docker start twiggy-pg` if stopped.
- `.env.local` (git-ignored): `DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`,
  `GEMINI_MODEL=gemini-3.5-flash-lite`, `GROQ_MODEL=openai/gpt-oss-120b`,
  `APP_URL=http://localhost:3000`, `CONFIRM_TTL_SECONDS=600`, `SIM_*=20/60/150/300`. Rotate the
  Gemini/Groq keys after the hackathon (they were pasted in chat).
- Dev server for paced evals:
  `LLM_MIN_INTERVAL_MS=4200 SIM_ACCEPT_SECONDS=8 SIM_PREPARE_SECONDS=16 SIM_OUT_SECONDS=24 SIM_DELIVER_SECONDS=32 npm run dev`;
  plain `npm run dev` for manual use.
- Free-tier limits observed: Gemini Flash-Lite 15 RPM + 500 RPD per model; Groq gpt-oss-120b
  8K TPM + 200K TPD. Mitigations in code: pacing env, LLM timeouts + no SDK retries + Groq
  fallback with one 5 s retry, eval driver 15/30/60/90 s backoff.

## Rulings made during execution (from the ledger)

- No separate git worktree — brand-new repo; work happens on branch `feat/genie-mvp`.
- Local Postgres on port 55432 (5432 occupied by another project).
- Vitest runs files sequentially (`fileParallelism: false`) — shared Postgres + one test briefly
  closes R001.
- Ambiguity rule promoted to a top-of-prompt "STEP 0 — ASK OR ACT" block.
- Preview output includes `eta_minutes`; prompt tells the agent to show it.
- Budget (`default_budget`) is advisory, not a hard cap.
- LLM timeouts + no SDK retries so hung/limited Gemini falls back to Groq quickly; optional
  `LLM_MIN_INTERVAL_MS` pacing for eval runs; one 5 s retry of the Groq fallback on 429.
- `search_restaurants`/`get_menu` ETA = fastest dish prep + travel.
- No-candidate intents: `no_candidates_honest` applies to any intent whose request has no valid
  candidate in the dataset, regardless of `expect` keys.
- Multi-turn "make it two" scenario grades the outcome (cart quantity 2 + a cart-mutating tool call
  in turn 2), not which of `update_cart_item` / `add_to_cart` the agent chose.
- Default `GEMINI_MODEL` = `gemini-3.5-flash-lite` (the 3.1-flash-lite daily quota was exhausted
  during evals; 3.5 was reliable and faster).
- Final code review done in the main session (per AGENTS.md: no review subagents unless asked).
