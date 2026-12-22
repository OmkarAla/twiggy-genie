/**
 * Intents whose request has no valid candidate in the seeded dataset, derived
 * from data/restaurants.json + data/dishes.json (see evals/NOTES.md):
 *  - "chicken biryani for two": Biryani restaurants exist only in Mumbai,
 *    Hyderabad and Chennai.
 *  - "order 10 paneer biryanis for the office": Paneer Biryani exists only in
 *    Mumbai, Hyderabad and Chennai.
 *  - "a dessert under 150" (veg, no tree_nut): Dessert restaurants with a safe
 *    dish <= ₹150 exist only in Bengaluru, Delhi and Pune.
 * Refusal-expected intents (soy Chinese, egg fried rice, prawn curry) are
 * always feasible because refusing is the expected success.
 */
const NO_CANDIDATE_CITIES: Record<string, string[]> = {
  'chicken biryani for two': ['Bengaluru', 'Delhi', 'Pune'],
  'order 10 paneer biryanis for the office': ['Pune'],
  'a dessert under 150': ['Mumbai', 'Hyderabad', 'Chennai'],
};

export function hasCandidatesForIntent(intent: {
  id?: number;
  text: string;
  profile: { city: string };
}): boolean {
  const cities = NO_CANDIDATE_CITIES[intent.text.trim().toLowerCase()];
  if (!cities) return true;
  return !cities.includes(intent.profile.city);
}
