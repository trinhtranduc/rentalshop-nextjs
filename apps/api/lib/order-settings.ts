/**
 * Shop-level order switches in `Merchant.settings.orders`, no migration. Anything that is not literally `true` is off.
 * - #1698 `allowPastDates` "Cho chọn ngày quá khứ khi tạo đơn": off = the #1684 rule stays on.
 * - #1706 `showFullPhone` "Hiện đủ số điện thoại ở danh sách đơn": off = app order rows show the masked phone (09xxxx099).
 * Import-light on purpose: unit tests do not need the utils barrel.
 */

export interface OrderSettings {
  allowPastDates: boolean;
  showFullPhone: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The order settings of a `Merchant.settings` value. */
export function readOrderSettings(settings: unknown): OrderSettings {
  const orders = asRecord(asRecord(settings).orders);
  return { allowPastDates: orders.allowPastDates === true, showFullPhone: orders.showFullPhone === true };
}

/**
 * `Merchant.settings` with the given `orders` keys written. A key that is not given keeps its stored value (an installed
 * app saves `{ allowPastDates }` only, #1706); every other key (payment, blockPricing, ...) is kept.
 */
export function mergeOrderSettings(settings: unknown, next: Partial<OrderSettings>): Record<string, unknown> {
  const base = asRecord(settings);
  const written: Partial<OrderSettings> = {};
  if (typeof next.allowPastDates === 'boolean') written.allowPastDates = next.allowPastDates;
  if (typeof next.showFullPhone === 'boolean') written.showFullPhone = next.showFullPhone;
  return { ...base, orders: { ...asRecord(base.orders), ...written } };
}
