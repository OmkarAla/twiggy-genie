'use client';

import { useEffect, useRef } from 'react';
import { apiGet } from '@/lib/client/api';
import type { OrderView } from '@/lib/client/types';

/**
 * Live order updates: SSE first, falling back to 5s polling if the stream fails.
 */
export function useOrderStream(
  orderId: string | null,
  active: boolean,
  onOrder: (order: OrderView) => void,
) {
  const cbRef = useRef(onOrder);
  cbRef.current = onOrder;

  useEffect(() => {
    if (!orderId || !active) return;
    let closed = false;
    let source: EventSource | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let polling = false;

    const stop = () => {
      closed = true;
      source?.close();
      source = null;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
    };

    const poll = async () => {
      try {
        const res = await apiGet<{ ok: true; order: OrderView }>(`/api/orders/${orderId}`);
        if (!closed) cbRef.current(res.order);
      } catch {
        /* try again next tick */
      }
      if (!closed) pollTimer = setTimeout(() => void poll(), 5000);
    };

    const startPolling = () => {
      if (polling || closed) return;
      polling = true;
      pollTimer = setTimeout(() => void poll(), 5000);
    };

    try {
      source = new EventSource(`/api/orders/${orderId}/stream`);
      source.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as { type?: string; order?: OrderView };
          if (data.type === 'order' && data.order) cbRef.current(data.order);
          if (data.type === 'error') {
            source?.close();
            startPolling();
          }
        } catch {
          /* ignore malformed frame */
        }
      };
      source.onerror = () => {
        source?.close();
        source = null;
        startPolling();
      };
    } catch {
      startPolling();
    }

    return stop;
  }, [orderId, active]);
}
