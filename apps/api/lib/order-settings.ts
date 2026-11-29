/**
 * #1698 "Cho chọn ngày quá khứ khi tạo đơn": a shop-level switch in `Merchant.settings.orders`, no migration.
 * Missing = false (the #1684 rule stays on). Import-light on purpose: unit tests do not need the utils barrel.
 */

export interface OrderSettings {
  allowPastDates: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The order settings of a `Merchant.settings` value; anything that is not literally `true` is off. */
export function readOrderSettings(settings: unknown): OrderSettings {
  return { allowPastDates: asRecord(asRecord(settings).orders).allowPastDates === true };
}

/** `Merchant.settings` with `orders` replaced; every other key (payment, blockPricing, ...) and other `orders` keys are kept. */
export function mergeOrderSettings(settings: unknown, next: OrderSettings): Record<string, unknown> {
  const base = asRecord(settings);
  return { ...base, orders: { ...asRecord(base.orders), allowPastDates: next.allowPastDates } };
}
