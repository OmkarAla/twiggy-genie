'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ALLERGENS, CITIES, DIETS, type Diet } from '@/lib/config';
import { ApiError, apiPatch } from '@/lib/client/api';
import type { ProfileView } from '@/lib/client/types';

const DIET_LABELS: Record<Diet, string> = {
  veg: 'Veg',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'Non-veg',
};

const ALLERGEN_LABELS: Record<string, string> = {
  dairy: 'Dairy',
  gluten: 'Gluten',
  soy: 'Soy',
  peanut: 'Peanut',
  tree_nut: 'Tree nut',
  egg: 'Egg',
  shellfish: 'Shellfish',
};

const inputClass =
  'w-full rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-[15px] text-ink placeholder:text-muted/60 transition focus:border-plum-700 focus:outline-none focus:ring-2 focus:ring-plum-700/20';
const labelClass = 'mb-1.5 block text-sm font-medium text-ink/80';

export function ProfileDialog({
  profile,
  open,
  onClose,
  onSaved,
  onSignOut,
}: {
  profile: ProfileView;
  open: boolean;
  onClose: () => void;
  onSaved: (profile: ProfileView) => void;
  onSignOut: () => void;
}) {
  const [name, setName] = useState(profile.name);
  const [city, setCity] = useState<string>(profile.city);
  const [address, setAddress] = useState(profile.address_text);
  const [diet, setDiet] = useState<Diet>(profile.diet);
  const [allergens, setAllergens] = useState<string[]>(profile.allergens);
  const [budget, setBudget] = useState(String(profile.budget));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(profile.name);
    setCity(profile.city);
    setAddress(profile.address_text);
    setDiet(profile.diet);
    setAllergens(profile.allergens);
    setBudget(String(profile.budget));
    setError(null);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  function toggleAllergen(a: string) {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiPatch<{ ok: true; user: ProfileView }>('/api/me', {
        name,
        city,
        address_text: address,
        diet,
        allergens,
        budget: Number(budget) > 0 ? Math.round(Number(budget)) : profile.budget,
      });
      onSaved(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-plum-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-title"
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-paper p-6 shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="profile-title" className="font-display text-2xl font-semibold tracking-tight text-ink">
              Your Twiggy profile
            </h2>
            <p className="mt-1 text-sm text-muted">
              Genie checks every dish against these settings in code.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="grid h-9 w-9 place-items-center rounded-full bg-mist text-ink/70 transition hover:bg-marigold-soft"
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden>
              <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-name" className={labelClass}>
                Name
              </label>
              <input id="p-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="p-city" className={labelClass}>
                City
              </label>
              <select id="p-city" className={inputClass} value={city} onChange={(e) => setCity(e.target.value)}>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="p-address" className={labelClass}>
              Delivery address
            </label>
            <input id="p-address" className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} required />
          </div>

          <fieldset>
            <legend className={labelClass}>Diet</legend>
            <div className="grid grid-cols-4 gap-2">
              {DIETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={diet === d}
                  onClick={() => setDiet(d)}
                  className={`rounded-xl px-2 py-2 text-sm font-medium transition ${
                    diet === d
                      ? 'bg-plum-900 text-marigold'
                      : 'border border-ink/15 bg-white text-ink/75 hover:border-plum-700/50'
                  }`}
                >
                  {DIET_LABELS[d]}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className={labelClass}>Allergens</legend>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const on = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                      on
                        ? 'bg-chilli text-white'
                        : 'border border-ink/15 bg-white text-ink/75 hover:border-chilli/50'
                    }`}
                  >
                    {ALLERGEN_LABELS[a]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="sm:w-1/2">
            <label htmlFor="p-budget" className={labelClass}>
              Default budget (₹)
            </label>
            <input
              id="p-budget"
              type="number"
              min={50}
              step={10}
              className={inputClass}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-chilli/30 bg-chilli/10 px-3.5 py-2.5 text-sm text-chilli">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-xl bg-plum-900 px-4 py-3 text-sm font-semibold text-marigold transition hover:bg-plum-800 disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Save changes'}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-xl px-4 py-3 text-sm font-medium text-muted transition hover:text-chilli"
            >
              Sign out
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
