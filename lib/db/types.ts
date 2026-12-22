import type { StatusEvent } from '../commerce/simulator';

export type { StatusEvent };

export type OrderItemSnapshot = {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  vegType: string;
  allergens: string[];
};
