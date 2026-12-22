'use client';

import { useVoiceInput } from '@/hooks/useVoiceInput';

export function VoiceButton({ onTranscript }: { onTranscript: (text: string) => void }) {
  const { supported, listening, start, stop } = useVoiceInput(onTranscript);
  if (!supported) return null;

  return (
    <button
      type="button"
      onClick={listening ? stop : start}
      aria-label={listening ? 'Stop voice input' : 'Speak your order'}
      aria-pressed={listening}
      title={listening ? 'Stop listening' : 'Speak your order'}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition ${
        listening
          ? 'bg-chilli text-white shadow-md shadow-chilli/30'
          : 'bg-mist text-plum-800 hover:bg-marigold-soft'
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
        <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
        <path
          d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}
