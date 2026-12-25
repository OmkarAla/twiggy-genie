import { randomInt } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  carts,
  groupMembers,
  groups,
  restaurants,
  users,
  type GroupRow,
  type UserRow,
} from '../db/schema';
import { HIGH_VALUE_THRESHOLD } from '../config';
import { CommerceError, ERR } from './errors';
import {
  addLineToActiveCart,
  ensureActiveCart,
  getActiveCart,
  getCartLines,
  getUserOrThrow,
  updateLineInActiveCart,
} from './cart';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

export type GroupItemView = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
  added_by: { id: string; name: string };
  mine: boolean;
};

export type GroupMemberView = { id: string; name: string; is_host: boolean; joined_at: string };

export type GroupInfo = {
  ok: true;
  code: string;
  status: 'open' | 'closed' | 'ordered';
  host: { id: string; name: string };
  is_host: boolean;
  restaurant: { id: string; name: string; is_open: boolean } | null;
  members: GroupMemberView[];
  items: GroupItemView[];
  item_count: number;
  total: number;
  exceeds_2000: boolean;
  share_path: string;
};

export type GroupPreview = {
  code: string;
  status: string;
  host_name: string;
  restaurant: { id: string; name: string } | null;
  members_count: number;
};

export function generateGroupCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return code;
}

function normaliseCode(code: string): string {
  return (code ?? '').trim().toUpperCase();
}

async function findGroupRow(db: Db, code: string): Promise<GroupRow> {
  const clean = normaliseCode(code);
  const [row] = await db.select().from(groups).where(eq(groups.code, clean)).limit(1);
  if (!row) throw new CommerceError(ERR.GROUP_NOT_FOUND, `No group order with code "${clean}".`, 404);
  return row;
}

async function isMember(db: Db, group: GroupRow, userId: string): Promise<boolean> {
  if (group.hostUserId === userId) return true;
  const [row] = await db
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.groupCode, group.code), eq(groupMembers.userId, userId)))
    .limit(1);
  return Boolean(row);
}

function assertOpen(group: GroupRow): void {
  if (group.status !== 'open') {
    throw new CommerceError(
      ERR.GROUP_CLOSED,
      group.status === 'ordered'
        ? 'This group order has already been placed.'
        : 'This group order is closed and no longer accepts items.',
      409,
      { status: group.status },
    );
  }
}

async function assertMember(db: Db, group: GroupRow, userId: string): Promise<void> {
  if (!(await isMember(db, group, userId))) {
    throw new CommerceError(ERR.NOT_A_MEMBER, 'Join this group order before making changes.', 403);
  }
}

async function toGroupInfo(db: Db, group: GroupRow, viewerId: string): Promise<GroupInfo> {
  const host = await getUserOrThrow(db, group.hostUserId);
  const memberRows = await db
    .select({ id: users.id, name: users.name, joinedAt: groupMembers.joinedAt })
    .from(groupMembers)
    .innerJoin(users, eq(groupMembers.userId, users.id))
    .where(eq(groupMembers.groupCode, group.code))
    .orderBy(asc(groupMembers.joinedAt));

  const members: GroupMemberView[] = memberRows.map((m) => ({
    id: m.id,
    name: m.name,
    is_host: m.id === group.hostUserId,
    joined_at: m.joinedAt.toISOString(),
  }));
  if (!members.some((m) => m.id === group.hostUserId)) {
    members.unshift({ id: host.id, name: host.name, is_host: true, joined_at: group.createdAt.toISOString() });
  }

  const [cart] = await db.select().from(carts).where(eq(carts.id, group.cartId)).limit(1);
  let restaurant: GroupInfo['restaurant'] = null;
  if (cart?.restaurantId) {
    const [r] = await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1);
    if (r) restaurant = { id: r.id, name: r.name, is_open: r.isOpen };
  }

  const lines = await getCartLines(db, group.cartId);
  const items: GroupItemView[] = lines.map(({ item, dish, contributor }) => ({
    dish_id: dish.id,
    name: dish.name,
    quantity: item.quantity,
    unit_price: item.unitPrice,
    line_total: item.quantity * item.unitPrice,
    veg_type: dish.vegType,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    added_by: { id: contributor.id, name: contributor.name },
    mine: contributor.id === viewerId,
  }));
  const total = items.reduce((sum, i) => sum + i.line_total, 0);

  return {
    ok: true,
    code: group.code,
    status: group.status as GroupInfo['status'],
    host: { id: host.id, name: host.name },
    is_host: group.hostUserId === viewerId,
    restaurant,
    members,
    items,
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
    total,
    exceeds_2000: total > HIGH_VALUE_THRESHOLD,
    share_path: `/group/${group.code}`,
  };
}

async function toGroupPreview(db: Db, group: GroupRow): Promise<GroupPreview> {
  const host = await getUserOrThrow(db, group.hostUserId);
  const [cart] = await db.select().from(carts).where(eq(carts.id, group.cartId)).limit(1);
  let restaurant: GroupPreview['restaurant'] = null;
  if (cart?.restaurantId) {
    const [r] = await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1);
    if (r) restaurant = { id: r.id, name: r.name };
  }
  const members = await db
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(eq(groupMembers.groupCode, group.code));
  const count = new Set([group.hostUserId, ...members.map((m) => m.userId)]).size;
  return {
    code: group.code,
    status: group.status,
    host_name: host.name,
    restaurant,
    members_count: count,
  };
}

export async function createGroup(db: Db, hostUserId: string): Promise<GroupInfo> {
  const host = await getUserOrThrow(db, hostUserId);
  const cart = await ensureActiveCart(db, hostUserId);

  const [existing] = await db
    .select()
    .from(groups)
    .where(and(eq(groups.cartId, cart.id), eq(groups.status, 'open')))
    .limit(1);
  if (existing) return toGroupInfo(db, existing, host.id);

  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateGroupCode();
    const [clash] = await db.select().from(groups).where(eq(groups.code, code)).limit(1);
    if (clash) continue;
    const [created] = await db
      .insert(groups)
      .values({ code, hostUserId, cartId: cart.id, status: 'open' })
      .onConflictDoNothing()
      .returning();
    if (!created) continue;
    await db
      .insert(groupMembers)
      .values({ groupCode: code, userId: hostUserId })
      .onConflictDoNothing();
    return toGroupInfo(db, created, host.id);
  }
  throw new CommerceError(ERR.INTERNAL_ERROR, 'Could not allocate a group code. Please try again.', 500);
}

export async function joinGroup(db: Db, code: string, userId: string): Promise<GroupInfo> {
  const row = await findGroupRow(db, code);
  const user = await getUserOrThrow(db, userId);
  assertOpen(row);
  await db.insert(groupMembers).values({ groupCode: row.code, userId: user.id }).onConflictDoNothing();
  return toGroupInfo(db, row, user.id);
}

export async function getGroupForViewer(
  db: Db,
  code: string,
  userId: string,
): Promise<{ joined: true; group: GroupInfo } | { joined: false; preview: GroupPreview }> {
  const row = await findGroupRow(db, code);
  await getUserOrThrow(db, userId);
  if (await isMember(db, row, userId)) {
    return { joined: true, group: await toGroupInfo(db, row, userId) };
  }
  return { joined: false, preview: await toGroupPreview(db, row) };
}

async function assertGroupCartActive(db: Db, group: GroupRow): Promise<void> {
  const active = await getActiveCart(db, group.hostUserId);
  if (!active || active.id !== group.cartId) {
    throw new CommerceError(
      ERR.GROUP_CLOSED,
      'This group order is no longer attached to an active cart.',
      409,
    );
  }
}

export async function addGroupItem(
  db: Db,
  code: string,
  userId: string,
  dishId: string,
  quantity = 1,
): Promise<GroupInfo> {
  const row = await findGroupRow(db, code);
  const actor = await getUserOrThrow(db, userId);
  assertOpen(row);
  await assertMember(db, row, actor.id);
  await assertGroupCartActive(db, row);
  await addLineToActiveCart(db, row.hostUserId, actor, dishId, quantity);
  return toGroupInfo(db, row, actor.id);
}

export async function updateGroupItem(
  db: Db,
  code: string,
  userId: string,
  dishId: string,
  quantity: number,
): Promise<GroupInfo> {
  const row = await findGroupRow(db, code);
  const actor = await getUserOrThrow(db, userId);
  assertOpen(row);
  await assertMember(db, row, actor.id);
  await assertGroupCartActive(db, row);
  await updateLineInActiveCart(db, row.hostUserId, actor, dishId, quantity);
  return toGroupInfo(db, row, actor.id);
}

export async function closeGroup(db: Db, code: string, userId: string): Promise<GroupInfo> {
  const row = await findGroupRow(db, code);
  const actor = await getUserOrThrow(db, userId);
  if (row.hostUserId !== actor.id) {
    throw new CommerceError(ERR.FORBIDDEN, 'Only the host can close this group order.', 403);
  }
  if (row.status === 'open') {
    const [updated] = await db
      .update(groups)
      .set({ status: 'closed', closedAt: new Date() })
      .where(eq(groups.code, row.code))
      .returning();
    return toGroupInfo(db, updated, actor.id);
  }
  return toGroupInfo(db, row, actor.id);
}

/** The caller's live group: one they host on their active cart, or one they joined. */
export async function getActiveGroup(db: Db, userId: string): Promise<GroupInfo | null> {
  const activeCart = await getActiveCart(db, userId);
  if (activeCart) {
    const [hosted] = await db
      .select()
      .from(groups)
      .where(and(eq(groups.cartId, activeCart.id), eq(groups.status, 'open')))
      .limit(1);
    if (hosted) return toGroupInfo(db, hosted, userId);
  }

  const [joined] = await db
    .select({ group: groups })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupCode, groups.code))
    .where(and(eq(groupMembers.userId, userId), eq(groups.status, 'open')))
    .orderBy(desc(groups.createdAt))
    .limit(1);
  if (joined) return toGroupInfo(db, joined.group, userId);
  return null;
}

export type { UserRow };
