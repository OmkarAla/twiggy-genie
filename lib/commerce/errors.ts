export const ERR = {
  DISH_NOT_FOUND: 'DISH_NOT_FOUND',
  RESTAURANT_NOT_FOUND: 'RESTAURANT_NOT_FOUND',
  CART_ITEM_NOT_FOUND: 'CART_ITEM_NOT_FOUND',
  INVALID_QUANTITY: 'INVALID_QUANTITY',
  RESTAURANT_CLOSED: 'RESTAURANT_CLOSED',
  DIET_VIOLATION: 'DIET_VIOLATION',
  ALLERGEN_CONFLICT: 'ALLERGEN_CONFLICT',
  CART_RESTAURANT_MISMATCH: 'CART_RESTAURANT_MISMATCH',
  CART_EMPTY: 'CART_EMPTY',
  CONFIRMATION_NOT_FOUND: 'CONFIRMATION_NOT_FOUND',
  CONFIRMATION_USED: 'CONFIRMATION_USED',
  CONFIRMATION_EXPIRED: 'CONFIRMATION_EXPIRED',
  CART_CHANGED: 'CART_CHANGED',
  HIGH_VALUE_CONFIRMATION_REQUIRED: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
  ORDER_NOT_FOUND: 'ORDER_NOT_FOUND',
  CANNOT_CANCEL: 'CANNOT_CANCEL',
  INVALID_INPUT: 'INVALID_INPUT',
  UNAUTHORIZED: 'UNAUTHORIZED',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  GROUP_NOT_FOUND: 'GROUP_NOT_FOUND',
  GROUP_CLOSED: 'GROUP_CLOSED',
  NOT_A_MEMBER: 'NOT_A_MEMBER',
  FORBIDDEN: 'FORBIDDEN',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERR)[keyof typeof ERR];

export class CommerceError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'CommerceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function errorPayload(e: CommerceError): {
  ok: false;
  error: { code: string; message: string } & Record<string, unknown>;
} {
  return { ok: false, error: { code: e.code, message: e.message, ...(e.details ?? {}) } };
}
