'use client';

import type { UiToolCall } from '@/lib/client/types';

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: 'Searching restaurants',
  get_menu: 'Reading the menu',
  add_to_cart: 'Adding to cart',
  view_cart: 'Checking the cart',
  preview_order: 'Preparing your preview',
  place_order: 'Placing the order',
  track_order: 'Tracking the order',
  cancel_order: 'Cancelling the order',
  update_cart_item: 'Updating the cart',
  clear_cart: 'Clearing the cart',
  get_order_history: 'Checking your usual',
};

function errorInfo(output: unknown): string | null {
  if (!output || typeof output !== 'object') return null;
  const err = (output as { error?: { code?: string; message?: string } }).error;
  if (err && typeof err === 'object') {
    return [err.code, err.message].filter(Boolean).join(' — ');
  }
  return null;
}

function summarise(call: UiToolCall): string {
  const out = call.output as Record<string, unknown> | undefined;
  if (!out) return '';
  if (call.isError) return errorInfo(out) ?? 'Refused';
  if (Array.isArray(out.restaurants)) return `${out.count ?? out.restaurants.length} restaurants`;
  if (Array.isArray(out.dishes)) return `${out.count ?? out.dishes.length} dishes`;
  if (out.cart && typeof out.cart === 'object') {
    const cart = out.cart as { total?: number; empty?: boolean };
    return cart.empty ? 'Cart is empty' : `Cart total ₹${cart.total}`;
  }
  if (typeof out.confirmation_id === 'string') {
    return out.requires_extra_confirmation ? 'Preview ready — above ₹2,000' : 'Preview ready';
  }
  if (out.order && typeof out.order === 'object') {
    const order = out.order as { status?: string; total?: number };
    return `${order.status ?? 'Order'} · ₹${order.total ?? ''}`;
  }
  if (Array.isArray(out.orders)) return `${out.orders.length} past orders`;
  return '';
}

function StatusMark({ call }: { call: UiToolCall }) {
  if (call.pending) {
    return (
      <span className="flex items-center gap-1" aria-label="Running">
        <span className="typing-dot h-1.5 w-1.5 rounded-full bg-marigold-deep" />
        <span className="typing-dot h-1.5 w-1.5 rounded-full bg-marigold-deep [animation-delay:0.15s]" />
        <span className="typing-dot h-1.5 w-1.5 rounded-full bg-marigold-deep [animation-delay:0.3s]" />
      </span>
    );
  }
  if (call.isError) {
    return (
      <span className="grid h-5 w-5 place-items-center rounded-full bg-chilli/15 text-chilli" aria-label="Refused">
        <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden>
          <path d="M6 6l8 8m0-8-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  return (
    <span className="grid h-5 w-5 place-items-center rounded-full bg-pistachio text-plum-950" aria-label="Done">
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden>
        <path d="m5 10.5 3.2 3.2L15 6.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function ToolChip({ call }: { call: UiToolCall }) {
  const label = TOOL_LABELS[call.name] ?? call.name;
  const detail = summarise(call);
  return (
    <details
      className={`group rounded-2xl border text-[13px] transition ${
        call.isError
          ? 'border-chilli/30 bg-chilli/5'
          : 'border-ink/10 bg-mist/60 hover:border-plum-700/30'
      }`}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3 py-2 [&::-webkit-details-marker]:hidden">
        <StatusMark call={call} />
        <span className="font-medium text-ink/90">{label}</span>
        {detail && (
          <span className={`truncate ${call.isError ? 'text-chilli' : 'text-muted'}`}>{detail}</span>
        )}
        <span className="ml-auto flex items-center gap-2 text-[11px] text-muted">
          {typeof call.durationMs === 'number' && !call.pending && <span>{call.durationMs} ms</span>}
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 transition group-open:rotate-180" fill="none" aria-hidden>
            <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </summary>
      <div className="space-y-2 border-t border-ink/10 px-3 py-2.5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Input</p>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white/80 p-2 font-mono text-[11px] leading-relaxed text-ink/80">
            {JSON.stringify(call.input ?? {}, null, 2)}
          </pre>
        </div>
        {!call.pending && (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {call.isError ? 'Refused by guardrail' : 'Result'}
            </p>
            <pre
              className={`mt-1 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-lg p-2 font-mono text-[11px] leading-relaxed ${
                call.isError ? 'bg-chilli/10 text-chilli' : 'bg-white/80 text-ink/80'
              }`}
            >
              {JSON.stringify(call.output ?? {}, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </details>
  );
}

export function ToolTrace({ tools }: { tools: UiToolCall[] }) {
  if (tools.length === 0) return null;
  return (
    <div className="mt-3 space-y-1.5" aria-label="Tool calls">
      {tools.map((call, i) => (
        <ToolChip key={`${call.name}-${i}`} call={call} />
      ))}
    </div>
  );
}
