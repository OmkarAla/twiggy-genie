'use client';

export function SuggestionChips({
  suggestions,
  onPick,
  disabled,
}: {
  suggestions: string[];
  onPick: (text: string) => void;
  disabled?: boolean;
}) {
  if (suggestions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {suggestions.map((s, i) => (
        <button
          key={s}
          type="button"
          disabled={disabled}
          onClick={() => onPick(s)}
          className={`rounded-full px-4 py-2 text-sm font-medium transition disabled:opacity-50 ${
            i === 0 && s.toLowerCase().startsWith('your usual')
              ? 'bg-marigold text-plum-950 hover:bg-marigold-deep'
              : 'border border-ink/12 bg-white text-ink/80 hover:border-plum-700/40 hover:text-plum-900'
          }`}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
