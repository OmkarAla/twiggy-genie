import type { SimTimings } from '../config';

export const ORDER_STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number] | 'CANCELLED';

export type StatusEvent = { status: OrderStatus; at: string };

const STEPS: { status: OrderStatus; key: keyof SimTimings }[] = [
  { status: 'ACCEPTED', key: 'accept' },
  { status: 'PREPARING', key: 'prepare' },
  { status: 'OUT_FOR_DELIVERY', key: 'out' },
  { status: 'DELIVERED', key: 'deliver' },
];

/** Statuses whose absolute offset from placed_at has been reached, with their derived timestamps. */
export function statusesDue(
  placedAt: Date,
  now: Date,
  t: SimTimings,
): { status: OrderStatus; at: Date }[] {
  const elapsedMs = now.getTime() - placedAt.getTime();
  const due: { status: OrderStatus; at: Date }[] = [];
  for (const step of STEPS) {
    const offsetMs = t[step.key] * 1000;
    if (elapsedMs >= offsetMs) {
      due.push({ status: step.status, at: new Date(placedAt.getTime() + offsetMs) });
    }
  }
  return due;
}

export function currentStatus(placedAt: Date, now: Date, t: SimTimings): OrderStatus {
  const due = statusesDue(placedAt, now, t);
  return due.length > 0 ? due[due.length - 1].status : 'PLACED';
}
