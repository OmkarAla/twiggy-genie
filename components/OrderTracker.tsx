'use client';

import { useState } from 'react';
import type { OrderView } from '@/lib/client/types';
import { StatusStepper } from './StatusStepper';
import { useOrderStream } from '@/hooks/useOrderStream';

const STATUS_TITLE: Record<OrderView['status'], string> = {
  PLACED: 'Order placed',
  ACCEPTED: 'Restaurant accepted',
  PREPARING: 'Being prepared',
  OUT_FOR_DELIVERY: 'On its way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

function shortId(id: string): string {
  return id.replace(/^ord_/, '').slice(0, 8);
}

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      // Fixed zone so SSR (UTC on Vercel) and the browser render identical text.
      timeZone: 'Asia/Kolkata',
    });
  } catch {
    return iso;
  }
}

export function OrderTracker({
  orders,
  onOrderUpdate,
  onCancel,
}: {
  orders: OrderView[];
  onOrderUpdate: (order: OrderView) => void;
  onCancel: (orderId: string) => void | Promise<void>;
}) {
  const [cancelling, setCancelling] = useState<string | null>(null);
  const active = orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ?? null;
  const past = orders.filter((o) => o.status === 'DELIVERED' || o.status === 'CANCELLED');

  useOrderStream(active?.id ?? null, Boolean(active), onOrderUpdate);

  return (
    <section aria-label="Orders" className="space-y-4">
      {active ? (
        <div className="rounded-3xl bg-plum-900 p-5 text-paper shadow-[0_18px_50px_-30px_rgba(34,18,49,0.9)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-marigold">Live order</p>
              <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">
                {STATUS_TITLE[active.status]}
              </h2>
            </div>
            <span className="rounded-full bg-paper/10 px-2.5 py-1 text-xs text-paper/70" title={active.id}>
              #{shortId(active.id)}
            </span>
          </div>

          <p className="mt-1 text-sm text-paper/70">{active.restaurant.name}</p>

          <div className="mt-4 rounded-2xl bg-paper/5 p-4 ring-1 ring-paper/10">
            <StatusStepper status={active.status} tone="dark" />
          </div>

          <div className="mt-4 space-y-1 text-sm">
            {active.items.map((item) => (
              <div key={item.dish_id} className="flex justify-between gap-2 text-paper/80">
                <span className="truncate">
                  {item.quantity} × {item.name}
                </span>
                <span className="tabular-nums">₹{item.line_total}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-paper/10 pt-2 font-semibold text-paper">
              <span>Total</span>
              <span className="tabular-nums">₹{active.total}</span>
            </div>
          </div>

          <p className="mt-3 text-xs text-paper/60">
            {active.status === 'OUT_FOR_DELIVERY'
              ? `Arriving in about ${active.eta_minutes} min of leaving the kitchen.`
              : `Estimated ${active.eta_minutes} min from ordering.`}{' '}
            Status updates appear in the chat automatically.
          </p>

          {active.can_cancel && (
            <button
              type="button"
              disabled={cancelling === active.id}
              onClick={async () => {
                setCancelling(active.id);
                try {
                  await onCancel(active.id);
                } finally {
                  setCancelling(null);
                }
              }}
              className="mt-4 w-full rounded-xl border border-paper/20 px-4 py-2.5 text-sm font-semibold text-paper transition hover:border-rose hover:text-rose disabled:opacity-50"
            >
              {cancelling === active.id ? 'Cancelling…' : 'Cancel order'}
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-3xl bg-white p-5 ring-1 ring-ink/8">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Orders</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            No live order right now. When you place one, its status updates here and in the chat
            as it moves from the kitchen to your door.
          </p>
        </div>
      )}

      {past.length > 0 && (
        <div className="rounded-3xl bg-white p-5 ring-1 ring-ink/8">
          <h3 className="text-sm font-semibold text-ink">Past orders</h3>
          <ul className="mt-3 space-y-3">
            {past.slice(0, 6).map((o) => (
              <li key={o.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{o.restaurant.name}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatWhen(o.placed_at)} · #{shortId(o.id)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums text-ink">₹{o.total}</p>
                  <p
                    className={`mt-0.5 text-[11px] font-semibold ${
                      o.status === 'CANCELLED' ? 'text-chilli' : 'text-plum-700'
                    }`}
                  >
                    {o.status === 'CANCELLED' ? 'Cancelled' : 'Delivered'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
