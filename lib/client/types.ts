import type { CartView } from '../commerce/cart';
import type { OrderView, UsualSummary } from '../commerce/orders';
import type { GroupInfo } from '../commerce/groups';
import type { ProfileView } from '../auth/users';
import type { GenieSseEvent, GenieUsage } from '../agent/genie';

export type { CartView, OrderView, UsualSummary, GroupInfo, ProfileView, GenieSseEvent, GenieUsage };

export type UiToolCall = {
  name: string;
  input: unknown;
  output?: unknown;
  isError?: boolean;
  durationMs?: number;
  pending: boolean;
};

export type UiMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  tools?: UiToolCall[];
  streaming?: boolean;
  error?: boolean;
};

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function usualFromOrders(orders: OrderView[]): UsualSummary {
  const counts = new Map<string, { id: string; name: string; count: number }>();
  for (const o of orders) {
    if (o.status === 'CANCELLED') continue;
    const cur = counts.get(o.restaurant.id) ?? { id: o.restaurant.id, name: o.restaurant.name, count: 0 };
    cur.count += 1;
    counts.set(o.restaurant.id, cur);
  }
  const top = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0] ?? null;
  return { restaurant: top, dish: null };
}
