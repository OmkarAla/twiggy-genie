import type { GenieSseEvent } from '../agent/genie';

/**
 * Parse complete `data: <json>\n\n` events out of a growing text buffer.
 * Returns the parsed events and the incomplete tail to keep for the next chunk.
 */
export function extractSseEvents(buffer: string): { events: GenieSseEvent[]; rest: string } {
  const normalised = buffer.replace(/\r\n/g, '\n');
  const blocks = normalised.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: GenieSseEvent[] = [];

  for (const block of blocks) {
    for (const line of block.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as GenieSseEvent;
        if (parsed && typeof parsed === 'object' && 'type' in parsed) events.push(parsed);
      } catch {
        // ignore malformed event payloads
      }
    }
  }

  return { events, rest };
}
