import { z } from 'zod';
import { CITIES } from './config';
import type { SearchParams } from './commerce/search';
import { parseBody } from './http';

const boolParam = z.enum(['true', 'false']).transform((v) => v === 'true');

const searchQuerySchema = z.object({
  city: z.enum(CITIES).optional(),
  cuisine: z.string().min(1).optional(),
  query: z.string().min(1).optional(),
  veg: boolParam.optional(),
  max_price: z.coerce.number().int().positive().optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  max_eta_minutes: z.coerce.number().int().positive().optional(),
  open_now: boolParam.optional(),
  sort: z.enum(['rating', 'eta', 'price']).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

export function parseSearchQuery(params: URLSearchParams): SearchParams {
  const raw: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    if (v !== '') raw[k] = v;
  }
  return parseBody(searchQuerySchema, raw);
}
