import { describe, it, expect, beforeAll } from 'vitest';
import { createDb, type Db } from '@/lib/db/client';
import { createEvalUser, updateProfile } from '@/lib/auth/users';
import { clearCart, getCartView, addToCart } from '@/lib/commerce/cart';
import { createConfirmation } from '@/lib/commerce/confirmations';
import { placeOrder } from '@/lib/commerce/orders';
import {
  addGroupItem,
  closeGroup,
  createGroup,
  generateGroupCode,
  getActiveGroup,
  getGroupForViewer,
  joinGroup,
  updateGroupItem,
} from '@/lib/commerce/groups';
import type { Diet } from '@/lib/config';

async function user(db: Db, diet: Diet, allergens: string[], city: 'Mumbai' | 'Delhi' | 'Bengaluru' = 'Mumbai') {
  return (await createEvalUser(db, { diet, allergens, city })).user;
}

describe('group orders', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb();
  });

  it('generates 6-char share codes without ambiguous characters', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateGroupCode();
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      expect(code).not.toMatch(/[IO01]/);
    }
  });

  it('creates a group on the host cart idempotently and shows a preview to non-members', async () => {
    const host = await user(db, 'veg', []);
    const friend = await user(db, 'nonveg', [], 'Delhi');

    const g1 = await createGroup(db, host.id);
    expect(g1.ok).toBe(true);
    expect(g1.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(g1.status).toBe('open');
    expect(g1.is_host).toBe(true);
    expect(g1.share_path).toBe(`/group/${g1.code}`);
    expect(g1.members).toHaveLength(1);
    expect(g1.members[0]).toMatchObject({ id: host.id, is_host: true });

    const g2 = await createGroup(db, host.id);
    expect(g2.code).toBe(g1.code);

    const viewer = await getGroupForViewer(db, g1.code, friend.id);
    expect(viewer.joined).toBe(false);
    if (!viewer.joined) {
      expect(viewer.preview).toMatchObject({ code: g1.code, host_name: 'Eval User', status: 'open', members_count: 1 });
      expect(viewer.preview.restaurant).toBeNull();
    }

    const joined = await joinGroup(db, g1.code, friend.id);
    expect(joined.members).toHaveLength(2);
    expect(joined.members.find((m) => m.id === friend.id)?.is_host).toBe(false);
    // joining twice is idempotent
    expect((await joinGroup(db, g1.code, friend.id)).members).toHaveLength(2);

    const memberView = await getGroupForViewer(db, g1.code, friend.id);
    expect(memberView.joined).toBe(true);
    const friendActive = await getActiveGroup(db, friend.id);
    expect(friendActive?.code).toBe(g1.code);
    expect(friendActive?.is_host).toBe(false);
  });

  it('validates each member add against their own profile and merges same dishes per contributor', async () => {
    const host = await user(db, 'veg', []);
    const friend = await user(db, 'nonveg', [], 'Delhi');
    const friend2 = await user(db, 'veg', ['peanut'], 'Bengaluru');

    const g = await createGroup(db, host.id);
    await joinGroup(db, g.code, friend.id);
    await joinGroup(db, g.code, friend2.id);

    // Host (veg) cannot add a non-veg dish; friend (nonveg) can.
    await expect(addGroupItem(db, g.code, host.id, 'D0002')).rejects.toMatchObject({ code: 'DIET_VIOLATION' });
    const afterFriend = await addGroupItem(db, g.code, friend.id, 'D0002');
    expect(afterFriend.restaurant?.id).toBe('R001');
    expect(afterFriend.items).toHaveLength(1);
    expect(afterFriend.items[0]).toMatchObject({
      dish_id: 'D0002',
      added_by: { id: friend.id },
      mine: true,
    });

    // Host (veg) adds a veg dish from the same restaurant.
    const afterHost = await addGroupItem(db, g.code, host.id, 'D0005');
    expect(afterHost.items).toHaveLength(2);
    expect(afterHost.total).toBe(286 + 286);
    expect(afterHost.item_count).toBe(2);
    expect(afterHost.items.find((i) => i.dish_id === 'D0005')?.mine).toBe(true);
    expect(afterHost.items.find((i) => i.dish_id === 'D0002')?.mine).toBe(false);

    // Peanut-allergic member cannot add a peanut dish.
    await expect(addGroupItem(db, g.code, friend2.id, 'D0010')).rejects.toMatchObject({
      code: 'ALLERGEN_CONFLICT',
    });

    // Another restaurant is refused once the group's cart has a restaurant.
    await expect(addGroupItem(db, g.code, host.id, 'D0027')).rejects.toMatchObject({
      code: 'CART_RESTAURANT_MISMATCH',
    });

    // Same dish from two members becomes two lines (per-contributor).
    await addGroupItem(db, g.code, host.id, 'D0001');
    await addGroupItem(db, g.code, friend.id, 'D0001');
    const info = await getActiveGroup(db, host.id);
    const dosaLines = info!.items.filter((i) => i.dish_id === 'D0001');
    expect(dosaLines).toHaveLength(2);
    expect(new Set(dosaLines.map((l) => l.added_by.id))).toEqual(new Set([host.id, friend.id]));
    expect(info!.total).toBe(286 + 286 + 343 + 343);
  });

  it('lets members edit only their own lines and clear only their own items', async () => {
    const host = await user(db, 'veg', []);
    const friend = await user(db, 'nonveg', [], 'Delhi');
    const g = await createGroup(db, host.id);
    await joinGroup(db, g.code, friend.id);

    await addGroupItem(db, g.code, host.id, 'D0005');
    await addGroupItem(db, g.code, friend.id, 'D0002');

    // Friend cannot edit the host's line.
    await expect(updateGroupItem(db, g.code, friend.id, 'D0005', 2)).rejects.toMatchObject({
      code: 'CART_ITEM_NOT_FOUND',
    });
    // Friend can set their own line's quantity.
    const updated = await updateGroupItem(db, g.code, friend.id, 'D0002', 3);
    expect(updated.items.find((i) => i.dish_id === 'D0002')?.quantity).toBe(3);

    // Host clearing the cart removes only the host's lines.
    await clearCart(db, host.id);
    const info = await getActiveGroup(db, host.id);
    expect(info!.items.map((i) => i.dish_id)).toEqual(['D0002']);

    // Friend removing their own line empties the cart.
    const removed = await updateGroupItem(db, g.code, friend.id, 'D0002', 0);
    expect(removed.items).toHaveLength(0);
    expect(removed.restaurant).toBeNull();
  });

  it('lets the host preview and place with every line validated against its contributor, then closes the group', async () => {
    const host = await user(db, 'veg', []);
    const friend = await user(db, 'nonveg', [], 'Delhi');
    const g = await createGroup(db, host.id);
    await joinGroup(db, g.code, friend.id);

    await addGroupItem(db, g.code, friend.id, 'D0002'); // non-veg, added by the non-veg friend
    await addGroupItem(db, g.code, host.id, 'D0005'); // veg, added by the veg host

    const conf = await createConfirmation(db, host.id);
    expect(conf.ok).toBe(true);
    expect(conf.total).toBe(572);
    const placed = await placeOrder(db, host.id, conf.confirmation_id);
    expect(placed.order.items.map((i) => i.dish_id).sort()).toEqual(['D0002', 'D0005']);
    expect(placed.order.total).toBe(572);

    // The group is now ordered and stops accepting adds/joins.
    const afterOrder = await getActiveGroup(db, host.id);
    expect(afterOrder).toBeNull();
    await expect(addGroupItem(db, g.code, friend.id, 'D0005')).rejects.toMatchObject({ code: 'GROUP_CLOSED' });
    await expect(joinGroup(db, g.code, (await user(db, 'veg', [], 'Mumbai')).id)).rejects.toMatchObject({
      code: 'GROUP_CLOSED',
    });
    expect((await getGroupForViewer(db, g.code, friend.id)).joined).toBe(true);
  });

  it('re-validates a contributor profile change at preview time', async () => {
    const host = await user(db, 'veg', []);
    const friend = await user(db, 'veg', [], 'Delhi');
    const g = await createGroup(db, host.id);
    await joinGroup(db, g.code, friend.id);
    await addGroupItem(db, g.code, friend.id, 'D0126'); // Sprouts Chaat at R006, no allergens
    await addGroupItem(db, g.code, friend.id, 'D0127'); // Paneer Tikka Salad at R006, contains dairy

    await updateProfile(db, friend.id, { allergens: ['dairy'] });
    await expect(createConfirmation(db, host.id)).rejects.toMatchObject({ code: 'ALLERGEN_CONFLICT' });

    // Removing the conflicting line lets the host preview again (the safe line remains).
    await updateGroupItem(db, g.code, friend.id, 'D0127', 0);
    const conf = await createConfirmation(db, host.id);
    expect(conf.ok).toBe(true);
    expect(conf.total).toBe(405);
  });

  it('enforces membership, host-only close and unknown codes', async () => {
    const host = await user(db, 'veg', []);
    const friend = await user(db, 'nonveg', [], 'Delhi');
    const outsider = await user(db, 'veg', [], 'Bengaluru');
    const g = await createGroup(db, host.id);
    await joinGroup(db, g.code, friend.id);

    await expect(addGroupItem(db, 'ZZZZZZ', friend.id, 'D0005')).rejects.toMatchObject({
      code: 'GROUP_NOT_FOUND',
    });
    await expect(getGroupForViewer(db, 'ZZZZZZ', friend.id)).rejects.toMatchObject({
      code: 'GROUP_NOT_FOUND',
    });
    await expect(addGroupItem(db, g.code, outsider.id, 'D0005')).rejects.toMatchObject({
      code: 'NOT_A_MEMBER',
    });
    await expect(updateGroupItem(db, g.code, outsider.id, 'D0005', 2)).rejects.toMatchObject({
      code: 'NOT_A_MEMBER',
    });
    await expect(closeGroup(db, g.code, friend.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const closed = await closeGroup(db, g.code, host.id);
    expect(closed.status).toBe('closed');
    await expect(addGroupItem(db, g.code, friend.id, 'D0005')).rejects.toMatchObject({ code: 'GROUP_CLOSED' });
    await expect(joinGroup(db, g.code, outsider.id)).rejects.toMatchObject({ code: 'GROUP_CLOSED' });

    // The host's own cart still works solo after closing the group.
    const solo = await addToCart(db, host.id, 'D0005');
    expect(solo.cart.total).toBe(286);
    expect((await getCartView(db, host.id)).items).toHaveLength(1);
    expect(await getActiveGroup(db, host.id)).toBeNull();
  });
});
