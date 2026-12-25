'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ALLERGENS, CITIES, DIETS, type Diet } from '@/lib/config';
import { ApiError, apiPost } from '@/lib/client/api';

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

export function AuthForm({ mode, next }: { mode: 'login' | 'signup'; next?: string }) {
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : undefined;
  const isSignup = mode === 'signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState<string>('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState('500');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggleAllergen(a: string) {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (isSignup) {
        await apiPost('/api/auth/signup', {
          name,
          email,
          password,
          city,
          address_text: address.trim() || undefined,
          diet,
          allergens,
          budget: Number(budget) > 0 ? Math.round(Number(budget)) : 500,
        });
      } else {
        await apiPost('/api/auth/login', { email, password });
      }
      window.location.assign(safeNext ?? '/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md">
      <p className="text-sm font-medium text-chilli">{isSignup ? 'New here?' : 'Welcome back'}</p>
      <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
        {isSignup ? 'Set up your Twiggy profile' : 'Sign in to Genie'}
      </h2>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        {isSignup
          ? 'Genie uses your diet, allergens and budget to keep every order safe.'
          : 'Pick up where you left off — your cart and orders are waiting.'}
      </p>

      <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
        {isSignup && (
          <div>
            <label htmlFor="name" className={labelClass}>
              Your name
            </label>
            <input
              id="name"
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Asha Rao"
              autoComplete="name"
              required
            />
          </div>
        )}

        <div>
          <label htmlFor="email" className={labelClass}>
            Email
          </label>
          <input
            id="email"
            type="email"
            className={inputClass}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </div>

        <div>
          <label htmlFor="password" className={labelClass}>
            Password
          </label>
          <input
            id="password"
            type="password"
            className={inputClass}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            minLength={isSignup ? 8 : 1}
            required
          />
        </div>

        {isSignup && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="city" className={labelClass}>
                  City
                </label>
                <select
                  id="city"
                  className={inputClass}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="budget" className={labelClass}>
                  Default budget (₹)
                </label>
                <input
                  id="budget"
                  type="number"
                  min={50}
                  step={10}
                  className={inputClass}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label htmlFor="address" className={labelClass}>
                Delivery address <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="address"
                className={inputClass}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Flat, street, area — defaults to your city centre"
                autoComplete="street-address"
              />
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
                        ? 'bg-plum-900 text-marigold shadow-sm'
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
                          ? 'bg-chilli text-white shadow-sm'
                          : 'border border-ink/15 bg-white text-ink/75 hover:border-chilli/50'
                      }`}
                    >
                      {ALLERGEN_LABELS[a]}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-chilli/30 bg-chilli/10 px-3.5 py-2.5 text-sm text-chilli"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="mt-2 w-full rounded-xl bg-plum-900 px-4 py-3 text-[15px] font-semibold text-marigold transition hover:bg-plum-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? 'One moment…' : isSignup ? 'Create profile and meet Genie' : 'Sign in'}
        </button>
      </form>

      <p className="mt-6 text-sm text-muted">
        {isSignup ? 'Already have a profile? ' : 'New to Twiggy Genie? '}
        <Link
          href={`${isSignup ? '/login' : '/signup'}${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ''}`}
          className="font-semibold text-plum-800 underline decoration-marigold decoration-2 underline-offset-4 hover:text-plum-900"
        >
          {isSignup ? 'Sign in' : 'Create your profile'}
        </Link>
      </p>
    </div>
  );
}
