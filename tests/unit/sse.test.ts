import { describe, it, expect } from 'vitest';
import { extractSseEvents } from '@/lib/client/sse';

describe('extractSseEvents', () => {
  it('parses complete events and keeps the incomplete tail', () => {
    const buffer =
      'data: {"type":"text","delta":"Hi"}\n\n' +
      'data: {"type":"tool_call","name":"view_cart","input":{}}\n\n' +
      'data: {"type":"done","usage":{"input_tokens":1';
    const { events, rest } = extractSseEvents(buffer);
    expect(events).toEqual([
      { type: 'text', delta: 'Hi' },
      { type: 'tool_call', name: 'view_cart', input: {} },
    ]);
    expect(rest).toBe('data: {"type":"done","usage":{"input_tokens":1');

    const completed = extractSseEvents(
      rest + ',"output_tokens":2,"model":"m","provider":"google","fallback_used":false},"latency_ms":5}\n\n',
    );
    expect(completed.events).toHaveLength(1);
    expect(completed.events[0]).toMatchObject({ type: 'done', latency_ms: 5 });
    expect(completed.rest).toBe('');
  });

  it('skips malformed data lines and non-data lines', () => {
    const buffer = ': keep-alive\n\ndata: not-json\n\ndata: {"type":"text","delta":"ok"}\n\n';
    const { events, rest } = extractSseEvents(buffer);
    expect(events).toEqual([{ type: 'text', delta: 'ok' }]);
    expect(rest).toBe('');
  });

  it('handles CRLF line endings', () => {
    const { events, rest } = extractSseEvents('data: {"type":"text","delta":"a"}\r\n\r\n');
    expect(events).toEqual([{ type: 'text', delta: 'a' }]);
    expect(rest).toBe('');
  });
});
