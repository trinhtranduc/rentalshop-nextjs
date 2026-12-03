/**
 * #1722 money of the rental cart ("Giỏ thuê"): one line = one product × its quantity for the cart's days, by the rule the
 * item was added with (#1710 mode price, else the old main price per day / per rental). Pure; tests/web-booking-cart.test.ts.
 */
import { estimateFor, priceForDays, type PublicPrice } from './public-price';
import type { RequestItem } from './booking';

/** What an item is priced by: its mode price, else its main price (per day → daily, per rental → once), else contact */
export function itemPrice(item: RequestItem): PublicPrice {
  if (item.price) return item.price;
  if (item.unitPrice == null) return { kind: 'contact' };
  return item.perDay ? { kind: 'daily', perDay: item.unitPrice } : { kind: 'once', amount: item.unitPrice };
}

/** One unit for `days`; null = "Liên hệ" */
export function itemUnitForDays(item: RequestItem, days: number, minorUnit = 1): number | null {
  return priceForDays(itemPrice(item), days, minorUnit)?.amount ?? null;
}

/** The line: one unit for `days` × quantity; null = "Liên hệ" */
export function lineEstimate(item: RequestItem, days: number, minorUnit = 1): number | null {
  return estimateFor(itemPrice(item), days, item.quantity, minorUnit);
}

/** "Tạm tính": the sum of the lines, or null when a line has no price */
export function cartEstimate(items: RequestItem[], days: number, minorUnit = 1): number | null {
  let total = 0;
  for (const item of items) {
    const line = lineEstimate(item, days, minorUnit);
    if (line == null) return null;
    total += line;
  }
  return total;
}
