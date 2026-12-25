'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GroupInfo, GroupItemView } from '@/lib/commerce/groups';
import type { MenuResult } from '@/lib/commerce/menu';
import type { DishView } from '@/lib/commerce/search';
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from '@/lib/client/api';
import { BrandMark, SparkMark } from './BrandMark';

export type RestaurantOption = {
  id: string;
  name: string;
  cuisine: string;
  city: string;
  rating: number;
  eta_minutes: number;
  is_open: boolean;
};

type Viewer = { id: string; name: string; diet: string; allergens: string[] };

const DIET_LABEL: Record<string, string> = {
  veg: 'Veg',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'Non-veg',
};

const STATUS_META: Record<string, { label: string; tone: string }> = {
  open: { label: 'Open', tone: 'bg-pistachio/60 text-plum-950' },
  closed: { label: 'Closed', tone: 'bg-paper/10 text-paper/70' },
  ordered: { label: 'Order placed', tone: 'bg-marigold text-plum-950' },
};

function VegDot({ vegType }: { vegType: string }) {
  const veg = vegType === 'veg';
  return (
    <span
      aria-label={veg ? 'Vegetarian' : vegType === 'egg' ? 'Egg' : 'Non-vegetarian'}
      className={`mt-1 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[4px] border ${
        veg ? 'border-plum-700' : 'border-chilli'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${veg ? 'bg-plum-700' : 'bg-chilli'}`} />
    </span>
  );
}

function SpiceDots({ level }: { level: number }) {
  if (level <= 0) return null;
  return (
    <span className="inline-flex items-center gap-0.5 align-middle" title={`Spice level ${level}/5`}>
      {Array.from({ length: Math.min(level, 5) }).map((_, i) => (
        <span key={i} className="h-1.5 w-1.5 rounded-full bg-chilli" aria-hidden />
      ))}
      <span className="sr-only">Spice level {level} of 5</span>
    </span>
  );
}

function DishRow({
  dish,
  busy,
  onAdd,
}: {
  dish: DishView;
  busy: boolean;
  onAdd: (dishId: string) => void;
}) {
  return (
    <li className="flex items-start gap-3 py-3">
      <VegDot vegType={dish.veg_type} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium leading-snug text-ink">{dish.name}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          <span className="font-semibold text-ink/70">₹{dish.price}</span>
          <span>{dish.prep_minutes} min prep</span>
          <SpiceDots level={dish.spice_level} />
          {dish.allergens.length > 0 && <span>contains {dish.allergens.join(', ')}</span>}
        </p>
        {!dish.can_add && (
          <p className="mt-1 text-xs leading-snug text-chilli">{dish.blocked_reason ?? 'Not suitable for your profile'}</p>
        )}
      </div>
      <button
        type="button"
        disabled={!dish.can_add || busy}
        onClick={() => onAdd(dish.id)}
        className="shrink-0 rounded-full bg-plum-900 px-4 py-1.5 text-xs font-semibold text-marigold transition hover:bg-plum-800 disabled:cursor-not-allowed disabled:bg-mist disabled:text-muted"
      >
        {busy ? 'Adding…' : dish.can_add ? 'Add' : 'Blocked'}
      </button>
    </li>
  );
}

export function GroupOrderView({
  initialGroup,
  initialMenu,
  restaurantOptions,
  viewer,
}: {
  initialGroup: GroupInfo;
  initialMenu: MenuResult | null;
  restaurantOptions: RestaurantOption[];
  viewer: Viewer;
}) {
  const [group, setGroup] = useState<GroupInfo>(initialGroup);
  const [menu, setMenu] = useState<MenuResult | null>(initialMenu);
  const [busyDish, setBusyDish] = useState<string | null>(null);
  const [busyLine, setBusyLine] = useState<string | null>(null);
  const [loadingMenu, setLoadingMenu] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const groupRef = useRef(group);
  groupRef.current = group;

  const code = group.code;
  const isOpen = group.status === 'open';

  const refresh = useCallback(async () => {
    try {
      const res = await apiGet<{ ok: true; joined: boolean; group?: GroupInfo }>(`/api/groups/${code}`);
      if (res.joined && res.group) setGroup(res.group);
    } catch {
      /* keep current state */
    }
  }, [code]);

  // Light polling keeps the shared cart live while the group is open.
  useEffect(() => {
    if (!isOpen) return;
    const id = setInterval(() => void refresh(), 6000);
    return () => clearInterval(id);
  }, [isOpen, refresh]);

  async function run<T>(fn: () => Promise<T>, onDone: (res: T) => void) {
    setError(null);
    try {
      onDone(await fn());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    }
  }

  async function chooseRestaurant(id: string) {
    setLoadingMenu(id);
    setError(null);
    try {
      const res = await apiGet<{ ok: true } & MenuResult>(`/api/restaurants/${id}/menu`);
      setMenu(res);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load that menu.');
    } finally {
      setLoadingMenu(null);
    }
  }

  async function addDish(dishId: string) {
    setBusyDish(dishId);
    await run(
      () => apiPost<GroupInfo>(`/api/groups/${code}/items`, { dish_id: dishId }),
      (res) => setGroup(res),
    );
    setBusyDish(null);
  }

  async function changeQuantity(item: GroupItemView, next: number) {
    setBusyLine(item.dish_id);
    const action = next <= 0
      ? () => apiDelete<GroupInfo>(`/api/groups/${code}/items/${item.dish_id}`)
      : () => apiPatch<GroupInfo>(`/api/groups/${code}/items/${item.dish_id}`, { quantity: next });
    await run(action, (res) => setGroup(res));
    setBusyLine(null);
  }

  async function close() {
    setClosing(true);
    await run(() => apiPost<GroupInfo>(`/api/groups/${code}/close`), (res) => setGroup(res));
    setClosing(false);
  }

  async function copyShareLink() {
    const url = `${window.location.origin}${group.share_path}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Share link copied');
    } catch {
      setNotice(url);
    }
    setTimeout(() => setNotice(null), 2500);
  }

  const status = STATUS_META[group.status] ?? STATUS_META.open;

  return (
    <div className="min-h-dvh bg-paper">
      <header className="flex items-center justify-between gap-3 bg-plum-900 px-4 py-3.5 text-paper sm:px-8">
        <BrandMark />
        <div className="flex items-center gap-2">
          <span className="hidden rounded-full bg-paper/10 px-3 py-1.5 text-xs text-paper/80 sm:inline">
            {viewer.name} · {DIET_LABEL[viewer.diet] ?? viewer.diet}
            {viewer.allergens.length > 0 && ` · no ${viewer.allergens.map((a) => a.replace('_', ' ')).join(', ')}`}
          </span>
          <Link
            href="/"
            className="rounded-full bg-paper/10 px-3.5 py-1.5 text-sm font-medium text-paper transition hover:bg-paper/20"
          >
            Genie chat
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        {/* Shared cart + group summary */}
        <aside className="lg:order-2 lg:sticky lg:top-5">
          <section className="rounded-3xl bg-plum-900 p-5 text-paper shadow-[0_18px_50px_-30px_rgba(34,18,49,0.9)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-medium text-marigold">
                  <SparkMark className="h-3.5 w-3.5" />
                  Group order
                </p>
                <h1 className="mt-1 font-display text-2xl font-semibold leading-tight tracking-tight">
                  {group.host.name}&apos;s table
                </h1>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${status.tone}`}>
                {status.label}
              </span>
            </div>

            {group.restaurant && (
              <p className="mt-1.5 text-sm text-paper/70">
                {group.restaurant.name}
                {!group.restaurant.is_open && <span className="text-rose"> · closed right now</span>}
              </p>
            )}

            <div className="mt-4 flex flex-wrap gap-1.5">
              {group.members.map((m) => (
                <span
                  key={m.id}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                    m.is_host ? 'bg-marigold/20 text-marigold' : 'bg-paper/10 text-paper/80'
                  }`}
                >
                  {m.name}
                  {m.is_host ? ' · host' : ''}
                  {m.id === viewer.id ? ' (you)' : ''}
                </span>
              ))}
            </div>

            <div className="mt-4 rounded-2xl bg-paper/5 p-3.5 ring-1 ring-paper/10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-paper/50">Share link</p>
                  <p className="font-display text-lg font-semibold tracking-widest text-marigold">{group.code}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyShareLink()}
                  className="rounded-xl bg-marigold px-3.5 py-2 text-xs font-semibold text-plum-950 transition hover:bg-marigold-deep"
                >
                  Copy link
                </button>
              </div>
              {notice && <p className="mt-2 break-all text-xs text-paper/70">{notice}</p>}
            </div>

            {group.status === 'open' && group.is_host && (
              <div className="mt-4 rounded-2xl bg-paper/5 p-3.5 ring-1 ring-paper/10">
                <p className="text-sm leading-relaxed text-paper/80">
                  You&apos;re the host. When everyone has added what they want, order in Genie — it
                  previews the whole table and places the order only after you say yes.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    href="/"
                    className="rounded-xl bg-marigold px-3.5 py-2 text-xs font-semibold text-plum-950 transition hover:bg-marigold-deep"
                  >
                    Order in Genie
                  </Link>
                  <button
                    type="button"
                    onClick={() => void close()}
                    disabled={closing}
                    className="rounded-xl border border-paper/20 px-3.5 py-2 text-xs font-semibold text-paper/80 transition hover:border-rose hover:text-rose disabled:opacity-50"
                  >
                    {closing ? 'Closing…' : 'Close group'}
                  </button>
                </div>
              </div>
            )}
            {group.status === 'open' && !group.is_host && (
              <p className="mt-4 rounded-2xl bg-paper/5 p-3.5 text-sm leading-relaxed text-paper/80 ring-1 ring-paper/10">
                You&apos;re adding as <span className="font-semibold text-paper">{viewer.name}</span> — the
                dishes you add are checked against your own diet and allergens. The host places the order.
              </p>
            )}
            {group.status === 'closed' && (
              <p className="mt-4 rounded-2xl bg-paper/5 p-3.5 text-sm leading-relaxed text-paper/80 ring-1 ring-paper/10">
                The host closed this group order. No new items can be added.
              </p>
            )}
            {group.status === 'ordered' && (
              <p className="mt-4 rounded-2xl bg-marigold/15 p-3.5 text-sm leading-relaxed text-marigold ring-1 ring-marigold/20">
                The order has been placed by {group.host.name}. Track it in Twiggy Genie.
              </p>
            )}

            <div className="mt-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-semibold text-paper/80">In the cart</h2>
                {group.item_count > 0 && (
                  <span className="text-xs text-paper/50">
                    {group.item_count} {group.item_count === 1 ? 'item' : 'items'}
                  </span>
                )}
              </div>

              {group.items.length === 0 ? (
                <p className="mt-2 rounded-2xl border border-dashed border-paper/15 px-3.5 py-4 text-sm leading-relaxed text-paper/60">
                  {isOpen
                    ? 'Nothing here yet. Pick a restaurant and add a dish — it shows up for everyone in the group.'
                    : 'No items in this cart.'}
                </p>
              ) : (
                <ul className="mt-2 space-y-2.5">
                  {group.items.map((item) => {
                    const busy = busyLine === item.dish_id;
                    return (
                      <li key={`${item.dish_id}-${item.added_by.id}`} className="flex items-start gap-2.5">
                        <VegDot vegType={item.veg_type} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium leading-snug text-paper">{item.name}</p>
                          <p className="mt-0.5 text-xs text-paper/55">
                            by {item.mine ? 'you' : item.added_by.name} · ₹{item.unit_price} each
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {item.mine && isOpen ? (
                            <>
                              <button
                                type="button"
                                disabled={busy || busyLine !== null}
                                onClick={() => void changeQuantity(item, item.quantity - 1)}
                                aria-label={`Remove one ${item.name}`}
                                className="grid h-7 w-7 place-items-center rounded-full bg-paper/10 text-paper transition hover:bg-paper/20 disabled:opacity-40"
                              >
                                −
                              </button>
                              <span className="w-4 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
                              <button
                                type="button"
                                disabled={busy || busyLine !== null || item.quantity >= 20}
                                onClick={() => void changeQuantity(item, item.quantity + 1)}
                                aria-label={`Add one more ${item.name}`}
                                className="grid h-7 w-7 place-items-center rounded-full bg-paper/10 text-paper transition hover:bg-paper/20 disabled:opacity-40"
                              >
                                +
                              </button>
                            </>
                          ) : (
                            <span className="text-sm text-paper/70">× {item.quantity}</span>
                          )}
                          <span className="w-14 text-right text-sm font-semibold tabular-nums text-paper">
                            ₹{item.line_total}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {group.items.length > 0 && (
                <div className="mt-4 border-t border-dashed border-paper/15 pt-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm text-paper/70">Total</span>
                    <span className="font-display text-2xl font-semibold tabular-nums">₹{group.total}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-paper/45">Free delivery · taxes included</p>
                  {group.exceeds_2000 && (
                    <p className="mt-2 rounded-xl bg-marigold/15 px-3 py-2 text-xs leading-relaxed text-marigold">
                      Above ₹2,000 — the host will be asked to confirm the total again before ordering.
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>

          {error && (
            <p role="alert" className="mt-3 rounded-2xl border border-chilli/30 bg-chilli/10 px-4 py-3 text-sm text-chilli">
              {error}
            </p>
          )}
        </aside>

        {/* Restaurant picker / menu */}
        <section className="lg:order-1">
          {!isOpen ? (
            <div className="rounded-3xl bg-white p-6 ring-1 ring-ink/8">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
                {group.status === 'ordered' ? 'Order placed' : 'Group closed'}
              </h2>
              <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-muted">
                {group.status === 'ordered'
                  ? 'The host placed the order from this shared cart. Tracking is available in Twiggy Genie.'
                  : 'The host ended this group order. Start your own group from Genie chat any time.'}
              </p>
              <Link
                href="/"
                className="mt-5 inline-block rounded-xl bg-plum-900 px-4 py-2.5 text-sm font-semibold text-marigold transition hover:bg-plum-800"
              >
                Open Genie chat
              </Link>
            </div>
          ) : !menu ? (
            <div className="rounded-3xl bg-white p-5 ring-1 ring-ink/8 sm:p-6">
              <p className="text-xs font-medium text-chilli">Step one</p>
              <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-ink">
                Pick a restaurant to start the cart
              </h2>
              <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted">
                The first dish sets the restaurant for the whole table. Right now we&apos;re showing
                open places in {group.host.name}&apos;s city.
              </p>
              {restaurantOptions.length === 0 ? (
                <p className="mt-5 rounded-2xl bg-mist px-4 py-3 text-sm text-muted">
                  No open restaurants to suggest — ask the host to pick one from their Genie chat.
                </p>
              ) : (
                <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
                  {restaurantOptions.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => void chooseRestaurant(r.id)}
                        disabled={loadingMenu !== null}
                        className="w-full rounded-2xl border border-ink/10 bg-paper px-4 py-3.5 text-left transition hover:border-plum-700/50 hover:bg-white disabled:opacity-60"
                      >
                        <span className="block font-display text-lg font-semibold leading-tight tracking-tight text-ink">
                          {r.name}
                        </span>
                        <span className="mt-1 block text-xs text-muted">
                          {r.cuisine} · {r.city}
                        </span>
                        <span className="mt-1.5 block text-xs font-medium text-plum-800">
                          ★ {r.rating.toFixed(1)} · {r.eta_minutes} min ETA
                          {loadingMenu === r.id ? ' · loading menu…' : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="rounded-3xl bg-white p-5 ring-1 ring-ink/8 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-chilli">Menu</p>
                  <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-ink">
                    {menu.restaurant.name}
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    {menu.restaurant.cuisine} · ★ {menu.restaurant.rating.toFixed(1)} ·{' '}
                    {menu.restaurant.eta_minutes} min ETA
                    {!menu.restaurant.is_open && ' · closed right now'}
                  </p>
                </div>
                {group.items.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(null);
                      setError(null);
                    }}
                    className="rounded-full border border-ink/12 px-3.5 py-1.5 text-xs font-medium text-ink/70 transition hover:border-plum-700/40"
                  >
                    Change restaurant
                  </button>
                )}
              </div>

              <p className="mt-3 rounded-2xl bg-mist px-4 py-2.5 text-xs leading-relaxed text-muted">
                Dish availability below is checked against <span className="font-semibold text-ink/80">your</span>{' '}
                profile ({DIET_LABEL[viewer.diet] ?? viewer.diet}
                {viewer.allergens.length > 0 ? `, no ${viewer.allergens.map((a) => a.replace('_', ' ')).join(', ')}` : ''}).
                The server re-checks every add and every dish at order time.
              </p>

              <ul className="mt-2 divide-y divide-ink/8">
                {menu.dishes.map((dish) => (
                  <DishRow key={dish.id} dish={dish} busy={busyDish === dish.id} onAdd={(id) => void addDish(id)} />
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
