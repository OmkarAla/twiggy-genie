'use client';

import type { OrderView } from '@/lib/client/types';

const STEPS: { status: OrderView['status']; label: string }[] = [
  { status: 'PLACED', label: 'Placed' },
  { status: 'ACCEPTED', label: 'Accepted by restaurant' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { status: 'DELIVERED', label: 'Delivered' },
];

export function StatusStepper({
  status,
  tone = 'light',
}: {
  status: OrderView['status'];
  tone?: 'light' | 'dark';
}) {
  const dark = tone === 'dark';

  if (status === 'CANCELLED') {
    return (
      <p
        className={`rounded-xl px-3 py-2 text-sm font-medium ${
          dark ? 'bg-chilli/20 text-rose' : 'bg-chilli/10 text-chilli'
        }`}
      >
        This order was cancelled.
      </p>
    );
  }
  const currentIndex = STEPS.findIndex((s) => s.status === status);

  return (
    <ol className="space-y-0" aria-label="Order progress">
      {STEPS.map((step, i) => {
        const done = i < currentIndex;
        const current = i === currentIndex;
        return (
          <li key={step.status} className="flex gap-3" aria-current={current ? 'step' : undefined}>
            <div className="flex flex-col items-center">
              <span
                className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${
                  current
                    ? dark
                      ? 'bg-marigold ring-4 ring-marigold/25'
                      : 'bg-plum-900 ring-4 ring-marigold/40'
                    : done
                      ? 'bg-marigold'
                      : dark
                        ? 'bg-paper/20'
                        : 'bg-ink/12'
                }`}
              >
                {done && (
                  <svg viewBox="0 0 12 12" className="h-2.5 w-2.5 text-plum-950" fill="none" aria-hidden>
                    <path d="m2.5 6.2 2.2 2.2 4.8-4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
              {i < STEPS.length - 1 && (
                <span
                  className={`w-px flex-1 ${done ? 'bg-marigold' : dark ? 'bg-paper/15' : 'bg-ink/10'}`}
                  style={{ minHeight: 18 }}
                />
              )}
            </div>
            <p
              className={`pb-3 text-sm leading-tight ${
                current
                  ? dark
                    ? 'font-semibold text-paper'
                    : 'font-semibold text-ink'
                  : done
                    ? dark
                      ? 'text-paper/70'
                      : 'text-ink/70'
                    : dark
                      ? 'text-paper/40'
                      : 'text-muted/70'
              }`}
            >
              {step.label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
