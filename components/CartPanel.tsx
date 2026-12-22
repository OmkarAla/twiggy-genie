'use client';

import { useState } from 'react';
import { ApiError, apiDelete } from '@/lib/client/api';
import type { CartView } from '@/lib/client/types';

export function CartPanel({
  cart,
  onChanged,
}: {
  cart: CartView;
  onChanged: () => void | Promise<void>;
}) {
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <section aria-label="Your cart" className="rounded-3xl bg-white p-5 shadow-[0_14px_40px_-30px_rgba(34,18,49,0.6)] ring-1 ring-ink/8">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Your cart</h2>
        {!cart.empty && (
          <span className="rounded-full bg-mist px-2.5 py-1 text-xs font-medium text-muted">
            {cart.item_count} {cart.item_count === 1 ? 'item' : 'items'}
          </span>
        )}
      </div>

      {cart.empty ? (
        <div className="mt-4 rounded-2xl border border-dashed border-ink/15 px-4 py-6 text-center">
          <p className="text-sm font-medium text-ink/75">Nothing here yet</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Ask Genie to find something. Dishes appear here as they&apos;re added, and nothing is
            ordered until you say yes.
          </p>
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
            {cart.items.map((item) => (
              <li key={item.dish_id} className="flex items-start gap-2.5">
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
                  </p>
                </div>
                <p className="text-sm font-semibold tabular-nums text-ink">₹{item.line_total}</p>
              </li>
            ))}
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

          <button
            type="button"
            onClick={() => void clear()}
            disabled={clearing}
            className="mt-4 text-sm font-medium text-muted underline decoration-ink/20 underline-offset-4 transition hover:text-chilli disabled:opacity-50"
          >
            {clearing ? 'Clearing…' : 'Clear cart'}
          </button>
        </>
      )}
    </section>
  );
}
