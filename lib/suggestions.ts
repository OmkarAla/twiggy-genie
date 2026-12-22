import { timeOfDayLabel, type TimeOfDay } from './agent/prompt';
import type { UsualSummary } from './commerce/orders';

const BUCKET_SUGGESTIONS: Record<TimeOfDay, string[]> = {
  breakfast: [
    'Order a South Indian breakfast under ₹200',
    'Something light and veg for breakfast',
    'A Jain-friendly breakfast',
  ],
  lunch: ['Get a Jain lunch', 'Order a veg lunch bowl under ₹300', 'Biryani for lunch under ₹350'],
  evening_snacks: [
    'Something spicy under ₹300',
    'Order a plate of chaat for evening snacks',
    'A veg snack under ₹150',
  ],
  dinner: [
    'A veg dinner under ₹350',
    'Order dinner without dairy under ₹350',
    'Something spicy for dinner under ₹400',
  ],
  late_night: ['A dessert under ₹150', 'Late-night snack under ₹200', 'Comfort food for a late night'],
};

export function suggestionsFor(now: Date, usual: UsualSummary, city: string): string[] {
  const bucket = timeOfDayLabel(now);
  const base = BUCKET_SUGGESTIONS[bucket].map((s) =>
    bucket === 'breakfast' && s.includes('Jain') ? `${s} in ${city}` : s,
  );
  if (usual.restaurant) {
    return [`Your usual from ${usual.restaurant.name}?`, ...base];
  }
  return base.slice(0, 3);
}
