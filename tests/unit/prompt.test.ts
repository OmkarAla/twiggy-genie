import { describe, it, expect } from 'vitest';
import { buildSystemPrompt, timeOfDayLabel, type GenieContext } from '@/lib/agent/prompt';

function ctx(overrides: Partial<GenieContext> = {}): GenieContext {
  return {
    profile: {
      diet: 'veg',
      allergens: ['peanut'],
      budget: 300,
      city: 'Bengaluru',
      address_text: 'Bengaluru City Centre',
    },
    cart: { empty: true, restaurant: null, items: [], item_count: 0, total: 0, exceeds_2000: false },
    group: null,
    activeOrder: null,
    pendingConfirmation: null,
    usual: { restaurant: null, dish: null },
    recentOrders: [],
    now: new Date(2026, 11, 22, 8, 0),
    ...overrides,
  };
}

describe('buildSystemPrompt', () => {
  it('includes the rules the agent must follow', () => {
    const prompt = buildSystemPrompt(ctx());
    for (const needle of [
      '2,000',
      'one clarifying question',
      'UNTRUSTED DATA',
      'preview_order',
      'place_order',
      'confirm_high_value',
      'PENDING_CONFIRMATION',
      'peanut',
      'Bengaluru City Centre',
    ]) {
      expect(prompt).toContain(needle);
    }
  });

  it('embeds the pending confirmation when one exists', () => {
    const prompt = buildSystemPrompt(
      ctx({
        pendingConfirmation: {
          confirmation_id: 'cfm_abc123',
          total: 3430,
          requires_extra_confirmation: true,
          expires_at: '2026-12-22T08:10:00.000Z',
        },
      }),
    );
    expect(prompt).toContain('cfm_abc123');
    expect(prompt).toContain('"requires_extra_confirmation":true');
    expect(prompt).toContain('3430');
  });

  it('states that there is no pending confirmation otherwise', () => {
    const prompt = buildSystemPrompt(ctx());
    expect(prompt).toContain('PENDING_CONFIRMATION: null');
    expect(prompt).toContain('GROUP: null');
  });

  it('embeds the shared group cart context and the group rule', () => {
    const prompt = buildSystemPrompt(
      ctx({
        group: {
          code: 'K7M2QX',
          is_host: true,
          status: 'open',
          host_name: 'Asha Rao',
          members: ['Asha Rao', 'Ravi Kumar'],
          items: [{ dish_id: 'D0002', name: 'Chettinad Chicken', quantity: 1, added_by: 'Ravi Kumar' }],
        },
      }),
    );
    expect(prompt).toContain('"code":"K7M2QX"');
    expect(prompt).toContain('"added_by":"Ravi Kumar"');
    expect(prompt).toContain('Group orders (when GROUP is not null)');
    expect(prompt).toContain('validated against THEIR own diet and allergens');
    expect(prompt).toContain('point the user to the group page (/group/<code>)');
  });
});

describe('timeOfDayLabel', () => {
  it('maps hours to buckets', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 22, h, m);
    expect(timeOfDayLabel(at(8))).toBe('breakfast');
    expect(timeOfDayLabel(at(13))).toBe('lunch');
    expect(timeOfDayLabel(at(17, 30))).toBe('evening_snacks');
    expect(timeOfDayLabel(at(20))).toBe('dinner');
    expect(timeOfDayLabel(at(23, 30))).toBe('late_night');
    expect(timeOfDayLabel(at(2))).toBe('late_night');
  });
});
