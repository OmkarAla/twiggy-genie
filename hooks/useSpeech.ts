'use client';

import { useCallback, useState } from 'react';

export function useSpeech() {
  const [enabled, setEnabled] = useState(false);

  const speak = useCallback(
    (text: string) => {
      if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const clean = text
        .replace(/[*_`#>]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean) return;
      const utterance = new SpeechSynthesisUtterance(clean.slice(0, 600));
      utterance.lang = 'en-IN';
      utterance.rate = 1.03;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    },
    [enabled],
  );

  const stop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  return { enabled, setEnabled, speak, stop };
}
