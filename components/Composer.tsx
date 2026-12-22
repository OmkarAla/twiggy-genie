'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { VoiceButton } from './VoiceButton';

type Props = {
  onSend: (text: string) => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  speakEnabled: boolean;
  onToggleSpeak: () => void;
};

export function Composer({ onSend, onStop, streaming, disabled, speakEnabled, onToggleSpeak }: Props) {
  const [text, setText] = useState('');
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || streaming || disabled) return;
    setText('');
    onSend(trimmed);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="rounded-3xl border border-ink/10 bg-white p-2.5 shadow-[0_12px_40px_-24px_rgba(34,18,49,0.45)]"
    >
      <label htmlFor="composer" className="sr-only">
        Ask Genie for food
      </label>
      <textarea
        id="composer"
        ref={areaRef}
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Craving something? Ask Genie — “spicy veg under ₹300, no peanuts”"
        className="max-h-40 w-full resize-none bg-transparent px-3 py-2 text-[15px] leading-relaxed text-ink placeholder:text-muted/70 focus:outline-none"
        disabled={disabled}
      />
      <div className="mt-1 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          <VoiceButton
            onTranscript={(t) =>
              setText((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t))
            }
          />
          <button
            type="button"
            onClick={onToggleSpeak}
            aria-pressed={speakEnabled}
            aria-label={speakEnabled ? 'Turn spoken replies off' : 'Read replies aloud'}
            title={speakEnabled ? 'Spoken replies on' : 'Read replies aloud'}
            className={`grid h-10 w-10 place-items-center rounded-full transition ${
              speakEnabled ? 'bg-plum-900 text-marigold' : 'bg-mist text-plum-800 hover:bg-marigold-soft'
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
              <path
                d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z"
                fill="currentColor"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              {speakEnabled ? (
                <path
                  d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="m16 9.5 5 5m0-5-5 5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
          <span className="ml-1 hidden text-xs text-muted sm:inline">
            Enter to send · Shift+Enter for a new line
          </span>
        </div>

        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            className="rounded-full bg-plum-900 px-5 py-2.5 text-sm font-semibold text-paper transition hover:bg-plum-800"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!text.trim() || disabled}
            className="rounded-full bg-plum-900 px-5 py-2.5 text-sm font-semibold text-marigold transition hover:bg-plum-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Send
          </button>
        )}
      </div>
    </form>
  );
}
