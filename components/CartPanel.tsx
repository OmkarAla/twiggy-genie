'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ApiError, apiDelete } from '@/lib/client/api';
import type { CartView, GroupInfo } from '@/lib/client/types';

function namesByDish(group: GroupInfo | null | undefined): Map<string, string[]> {
  const map = new Map<string, string[]>();
  if (!group) return map;
  for (const item of group.items) {
    const list = map.get(item.dish_id) ?? [];
    const name = item.mine ? 'you' : item.added_by.name;
    if (!list.includes(name)) list.push(name);
    map.set(item.dish_id, list);
  }
  return map;
}

export function CartPanel({
  cart,
  group,
  onChanged,
  onStartGroup,
  onCloseGroup,
}: {
  cart: CartView;
  group?: GroupInfo | null;
  onChanged: () => void | Promise<void>;
  onStartGroup?: () => void | Promise<void>;
  onCloseGroup?: (code: string) => void | Promise<void>;
}) {
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);
  const [closing, setClosing] = useState(false);

  const hostGroup = group && group.is_host && group.status === 'open' ? group : null;
  const memberGroup = group && !group.is_host && group.status === 'open' ? group : null;
  const contributors = useMemo(() => namesByDish(hostGroup), [hostGroup]);

  async function clear() {
    setClearing(true);
    setError(null);
    try {
      await apiDelete('/api/cart');
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not clear the cart.');
    } finally {
      setClearing(false);
    }
  }

  async function copyLink(code: string) {
    const url = `${window.location.origin}/group/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      /* clipboard unavailable */
    }
  }

  async function start() {
    if (!onStartGroup) return;
    setStarting(true);
    setError(null);
    try {
      await onStartGroup();
    } finally {
      setStarting(false);
    }
  }

  async function close(code: string) {
    if (!onCloseGroup) return;
    setClosing(true);
    setError(null);
    try {
      await onCloseGroup(code);
    } finally {
      setClosing(false);
    }
  }

  return (
    <section aria-label="Your cart" className="rounded-3xl bg-white p-5 shadow-[0_14px_40px_-30px_rgba(34,18,49,0.6)] ring-1 ring-ink/8">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
          {hostGroup ? 'Group cart' : 'Your cart'}
        </h2>
        {hostGroup ? (
          <span className="rounded-full bg-marigold-soft px-2.5 py-1 text-xs font-semibold text-plum-900">
            {hostGroup.members.length} {hostGroup.members.length === 1 ? 'person' : 'people'}
          </span>
        ) : (
          !cart.empty && (
            <span className="rounded-full bg-mist px-2.5 py-1 text-xs font-medium text-muted">
              {cart.item_count} {cart.item_count === 1 ? 'item' : 'items'}
            </span>
          )
        )}
      </div>

      {hostGroup && (
        <div className="mt-3 rounded-2xl bg-plum-900 p-3.5 text-paper">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-marigold">Group order · share to invite</p>
              <p className="mt-0.5 font-display text-lg font-semibold tracking-widest text-paper">
                {hostGroup.code}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyLink(hostGroup.code)}
              className="shrink-0 rounded-xl bg-marigold px-3.5 py-2 text-xs font-semibold text-plum-950 transition hover:bg-marigold-deep"
            >
              {copied ? 'Copied!' : 'Copy link'}
            </button>
          </div>
          <div className="mt-2.5 flex items-center gap-4 text-xs">
            <Link
              href={hostGroup.share_path}
              className="font-medium text-paper/85 underline decoration-paper/30 underline-offset-4 transition hover:text-marigold"
            >
              Open group page
            </Link>
            <button
              type="button"
              disabled={closing}
              onClick={() => void close(hostGroup.code)}
              className="text-paper/55 transition hover:text-rose disabled:opacity-50"
            >
              {closing ? 'Closing…' : 'Close group'}
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-paper/50">
            Friends sign in from the link and add dishes checked against their own diet and
            allergens. You place the order in Genie once everyone has added.
          </p>
        </div>
      )}

      {memberGroup && (
        <div className="mt-3 rounded-2xl bg-marigold-soft p-3.5">
          <p className="text-sm leading-relaxed text-plum-900">
            You&apos;re in <span className="font-semibold">{memberGroup.host.name}</span>&apos;s group order
            {memberGroup.restaurant ? ` at ${memberGroup.restaurant.name}` : ''}. Add your dishes on
            the group page — they&apos;re checked against your own profile.
          </p>
          <Link
            href={memberGroup.share_path}
            className="mt-2.5 inline-block rounded-xl bg-plum-900 px-3.5 py-2 text-xs font-semibold text-marigold transition hover:bg-plum-800"
          >
            Open group order ({memberGroup.members.length} people)
          </Link>
        </div>
      )}

      {cart.empty ? (
        <div className="mt-4 rounded-2xl border border-dashed border-ink/15 px-4 py-6 text-center">
          <p className="text-sm font-medium text-ink/75">Nothing here yet</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Ask Genie to find something. Dishes appear here as they&apos;re added, and nothing is
            ordered until you say yes.
          </p>
          {!hostGroup && onStartGroup && (
            <button
              type="button"
              onClick={() => void start()}
              disabled={starting}
              className="mt-3.5 rounded-xl border border-plum-900/15 px-3.5 py-2 text-xs font-semibold text-plum-900 transition hover:border-plum-900/40 hover:bg-mist disabled:opacity-60"
            >
              {starting ? 'Starting…' : 'Start a group order'}
            </button>
          )}
        </div>
      ) : (
        <>
          {cart.restaurant && (
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="truncate text-sm font-medium text-plum-800">{cart.restaurant.name}</p>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  cart.restaurant.is_open
                    ? 'bg-pistachio/50 text-plum-900'
                    : 'bg-chilli/10 text-chilli'
                }`}
              >
                {cart.restaurant.is_open ? 'Open' : 'Closed'}
              </span>
            </div>
          )}

          <ul className="mt-3 space-y-2.5">
            {cart.items.map((item, idx) => {
              const names = hostGroup ? contributors.get(item.dish_id) : undefined;
              return (
                <li key={`${item.dish_id}-${idx}`} className="flex items-start gap-2.5">
                  <span
                    aria-hidden
                    className={`mt-1.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[4px] border ${
                      item.veg_type === 'veg' ? 'border-plum-700' : 'border-chilli'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        item.veg_type === 'veg' ? 'bg-plum-700' : 'bg-chilli'
                      }`}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-snug text-ink">{item.name}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {item.quantity} × ₹{item.unit_price}
                      {names && names.length > 0 && (
                        <span className="text-plum-700"> · by {names.join(', ')}</span>
                      )}
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-ink">₹{item.line_total}</p>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 border-t border-dashed border-ink/15 pt-3">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-medium text-muted">Total</span>
              <span className="font-display text-2xl font-semibold tabular-nums text-ink">
                ₹{cart.total}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted">Free delivery · taxes included</p>
          </div>

          {cart.exceeds_2000 && (
            <p className="mt-3 rounded-2xl bg-marigold-soft px-3.5 py-2.5 text-sm leading-relaxed text-plum-900">
              Above ₹2,000 — Genie will ask you to confirm the total again before ordering.
            </p>
          )}

          {error && (
            <p role="alert" className="mt-3 text-sm text-chilli">
              {error}
            </p>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void clear()}
              disabled={clearing}
              className="text-sm font-medium text-muted underline decoration-ink/20 underline-offset-4 transition hover:text-chilli disabled:opacity-50"
            >
              {clearing ? 'Clearing…' : hostGroup ? 'Clear my items' : 'Clear cart'}
            </button>
            {!hostGroup && onStartGroup && (
              <button
                type="button"
                onClick={() => void start()}
                disabled={starting}
                className="text-sm font-medium text-plum-800 underline decoration-marigold decoration-2 underline-offset-4 transition hover:text-plum-900 disabled:opacity-50"
              >
                {starting ? 'Starting…' : 'Order with friends'}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
