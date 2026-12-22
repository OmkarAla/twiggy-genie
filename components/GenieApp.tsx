'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiGet, apiPost } from '@/lib/client/api';
import { extractSseEvents } from '@/lib/client/sse';
import {
  uid,
  usualFromOrders,
  type CartView,
  type GenieSseEvent,
  type OrderView,
  type ProfileView,
  type UiMessage,
  type UiToolCall,
} from '@/lib/client/types';
import { suggestionsFor } from '@/lib/suggestions';
import { BrandMark } from './BrandMark';
import { ChatThread } from './ChatThread';
import { Composer } from './Composer';
import { useSpeech } from '@/hooks/useSpeech';

type Props = {
  initialProfile: ProfileView;
  initialCart: CartView;
  initialOrders: OrderView[];
};

const DIET_LABEL: Record<string, string> = {
  veg: 'Veg',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'Non-veg',
};

export function GenieApp({ initialProfile, initialCart, initialOrders }: Props) {
  const [profile] = useState<ProfileView>(initialProfile);
  const [cart, setCart] = useState<CartView>(initialCart);
  const [orders, setOrders] = useState<OrderView[]>(initialOrders);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const speech = useSpeech();

  const suggestions = useMemo(
    () => suggestionsFor(new Date(), usualFromOrders(orders), profile.city),
    [orders, profile.city],
  );

  const refreshCartAndOrders = useCallback(async () => {
    try {
      const [cartRes, ordersRes] = await Promise.all([
        apiGet<{ ok: true; cart: CartView }>('/api/cart'),
        apiGet<{ ok: true; orders: OrderView[] }>('/api/orders'),
      ]);
      setCart(cartRes.cart);
      setOrders(ordersRes.orders);
    } catch {
      /* keep previous state */
    }
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const applyEvent = useCallback(
    (assistantId: string, ev: GenieSseEvent, textAcc: { current: string }) => {
      if (ev.type === 'text') {
        textAcc.current += ev.delta;
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + ev.delta } : m)),
        );
      } else if (ev.type === 'tool_call') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  tools: [...(m.tools ?? []), { name: ev.name, input: ev.input, pending: true }],
                }
              : m,
          ),
        );
      } else if (ev.type === 'tool_result') {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            const tools = [...(m.tools ?? [])];
            const idx = tools.findIndex((t) => t.pending && t.name === ev.name);
            const resolved: UiToolCall = {
              name: ev.name,
              input: idx >= 0 ? tools[idx].input : {},
              output: ev.output,
              isError: ev.is_error,
              durationMs: ev.duration_ms,
              pending: false,
            };
            if (idx >= 0) tools[idx] = resolved;
            else tools.push(resolved);
            return { ...m, tools };
          }),
        );
        if (!ev.is_error) void refreshCartAndOrders();
      } else if (ev.type === 'done') {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)),
        );
        speech.speak(textAcc.current);
      } else if (ev.type === 'error') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  streaming: false,
                  error: true,
                  content: m.content || ev.message,
                }
              : m,
          ),
        );
      }
    },
    [refreshCartAndOrders, speech],
  );

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || streaming) return;
      setNotice(null);

      const userMsg: UiMessage = { id: uid(), role: 'user', content: text };
      const assistantId = uid();
      const assistantMsg: UiMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        tools: [],
        streaming: true,
      };

      const history = [...messages, userMsg]
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;
      const textAcc = { current: '' };

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({ messages: history }),
          signal: controller.signal,
        });

        if (res.status === 401) {
          window.location.assign('/login');
          return;
        }
        if (!res.ok || !res.body) {
          let message = 'Genie is unreachable right now. Please try again.';
          try {
            const body = await res.json();
            message = body?.error?.message ?? message;
          } catch {
            /* ignore */
          }
          throw new Error(message);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { events, rest } = extractSseEvents(buffer);
          buffer = rest;
          for (const ev of events) applyEvent(assistantId, ev, textAcc);
        }
      } catch (e) {
        const aborted = (e as Error)?.name === 'AbortError';
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            if (aborted) {
              return { ...m, streaming: false, content: m.content || '_Stopped._' };
            }
            return {
              ...m,
              streaming: false,
              error: true,
              content: m.content || (e instanceof Error ? e.message : 'Something went wrong.'),
            };
          }),
        );
      } finally {
        abortRef.current = null;
        setStreaming(false);
        void refreshCartAndOrders();
      }
    },
    [messages, streaming, applyEvent, refreshCartAndOrders],
  );

  function stop() {
    abortRef.current?.abort();
  }

  function newChat() {
    abortRef.current?.abort();
    speech.stop();
    setMessages([]);
    setNotice(null);
  }

  async function signOut() {
    try {
      await apiPost('/api/auth/logout');
    } finally {
      window.location.assign('/login');
    }
  }

  const activeOrder = orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ?? null;

  return (
    <div className="flex min-h-dvh bg-paper lg:grid lg:h-dvh lg:grid-cols-[264px_minmax(0,1fr)] lg:overflow-hidden">
      {/* Sidebar */}
      <aside className="hidden flex-col bg-plum-900 px-5 py-6 text-paper lg:flex">
        <BrandMark />
        <button
          type="button"
          onClick={newChat}
          className="mt-7 flex items-center justify-center gap-2 rounded-2xl bg-marigold px-4 py-2.5 text-sm font-semibold text-plum-950 transition hover:bg-marigold-deep"
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden>
            <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          New chat
        </button>

        <div className="mt-8 rounded-2xl bg-paper/5 p-4 ring-1 ring-paper/10">
          <p className="font-display text-lg font-semibold text-paper">{profile.name}</p>
          <p className="mt-0.5 text-sm text-paper/60">{profile.city}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-marigold/15 px-2.5 py-1 text-xs font-medium text-marigold">
              {DIET_LABEL[profile.diet] ?? profile.diet}
            </span>
            <span className="rounded-full bg-paper/10 px-2.5 py-1 text-xs font-medium text-paper/75">
              Budget ₹{profile.budget}
            </span>
            {profile.allergens.map((a) => (
              <span key={a} className="rounded-full bg-chilli/20 px-2.5 py-1 text-xs font-medium text-rose">
                no {a.replace('_', ' ')}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-auto space-y-2">
          <button
            type="button"
            onClick={signOut}
            className="w-full rounded-xl px-3 py-2 text-left text-sm text-paper/60 transition hover:bg-paper/5 hover:text-paper"
          >
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="flex items-center justify-between border-b border-ink/10 bg-plum-900 px-4 py-3 text-paper lg:hidden">
        <BrandMark />
        <button
          type="button"
          onClick={newChat}
          className="rounded-full bg-marigold px-3.5 py-1.5 text-sm font-semibold text-plum-950"
        >
          New chat
        </button>
      </header>

      {/* Chat column */}
      <section className="flex min-h-0 flex-col lg:h-dvh">
        <div className="no-scrollbar flex-1 overflow-y-auto">
          <ChatThread
            messages={messages}
            suggestions={suggestions}
            onSuggestion={(s) => void send(s)}
            streaming={streaming}
            city={profile.city}
          />
          <div ref={bottomRef} className="h-2" />
        </div>

        <div className="border-t border-ink/5 bg-paper/95 px-4 pb-5 pt-3 sm:px-8">
          <div className="mx-auto w-full max-w-2xl">
            {notice && (
              <p role="status" className="mb-2 rounded-xl bg-mist px-3 py-2 text-sm text-muted">
                {notice}
              </p>
            )}
            <Composer
              onSend={(t) => void send(t)}
              onStop={stop}
              streaming={streaming}
              speakEnabled={speech.enabled}
              onToggleSpeak={() => {
                if (speech.enabled) speech.stop();
                speech.setEnabled(!speech.enabled);
              }}
            />
            <p className="mt-2 text-center text-xs text-muted">
              Genie checks your diet and allergens in code, and asks before every order.
            </p>
          </div>
        </div>
      </section>

      {/* Cart + order panel arrives in the next task */}
      <div className="hidden" data-cart-total={cart.total} data-orders={orders.length} data-active-order={activeOrder?.id ?? ''} />
    </div>
  );
}
