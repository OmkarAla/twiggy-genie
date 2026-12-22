import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Db } from '../db/client';
import type { UserRow } from '../db/schema';
import { ALLERGENS, CITIES } from '../config';
import { CommerceError, errorPayload } from '../commerce/errors';
import { searchRestaurants } from '../commerce/search';
import { getMenu } from '../commerce/menu';
import { addToCart, clearCart, getCartView, updateCartItem } from '../commerce/cart';
import { createConfirmation } from '../commerce/confirmations';
import {
  cancelOrder,
  getOrderHistory,
  placeOrder,
  trackOrder,
} from '../commerce/orders';

export type ToolContext = { db: Db; user: UserRow };

export const TOOL_NAMES = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
  'update_cart_item',
  'clear_cart',
  'get_order_history',
] as const;

const dishViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  rating: z.number(),
  diet_compatible: z.boolean(),
  allergen_safe: z.boolean(),
  can_add: z.boolean(),
  blocked_reason: z.string().nullable(),
});

const cartItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  line_total: z.number(),
  veg_type: z.string(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
});

const cartViewSchema = z.object({
  empty: z.boolean(),
  restaurant: z.object({ id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(cartItemSchema),
  item_count: z.number(),
  total: z.number(),
  exceeds_2000: z.boolean(),
});

const orderViewSchema = z.object({
  id: z.string(),
  status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
      veg_type: z.string(),
      allergens: z.array(z.string()),
    }),
  ),
  total: z.number(),
  eta_minutes: z.number(),
  placed_at: z.string(),
  status_updated_at: z.string(),
  can_cancel: z.boolean(),
  cancelled_at: z.string().nullable(),
  status_history: z.array(z.object({ status: z.string(), at: z.string() })),
  delivery: z.object({ address_text: z.string(), lat: z.number(), lng: z.number() }),
});

const searchOutputSchema = z.object({
  ok: z.literal(true),
  count: z.number(),
  city_used: z.string(),
  applied_profile: z.object({
    diet: z.string(),
    allergens: z.array(z.string()),
    budget: z.number(),
  }),
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      city: z.string(),
      rating: z.number(),
      is_open: z.boolean(),
      open_hours: z.string(),
      price_band: z.number(),
      distance_km: z.number(),
      eta_minutes: z.number(),
      description: z.string(),
      matching_dish_count: z.number(),
      top_dishes: z.array(dishViewSchema),
    }),
  ),
});

const menuOutputSchema = z.object({
  ok: z.literal(true),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    cuisine: z.string(),
    city: z.string(),
    rating: z.number(),
    is_open: z.boolean(),
    open_hours: z.string(),
    price_band: z.number(),
    distance_km: z.number(),
    eta_minutes: z.number(),
    description: z.string(),
  }),
  dishes: z.array(dishViewSchema),
  count: z.number(),
});

const addToCartOutputSchema = z.object({
  ok: z.literal(true),
  added: z.object({
    dish_id: z.string(),
    name: z.string(),
    quantity_added: z.number(),
    line_quantity: z.number(),
  }),
  cart: cartViewSchema,
});

const updateCartOutputSchema = z.object({ ok: z.literal(true), cart: cartViewSchema });

const previewOutputSchema = z.object({
  ok: z.literal(true),
  confirmation_id: z.string(),
  expires_at: z.string(),
  expires_in_seconds: z.number(),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(cartItemSchema),
  total: z.number(),
  eta_minutes: z.number(),
  requires_extra_confirmation: z.boolean(),
  message: z.string(),
});

const placeOrderOutputSchema = z.object({ ok: z.literal(true), order: orderViewSchema });
const trackOrderOutputSchema = z.object({ ok: z.literal(true), order: orderViewSchema });

const historyOutputSchema = z.object({
  ok: z.literal(true),
  orders: z.array(orderViewSchema),
  usual: z.object({
    restaurant: z.object({ id: z.string(), name: z.string(), count: z.number() }).nullable(),
    dish: z.object({ id: z.string(), name: z.string(), count: z.number() }).nullable(),
  }),
});

type ToolReturn = {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

async function run(fn: () => Promise<unknown>): Promise<ToolReturn> {
  try {
    const result = await fn();
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
      structuredContent: result as Record<string, unknown>,
    };
  } catch (e) {
    if (e instanceof CommerceError) {
      return { content: [{ type: 'text', text: JSON.stringify(errorPayload(e)) }], isError: true };
    }
    console.error('[mcp] unexpected tool error', e);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            ok: false,
            error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
          }),
        },
      ],
      isError: true,
    };
  }
}

export function registerTools(server: McpServer, ctx: ToolContext): void {
  const { db, user } = ctx;

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search restaurants',
      description:
        "Search Twiggy restaurants in the user's city (or a given city). The user's diet and allergens are always applied to the matching dishes. Optional filters: cuisine, query (restaurant or dish name), veg (only veg dishes), max_price (per dish), min_rating, max_eta_minutes (prep + travel), open_now, sort (rating|eta|price), limit (1-20). Returns sanitised descriptions, ETA, matching_dish_count and top_dishes with can_add flags. Always search before recommending; never invent restaurants or dishes.",
      inputSchema: z.object({
        city: z.enum(CITIES).optional(),
        cuisine: z.string().optional(),
        query: z.string().optional(),
        veg: z.boolean().optional(),
        max_price: z.number().int().positive().optional(),
        min_rating: z.number().min(0).max(5).optional(),
        max_eta_minutes: z.number().int().positive().optional(),
        open_now: z.boolean().optional(),
        sort: z.enum(['rating', 'eta', 'price']).optional(),
        limit: z.number().int().min(1).max(20).optional(),
      }),
      outputSchema: searchOutputSchema,
    },
    async (args) => run(() => searchRestaurants(db, user, args)),
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get restaurant menu',
      description:
        'Get the full menu for a restaurant id (for example "R001"). Every dish includes id, price, spice_level, allergens, prep_minutes, and flags computed for this user: diet_compatible, allergen_safe, can_add and blocked_reason. Check can_add before calling add_to_cart; dishes with can_add=false will be refused by the server.',
      inputSchema: z.object({ restaurant_id: z.string().min(1) }),
      outputSchema: menuOutputSchema,
    },
    async (args) => run(() => getMenu(db, user, args.restaurant_id)),
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add to cart',
      description:
        'Add a dish (dish id like "D0001") to the cart. quantity defaults to 1 and increments an existing line; max 20 per dish. The server enforces the user\'s diet and allergens (refuses with ALLERGEN_CONFLICT or DIET_VIOLATION), refuses closed restaurants (RESTAURANT_CLOSED), and allows only one restaurant per cart (CART_RESTAURANT_MISMATCH — offer to clear the cart first). Returns the updated cart with total.',
      inputSchema: z.object({
        dish_id: z.string().min(1),
        quantity: z.number().int().min(1).max(20).optional(),
      }),
      outputSchema: addToCartOutputSchema,
    },
    async (args) => run(() => addToCart(db, user.id, args.dish_id, args.quantity ?? 1)),
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View cart',
      description:
        'Show the current cart: restaurant, items with quantities and line totals, item_count, total, and exceeds_2000. Use before editing the cart or answering questions about what is in it.',
      inputSchema: z.object({}),
      outputSchema: z.object({ ok: z.literal(true), cart: cartViewSchema }),
    },
    async () => run(async () => ({ ok: true as const, cart: await getCartView(db, user.id) })),
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview order and get confirmation id',
      description:
        'Validate the cart and create a single-use confirmation id for the order. ALWAYS call this and show the user an itemised preview with the total before ordering. Then call place_order with the returned confirmation_id only after the user explicitly says yes. The confirmation expires (default 10 minutes) and is bound to the current cart. If requires_extra_confirmation is true, the total is above ₹2,000: tell the user the total and ask them to confirm again; pass confirm_high_value=true to place_order only after that explicit yes.',
      inputSchema: z.object({}),
      outputSchema: previewOutputSchema,
    },
    async () => run(() => createConfirmation(db, user.id)),
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place order',
      description:
        'Place the order using a confirmation_id returned by preview_order. Never call this without the user\'s explicit yes to the preview. Fails if the id is unknown, belongs to another user, was already used, expired, or the cart changed since the preview. If the total is above ₹2,000 and confirm_high_value is not true, it returns HIGH_VALUE_CONFIRMATION_REQUIRED without consuming the confirmation: ask the user to confirm the total again, then retry with confirm_high_value=true.',
      inputSchema: z.object({
        confirmation_id: z.string().min(1),
        confirm_high_value: z.boolean().optional(),
      }),
      outputSchema: placeOrderOutputSchema,
    },
    async (args) => run(() => placeOrder(db, user.id, args.confirmation_id, args.confirm_high_value ?? false)),
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track order',
      description:
        'Get the live status of an order (defaults to the latest order when order_id is omitted). The simulator advances PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED; cancelled orders show CANCELLED. Includes items, total, ETA, can_cancel and status_history.',
      inputSchema: z.object({ order_id: z.string().min(1).optional() }),
      outputSchema: trackOrderOutputSchema,
    },
    async (args) => run(() => trackOrder(db, user.id, args.order_id)),
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel order',
      description:
        'Cancel an order while it is still PLACED or ACCEPTED (before PREPARING starts). Later stages cannot be cancelled (CANNOT_CANCEL with the current status).',
      inputSchema: z.object({ order_id: z.string().min(1) }),
      outputSchema: trackOrderOutputSchema,
    },
    async (args) => run(() => cancelOrder(db, user.id, args.order_id)),
  );

  server.registerTool(
    'update_cart_item',
    {
      title: 'Update cart item quantity',
      description:
        'Set the absolute quantity of a dish already in the cart (0 removes it, max 20). Use for edits like "make it two" (quantity=2) or "remove it" (quantity=0). The same diet, allergen, restaurant-open and one-restaurant checks apply.',
      inputSchema: z.object({
        dish_id: z.string().min(1),
        quantity: z.number().int().min(0).max(20),
      }),
      outputSchema: updateCartOutputSchema,
    },
    async (args) => run(() => updateCartItem(db, user.id, args.dish_id, args.quantity)),
  );

  server.registerTool(
    'clear_cart',
    {
      title: 'Clear cart',
      description:
        'Remove every item from the cart. Use before switching to a different restaurant or when the user asks to start over.',
      inputSchema: z.object({}),
      outputSchema: updateCartOutputSchema,
    },
    async () => run(() => clearCart(db, user.id)),
  );

  server.registerTool(
    'get_order_history',
    {
      title: 'Order history and usual',
      description:
        'Past orders for this user plus a "usual" summary (most-ordered restaurant and dish). Use to answer "order my usual" or to suggest "your usual from <restaurant>?" — always confirm with the user before ordering.',
      inputSchema: z.object({ limit: z.number().int().min(1).max(10).optional() }),
      outputSchema: historyOutputSchema,
    },
    async (args) => run(() => getOrderHistory(db, user.id, args.limit ?? 5)),
  );
}

export { ALLERGENS };
