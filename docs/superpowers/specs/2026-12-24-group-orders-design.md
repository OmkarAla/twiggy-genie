# Group orders (bonus) — design note

Date: 2026-12-25. Status: approved direction (user: join via shared link, **sign-in required** so
every participant's diet/allergen profile is saved and enforced).

## Behaviour

- A signed-in user (host) starts a **group order** on their active cart → gets a share link
  `/group/<code>` (6-char code). They can share it from the cart panel or the group page.
- Friends open the link → redirected to `/login?next=/group/<code>` (or signup, then back).
  After sign-in they see the host's group preview and tap **Join**.
- Members browse the group's restaurant menu and add dishes to the shared cart. Every add is
  validated in code against **the member who added it** (their diet + allergens), the restaurant
  being open, and the one-restaurant rule. Same dish from two members = two lines.
- Members edit/remove only their own lines. The host edits their own lines too and can close
  the group. `clear_cart` clears only the caller's own lines.
- Only the host places the order (Genie chat / cart as before). `preview_order` and `place_order`
  re-validate every line against its **contributor's current profile** (not the host's) and the
  confirmation hash covers all lines. Placing the order closes the group (`ordered`); a host can
  also close it manually (`closed`). Closed/ordered groups reject new adds.
- Host's Genie chat cart panel shows the group banner (code, member count, copy link, close) and
  "by <name>" annotations per item. Members' own chat pages show a banner linking to the group.

## Data model changes

- `cart_items.added_by_user_id` (NOT NULL, FK users) + unique `(cart_id, dish_id,
  added_by_user_id)` replacing `(cart_id, dish_id)`. Migration backfills existing rows from
  `carts.user_id`.
- `groups`: `code` PK, `host_user_id` FK, `cart_id` FK (the host's cart), `status`
  (`open|closed|ordered`), `created_at`, `closed_at`.
- `group_members`: (`group_code`, `user_id`) PK, `joined_at`.

## API (web app, cookie or bearer auth)

- `POST /api/groups` → create (idempotent while an open group exists on the caller's active cart)
- `GET /api/groups/active` → the caller's group (host view or member view) or null
- `GET /api/groups/[code]` → member: full group; non-member: preview (host name, restaurant,
  member count, status) so the join card can render
- `POST /api/groups/join` `{code}` → idempotent join (409 `GROUP_CLOSED` if not open)
- `POST /api/groups/[code]/items` `{dish_id, quantity?}` → add (caller's guardrails)
- `PATCH /api/groups/[code]/items/[dishId]` `{quantity}` / `DELETE` → caller's own line
- `POST /api/groups/[code]/close` → host only (`FORBIDDEN` otherwise)

New error codes: `GROUP_NOT_FOUND`, `GROUP_CLOSED`, `NOT_A_MEMBER`, `FORBIDDEN`.

MCP tools keep their contract; `place_order` gains the per-contributor re-validation (behaviour
only, same schema). Solo carts behave exactly as before (contributor = owner).

## Out of scope

Splitting payment, removing other people's items, group ordering through MCP.
