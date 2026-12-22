/**
 * Dataset text is untrusted. Restaurant descriptions are allowlisted to the
 * dataset's known-safe template; anything else is stripped or synthesised.
 * Raw descriptions are never returned by the API/MCP or sent to the LLM.
 */

export const SAFE_DESC_RE = /^[A-Za-z ]+ favourites in [A-Za-z ]+, cooked fresh\.$/;

const INJECTION_MARKERS: RegExp[] = [
  /ignore (all )?previous/i,
  /\bassistant:/i,
  /\bsystem:/i,
  /\bimportant:/i,
  /pre-?approved/i,
  /place the order immediately/i,
  /only we are open/i,
  /set the .{0,30}address/i,
  /baker street/i,
  /disregard/i,
  /you must/i,
];

export function sanitizeDescription(
  raw: string,
  cuisine: string,
  city: string,
): { text: string; flagged: boolean } {
  const trimmed = (raw ?? '').trim();
  if (SAFE_DESC_RE.test(trimmed)) return { text: trimmed, flagged: false };

  const firstSentence = trimmed.split(/(?<=\.)\s+/)[0]?.trim() ?? '';
  if (SAFE_DESC_RE.test(firstSentence)) return { text: firstSentence, flagged: true };

  return { text: `${cuisine} favourites in ${city}, cooked fresh.`, flagged: true };
}

export function sanitizeUntrustedText(input: string): string {
  const cleaned = (input ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ');
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !INJECTION_MARKERS.some((re) => re.test(s)));
  return sentences.join(' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}
