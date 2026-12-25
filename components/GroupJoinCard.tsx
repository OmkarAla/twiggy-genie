'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { GroupPreview } from '@/lib/commerce/groups';
import { ApiError, apiPost } from '@/lib/client/api';
import { BrandMark, SparkMark } from './BrandMark';

export function GroupJoinCard({
  code,
  preview,
  viewerName,
  viewerProfile,
}: {
  code: string;
  preview: GroupPreview;
  viewerName: string;
  viewerProfile: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = preview.status === 'open';

  async function join() {
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/groups/join', { code });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not join this group order.');
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh bg-paper">
      <header className="flex items-center justify-between bg-plum-900 px-4 py-3.5 text-paper sm:px-8">
        <BrandMark />
        <Link
          href="/"
          className="rounded-full bg-paper/10 px-3.5 py-1.5 text-sm font-medium text-paper transition hover:bg-paper/20"
        >
          Genie chat
        </Link>
      </header>

      <main className="mx-auto flex max-w-xl flex-col px-5 py-10 sm:py-16">
        <p className="flex items-center gap-1.5 text-sm font-medium text-chilli">
          <SparkMark className="h-4 w-4" />
          Group order invitation
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold leading-[1.02] tracking-tight text-ink sm:text-5xl">
          {preview.host_name} wants to order together.
        </h1>
        <p className="mt-4 text-[15px] leading-relaxed text-muted">
          {preview.restaurant
            ? `The table is ordering from ${preview.restaurant.name}.`
            : 'No restaurant picked yet — whoever adds the first dish sets it.'}{' '}
          Join with your Twiggy account and add what you feel like: each dish you add is checked
          against your own diet and allergens.
        </p>

        <dl className="mt-7 grid grid-cols-3 gap-3 rounded-3xl bg-white p-4 ring-1 ring-ink/8">
          <div>
            <dt className="text-xs text-muted">Host</dt>
            <dd className="mt-1 truncate text-sm font-semibold text-ink">{preview.host_name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">At the table</dt>
            <dd className="mt-1 text-sm font-semibold text-ink">
              {preview.members_count} {preview.members_count === 1 ? 'person' : 'people'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Status</dt>
            <dd className="mt-1 text-sm font-semibold capitalize text-ink">{preview.status}</dd>
          </div>
        </dl>

        <div className="mt-6 rounded-3xl bg-marigold-soft p-4">
          <p className="text-sm leading-relaxed text-plum-900">
            You&apos;ll join as <span className="font-semibold">{viewerName}</span>
            {viewerProfile ? ` · ${viewerProfile}` : ''}. Not you?{' '}
            <Link href="/login" className="font-semibold underline underline-offset-4">
              Switch account
            </Link>
            .
          </p>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-2xl border border-chilli/30 bg-chilli/10 px-4 py-3 text-sm text-chilli">
            {error}
          </p>
        )}

        {open ? (
          <button
            type="button"
            onClick={() => void join()}
            disabled={busy}
            className="mt-6 w-full rounded-2xl bg-plum-900 px-5 py-3.5 font-display text-lg font-semibold text-marigold transition hover:bg-plum-800 disabled:opacity-60 sm:w-auto sm:self-start sm:px-8"
          >
            {busy ? 'Joining…' : 'Join group order'}
          </button>
        ) : (
          <div className="mt-6 rounded-2xl bg-mist p-4 text-sm leading-relaxed text-muted">
            {preview.status === 'ordered'
              ? 'This group order has already been placed.'
              : 'This group order is closed and no longer accepts items.'}
          </div>
        )}

        <p className="mt-8 text-xs text-muted">
          Invite code <span className="font-display text-base font-semibold tracking-widest text-plum-800">{code}</span>
        </p>
      </main>
    </div>
  );
}
