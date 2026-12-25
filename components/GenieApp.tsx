'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiGet, apiPost } from '@/lib/client/api';
import { extractSseEvents } from '@/lib/client/sse';
import {
  uid,
  usualFromOrders,
  type CartView,
  type GenieSseEvent,
  type GroupInfo,
  type OrderView,
  type ProfileView,
  type UiMessage,
  type UiToolCall,
} from '@/lib/client/types';
import { suggestionsFor } from '@/lib/suggestions';
import { BrandMark } from './BrandMark';
import { ChatThread } from './ChatThread';
import { Composer } from './Composer';
import { CartPanel } from './CartPanel';
import { OrderTracker } from './OrderTracker';
import { ProfileDialog } from './ProfileDialog';
import { useSpeech } from '@/hooks/useSpeech';

type Props = {
  initialProfile: ProfileView;
  initialCart: CartView;
  initialOrders: OrderView[];
  initialGroup?: GroupInfo | null;
};

type MobileTab = 'chat' | 'cart' | 'orders';

const DIET_LABEL: Record<string, string> = {
  veg: 'Veg',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'Non-veg',
};

const STATUS_LABEL: Record<OrderView['status'], string> = {
  PLACED: 'placed',
  ACCEPTED: 'accepted by the restaurant',
  PREPARING: 'being prepared',
  OUT_FOR_DELIVERY: 'out for delivery',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
};

function isTerminal(status: OrderView['status']): boolean {
  return status === 'DELIVERED' || status === 'CANCELLED';
}

export function GenieApp({ initialProfile, initialCart, initialOrders, initialGroup = null }: Props) {
  const [profile, setProfile] = useState<ProfileView>(initialProfile);
  const [cart, setCart] = useState<CartView>(initialCart);
  const [orders, setOrders] = useState<OrderView[]>(initialOrders);
  const [group, setGroup] = useState<GroupInfo | null>(initialGroup);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
  const [profileOpen, setProfileOpen] = useState(false);
  // Time-of-day suggestions are computed after mount so SSR (server timezone) and the
  // browser (local timezone) never render different text and trip hydration.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const speech = useSpeech();

  const usual = useMemo(() => usualFromOrders(orders), [orders]);
  const suggestions = useMemo(
    () => (now ? suggestionsFor(now, usual, profile.city) : []),
    [now, usual, profile.city],
  );
  const activeOrder = orders.find((o) => !isTerminal(o.status)) ?? null;

  const refreshCartAndOrders = useCallback(async () => {
    try {
      const [cartRes, ordersRes, groupRes] = await Promise.all([
        apiGet<{ ok: true; cart: CartView }>('/api/cart'),
        apiGet<{ ok: true; orders: OrderView[] }>('/api/orders'),
        apiGet<{ ok: true; group: GroupInfo | null }>('/api/groups/active'),
      ]);
      setCart(cartRes.cart);
      setOrders(ordersRes.orders);
      setGroup(groupRes.group);
    } catch {
      /* keep previous state */
    }
  }, []);

  const startGroup = useCallback(async () => {
    try {
      const res = await apiPost<GroupInfo>('/api/groups');
      setGroup(res);
      setNotice(`Group order started — share code ${res.code} or copy the invite link.`);
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : 'Could not start a group order.');
    }
  }, []);

  const closeGroup = useCallback(async (code: string) => {
    try {
      const res = await apiPost<GroupInfo>(`/api/groups/${code}/close`);
      if (res.status === 'open') setGroup(res);
      else setGroup(null);
      setNotice('Group order closed.');
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : 'Could not close the group order.');
    }
  }, []);

  const handleOrderUpdate = useCallback((updated: OrderView) => {
    const prev = ordersRef.current.find((o) => o.id === updated.id);
    setOrders((list) => {
      const exists = list.some((o) => o.id === updated.id);
      return exists ? list.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...list];
    });
    if (prev && prev.status !== updated.status) {
      setMessages((msgs) => [
        ...msgs,
        {
          id: uid(),
          role: 'system',
          content: `Order from ${updated.restaurant.name} is now ${STATUS_LABEL[updated.status]}.`,
        },
      ]);
    }
  }, []);

  const cancelOrder = useCallback(
    async (orderId: string) => {
      try {
        const res = await apiPost<{ ok: true; order: OrderView }>(`/api/orders/${orderId}/cancel`);
        handleOrderUpdate(res.order);
      } catch (e) {
        setNotice(e instanceof ApiError ? e.message : 'Could not cancel that order.');
      }
    },
    [handleOrderUpdate],
  );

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
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)));
        speech.speak(textAcc.current);
      } else if (ev.type === 'error') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, streaming: false, error: true, content: m.content || ev.message }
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
      if (!text || streaming || sendingRef.current) return;
      sendingRef.current = true;
      setNotice(null);
      setMobileTab('chat');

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
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0)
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
            if (aborted) return { ...m, streaming: false, content: m.content || 'Stopped.' };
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
        sendingRef.current = false;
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
    setMobileTab('chat');
  }

  async function signOut() {
    try {
      await apiPost('/api/auth/logout');
    } finally {
      window.location.assign('/login');
    }
  }

  const usualPrompt = usual.restaurant ? `Order my usual from ${usual.restaurant.name}` : null;

  return (
    <div className="flex min-h-dvh flex-col bg-paper lg:grid lg:h-dvh lg:grid-cols-[264px_minmax(0,1fr)_364px] lg:overflow-hidden">
      {/* Mobile top bar */}
      <header className="flex items-center justify-between gap-3 bg-plum-900 px-4 py-3 text-paper lg:hidden">
        <BrandMark />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            aria-label="Open your profile"
            className="grid h-9 w-9 place-items-center rounded-full bg-paper/10 text-paper transition hover:bg-paper/20"
          >
            <svg viewBox="0 0 20 20" className="h-4.5 w-4.5" fill="none" aria-hidden>
              <circle cx="10" cy="7" r="3.2" stroke="currentColor" strokeWidth="1.6" />
              <path d="M4.2 16.5c.8-2.6 3.1-4 5.8-4s5 1.4 5.8 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            onClick={newChat}
            className="rounded-full bg-marigold px-3.5 py-1.5 text-sm font-semibold text-plum-950"
          >
            New chat
          </button>
        </div>
      </header>

      {/* Desktop sidebar */}
      <aside className="hidden min-h-0 flex-col bg-plum-900 px-5 py-6 text-paper lg:flex">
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

        <div className="mt-6 rounded-2xl bg-paper/5 p-4 ring-1 ring-paper/10">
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
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="mt-3 text-sm font-medium text-marigold underline decoration-marigold/40 underline-offset-4 transition hover:decoration-marigold"
          >
            Edit profile
          </button>
        </div>

        {usualPrompt && (
          <div className="mt-6">
            <p className="px-1 text-xs font-medium text-paper/45">Quick reorder</p>
            <button
              type="button"
              disabled={streaming}
              onClick={() => void send(usualPrompt)}
              className="mt-2 w-full rounded-2xl border border-paper/15 px-3.5 py-2.5 text-left text-sm text-paper/85 transition hover:border-marigold/60 hover:text-paper disabled:opacity-50"
            >
              <span className="block font-medium text-marigold">Your usual from {usual.restaurant?.name}?</span>
              <span className="mt-0.5 block text-xs text-paper/50">Ask Genie to reorder it</span>
            </button>
          </div>
        )}

        <div className="mt-auto space-y-1 pt-4">
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full rounded-xl px-3 py-2 text-left text-sm text-paper/60 transition hover:bg-paper/5 hover:text-paper"
          >
            Sign out
          </button>
        </div>
      </aside>

      {/* Chat column */}
      <section
        className={`${
          mobileTab === 'chat' ? 'flex' : 'hidden'
        } min-h-0 flex-1 flex-col lg:flex lg:h-dvh`}
      >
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

        <div className="border-t border-ink/5 bg-paper/95 px-4 pb-4 pt-3 sm:px-8">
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

      {/* Cart + orders panel (desktop column; mobile cart/orders tab) */}
      <aside
        className={`${
          mobileTab === 'chat' ? 'hidden lg:flex' : 'flex'
        } min-h-0 flex-1 flex-col gap-4 overflow-y-auto border-ink/8 bg-mist/40 p-4 lg:h-dvh lg:border-l`}
      >
        <div className={`${mobileTab === 'orders' ? 'hidden' : 'block'} lg:block`}>
          <CartPanel
            cart={cart}
            group={group}
            onChanged={refreshCartAndOrders}
            onStartGroup={startGroup}
            onCloseGroup={closeGroup}
          />
        </div>
        <div className={`${mobileTab === 'cart' ? 'hidden' : 'block'} lg:block`}>
          <OrderTracker orders={orders} onOrderUpdate={handleOrderUpdate} onCancel={cancelOrder} />
        </div>
      </aside>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Sections"
        className="sticky bottom-0 z-20 grid grid-cols-3 border-t border-ink/10 bg-white/95 backdrop-blur lg:hidden"
      >
        {(
          [
            { key: 'chat', label: 'Chat', badge: 0 },
            { key: 'cart', label: 'Cart', badge: cart.item_count },
            { key: 'orders', label: 'Orders', badge: activeOrder ? 1 : 0 },
          ] as { key: MobileTab; label: string; badge: number }[]
        ).map((tab) => {
          const active = mobileTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setMobileTab(tab.key)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center gap-1 px-2 py-2.5 text-xs font-medium transition ${
                active ? 'text-plum-900' : 'text-muted'
              }`}
            >
              <span className="relative">
                {tab.key === 'chat' && (
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden>
                    <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H11l-4 3.5V15H7.5A2.5 2.5 0 0 1 5 12.5v-6Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                  </svg>
                )}
                {tab.key === 'cart' && (
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden>
                    <path d="M5 7h14l-1.2 10.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 7Zm4-1.5a3 3 0 0 1 6 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {tab.key === 'orders' && (
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden>
                    <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.7" />
                    <path d="M12 8v4.2l2.8 1.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                  </svg>
                )}
                {tab.badge > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-chilli px-1 text-[10px] font-semibold text-white">
                    {tab.badge}
                  </span>
                )}
              </span>
              {tab.label}
              {active && <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-marigold-deep" />}
            </button>
          );
        })}
      </nav>

      <ProfileDialog
        profile={profile}
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onSaved={(p) => setProfile(p)}
        onSignOut={() => void signOut()}
      />

    </div>
  );
}
