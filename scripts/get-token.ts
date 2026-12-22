import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });
config({ quiet: true });

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const baseUrl = (arg('base-url') ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const allergens = (arg('allergens', '') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const budget = arg('budget');

const body = {
  diet: arg('diet', 'veg'),
  city: arg('city', 'Bengaluru'),
  allergens,
  ...(budget ? { budget: Number(budget) } : {}),
};

const res = await fetch(`${baseUrl}/api/eval/token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const json = (await res.json()) as { token?: string; error?: { message?: string } };
if (!res.ok || !json.token) {
  console.error('Could not create a test token:', JSON.stringify(json));
  process.exit(1);
}
// Token goes to stdout so it can be captured: TOKEN=$(npm run -s get-token -- --diet veg)
console.log(json.token);
process.exit(0);
