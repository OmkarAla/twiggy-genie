import { createHash } from 'node:crypto';

export type CartHashInput = {
  userId: string;
  restaurantId: string;
  addressText: string;
  items: { dishId: string; quantity: number; unitPrice: number }[];
};

export function computeCartHash(input: CartHashInput): string {
  const itemsPart = [...input.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}:${i.unitPrice}`)
    .join(',');
  const total = input.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const canonical = `${input.userId}|${input.restaurantId}|${input.addressText}|${itemsPart}|${total}`;
  return createHash('sha256').update(canonical).digest('hex');
}
