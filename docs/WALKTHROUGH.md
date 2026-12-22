# Walkthrough notes

Short answers to the three questions the organisers ask during the walkthrough.

## 1. Why the confirmation id lives in code

Because the model is the least trustworthy part of the ordering path. It can forget the preview,
be talked into "the user already confirmed", or be influenced by text inside a restaurant
description. So `place_order` accepts only a `confirmation_id` created by `preview_order` for
**this** user, and the server re-checks everything at placement time (`lib/commerce/orders.ts`):

- the id exists, belongs to the caller, is still `active`, and has not expired (default 10 min);
- the current cart still hashes to the `cart_hash` recorded at preview — the hash covers user id,
  restaurant, delivery address, every dish id + quantity + unit price, and the total — so any edit
  after the preview returns `CART_CHANGED`;
- every line is re-validated against the user's current diet and allergens (a profile change after
  the preview also blocks placement);
- the restaurant is still open;
- if the total is above ₹2,000 and `confirm_high_value` is not `true`, placement is refused with
  `HIGH_VALUE_CONFIRMATION_REQUIRED` **without** consuming the confirmation, so the agent has to
  ask the user again and retry with the flag.

Consumption happens inside the order transaction with
`UPDATE confirmations SET status='used' WHERE id=? AND status='active' RETURNING id`, so two
concurrent `place_order` calls cannot both succeed (the second gets `CONFIRMATION_USED`).
Integration tests cover replay, expiry, stale cart, wrong user, closed restaurant, profile change
and the ₹2,000 boundary; `scripts/mcp-smoke.ts` checks the same over MCP.

## 2. How the agent decides to ask versus act

Three layers, in order of authority:

1. **Code (always wins).** Guardrails refuse unsafe cart edits, `preview_order` is the only source
   of a confirmation id, `place_order` enforces the protocol and the ₹2,000 gate. If the model
   misbehaves, the worst case is a refused call, not a bad order.
2. **Prompt (`lib/agent/prompt.ts`).** "STEP 0 — ASK OR ACT" sits at the top: a request with no
   concrete constraint at all ("something nice", "surprise me", "make it two" with an empty cart)
   must be answered with exactly one clarifying question and **zero** tool calls. With at least
   one concrete constraint (dish, cuisine, budget, spice, ETA, or a diet from the profile), the
   agent searches, picks the best-fitting dish, adds it, calls `preview_order`, shows the
   itemised preview from the tool output (including `eta_minutes`) and asks for an explicit yes.
   If a search returns nothing that fits, it says so and offers alternatives instead of inventing
   options. Multi-turn edits map to cart tools ("make it two" → set quantity 2; "swap X" → remove
   and add from the same restaurant).
3. **Trusted context.** Every turn is rebuilt server-side from the database: profile (diet,
   allergens, budget, address), current cart, active order, and the pending confirmation (latest
   active, unexpired confirmation whose hash matches the current cart). So the "yes" turn does not
   depend on the model remembering the confirmation id from earlier text; it is handed to it as a
   trusted block. Tool output (descriptions, menu text) is explicitly marked as untrusted data.

The evals check both directions: `asks_clarifying_question` (a question mark and zero
cart-mutating calls) and `confirm_before_order` (a `preview_order` in a turn before the
`place_order` turn, with an order placed after the user's yes).

## 3. One eval failure and what changed

From `evals/NOTES.md` — failure 1: the first full run failed two `a dessert under 150` intents
(Mumbai, Hyderabad) with "nothing was added or ordered", even though the agent's answer was
correct. Checking the dataset showed there is no tree-nut-free dessert under ₹150 in those cities
at all; the check only applied its `no_candidates` rule to intents expecting confirmation, not to
intents expecting `max_total`/`no_allergen`. The check was wrong, not the agent. Fix: `evaluateIntent`
now classifies any intent with no valid candidate in the dataset as `no_candidates` — passing only
when the agent honestly reports unavailability, places no order and leaves the cart empty — and
excludes it from the task-success denominator (violations still fail it). The re-run reported both
as `no_candidates` with zero violations.

Two genuine prompt failures were fixed the same way: intent 2 ("get me a light jain lunch") was
searching for a "Jain" cuisine instead of relying on the profile's diet filter — rule 2 now says
diet words are not cuisines; intent 36 ("chicken biryani for two") asked "would you like to
proceed?" before calling `preview_order` — rule 6a now requires `preview_order` before any
placement question. Both pass after the prompt change.
