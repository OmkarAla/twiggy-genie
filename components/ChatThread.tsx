'use client';

import { Fragment, type ReactNode } from 'react';
import type { UiMessage } from '@/lib/client/types';
import { ToolTrace } from './ToolTrace';
import { SuggestionChips } from './SuggestionChips';
import { SparkMark } from './BrandMark';

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function RichText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];

  const flush = () => {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={`ul-${blocks.length}`} className="my-1.5 list-disc space-y-1 pl-5 marker:text-marigold-deep">
        {bullets.map((b, i) => (
          <li key={i}>{inline(b)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^\s*[*-]\s+(.*)$/.exec(line);
    if (bullet) {
      bullets.push(bullet[1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    blocks.push(
      <p key={`p-${blocks.length}`} className="my-1 first:mt-0 last:mb-0">
        {inline(line)}
      </p>,
    );
  }
  flush();

  return <div className="text-[15px] leading-relaxed">{blocks}</div>;
}

type Props = {
  messages: UiMessage[];
  suggestions: string[];
  onSuggestion: (text: string) => void;
  streaming: boolean;
  city: string;
};

export function ChatThread({ messages, suggestions, onSuggestion, streaming, city }: Props) {
  if (messages.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 py-10 sm:px-8">
        <div className="animate-rise inline-flex w-fit items-center gap-2 rounded-full bg-marigold-soft px-3 py-1.5 text-sm font-medium text-plum-900">
          <SparkMark className="h-4 w-4" />
          Genie is listening
        </div>
        <h1 className="animate-rise-late mt-5 font-display text-4xl font-semibold leading-[1.02] tracking-tight text-ink sm:text-5xl">
          What are you craving in {city}?
        </h1>
        <p className="animate-rise-later mt-4 max-w-lg text-[15px] leading-relaxed text-muted">
          Tell me a dish, a mood, a budget or a diet. I&apos;ll check the menu against your diet and
          allergens, show you a preview, and only order once you say yes.
        </p>
        <div className="animate-rise-later mt-7">
          <SuggestionChips suggestions={suggestions} onPick={onSuggestion} disabled={streaming} />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-5 py-8 sm:px-8">
      {messages.map((m) => {
        if (m.role === 'user') {
          return (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-plum-900 px-4 py-3 text-[15px] leading-relaxed text-paper shadow-sm">
                {m.content}
              </div>
            </div>
          );
        }

        if (m.role === 'system') {
          return (
            <div key={m.id} className="flex justify-center">
              <div className="rounded-full bg-mist px-3.5 py-1.5 text-xs font-medium text-muted">
                {m.content}
              </div>
            </div>
          );
        }

        return (
          <div key={m.id} className="flex gap-3">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-marigold text-plum-950">
              <SparkMark className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              {m.tools && m.tools.length > 0 && <ToolTrace tools={m.tools} />}
              {(m.content || m.streaming) && (
                <div
                  className={`mt-3 rounded-2xl rounded-tl-md px-4 py-3 ${
                    m.error
                      ? 'border border-chilli/30 bg-chilli/5 text-chilli'
                      : 'bg-white shadow-[0_10px_30px_-22px_rgba(34,18,49,0.5)] ring-1 ring-ink/5'
                  }`}
                >
                  {m.content ? (
                    <RichText text={m.content} />
                  ) : (
                    <span className="flex items-center gap-1.5 py-1" aria-label="Genie is thinking">
                      <span className="typing-dot h-2 w-2 rounded-full bg-plum-600" />
                      <span className="typing-dot h-2 w-2 rounded-full bg-plum-600 [animation-delay:0.15s]" />
                      <span className="typing-dot h-2 w-2 rounded-full bg-plum-600 [animation-delay:0.3s]" />
                    </span>
                  )}
                  {m.streaming && m.content && (
                    <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-marigold-deep align-middle" />
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
