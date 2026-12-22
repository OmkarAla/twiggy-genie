export function SparkMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path
        d="M12 2.5c.5 3.6 2.4 5.6 6 6.2-3.6.6-5.5 2.6-6 6.2-.5-3.6-2.4-5.6-6-6.2 3.6-.6 5.5-2.6 6-6.2Z"
        fill="currentColor"
      />
      <path
        d="M18.6 14.2c.25 1.8 1.2 2.8 3 3.1-1.8.3-2.75 1.3-3 3.1-.25-1.8-1.2-2.8-3-3.1 1.8-.3 2.75-1.3 3-3.1Z"
        fill="currentColor"
        opacity=".7"
      />
    </svg>
  );
}

export function BrandMark({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const text = tone === 'light' ? 'text-paper' : 'text-ink';
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="grid h-9 w-9 place-items-center rounded-[14px] bg-marigold text-plum-950">
        <SparkMark />
      </span>
      <span className={`font-display text-xl font-semibold tracking-tight ${text}`}>
        Twiggy Genie
      </span>
    </span>
  );
}
