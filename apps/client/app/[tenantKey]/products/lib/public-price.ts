/**
 * #1710 "Cách tính giá" of the public shop page, chosen by the shop owner under "Hiện giá trên trang shop":
 * - `FIXED` (Theo lần): one price per rental; a product without one shows "Liên hệ".
 * - `DAILY` (Theo ngày): per-day price × days; a product without a per-day price shows "Liên hệ" (a block table
 *   does not count).
 * - `BLOCK` (Theo block ngày): the price comes from the product's day-block table (`calculateBlockRentDetail`, the rule order creation uses), or per day × days for a per-day-only product;
 *   a product with neither shows "Liên hệ".
 * - `null` (not chosen): the page shows prices as before #1710 (`productPriceLines`).
 * #1718: the days are the ones the customer picks on the booking calendar (both ends counted); no stepper.
 * Also the "Trang shop đang hiện: …" line of the shop-side product detail. Pure; tested in tests/web-public-price.test.ts.
 */
import { calculateBlockRentDetail, isValidBlockTable, type BlockExtraMode } from '@rentalshop/utils';

export type PublicPriceMode = 'FIXED' | 'DAILY' | 'BLOCK';

export interface PriceOptionSource {
  type?: string | null;
  price?: number | string | null;
  isActive?: boolean | null;
  blockTiers?: unknown;
  blockStartDay?: number | null;
  blockExtraMode?: string | null;
  blockExtraPrice?: number | string | null;
}

export interface PriceKindsSource {
  rentPrice?: number | string | null;
  pricingType?: string | null;
  pricingOptions?: PriceOptionSource[] | null;
}

export interface BlockTable {
  tiers: number[];
  startDay: number;
  extraMode: BlockExtraMode;
  extraPrice: number | null;
}

export interface PriceKinds {
  /** "Thuê theo lần" price, null = none */
  perRental: number | null;
  /** "Thuê theo ngày" price, null = none */
  perDay: number | null;
  /** The day-block table, null = none or invalid */
  block: BlockTable | null;
}

/** What the public page sells a product by */
export type PublicPrice =
  | { kind: 'contact' }
  | { kind: 'once'; amount: number }
  | { kind: 'block'; from: number; table: BlockTable }
  | { kind: 'daily'; perDay: number };

export interface DaysPrice {
  /** Price of one unit for `days` days */
  amount: number;
  days: number;
  /** Block past the table: the last tier's day and price, and the extra days charged on top */
  baseDays: number | null;
  basePrice: number | null;
  extraDays: number;
  extraPrice: number | null;
}

/** #1718 card before dates: the first tier big, the other tiers, then what happens past the table */
export interface BlockSummary {
  first: { days: number; price: number };
  more: { days: number; price: number }[];
  extra: { kind: 'perDay'; price: number } | { kind: 'hold'; days: number; price: number } | null;
}

export function publicPriceModeOf(value: unknown): PublicPriceMode | null {
  return value === 'FIXED' || value === 'DAILY' || value === 'BLOCK' ? value : null;
}

const money = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const n = typeof value === 'string' ? Number(value) : (value as number);
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const positive = (value: unknown): number | null => {
  const n = money(value);
  return n != null && n > 0 ? n : null;
};
const typeOf = (option: PriceOptionSource) => String(option.type || '').toUpperCase();

/** Every price kind the product has (active options; a product without options reads its legacy rentPrice) */
export function priceKinds(product: PriceKindsSource): PriceKinds {
  const options = (product.pricingOptions ?? []).filter((o) => o && o.isActive !== false);
  const optionPrice = (type: string) => positive(options.find((o) => typeOf(o) === type)?.price);
  let perRental = optionPrice('FIXED');
  let perDay = optionPrice('DAILY');
  if (options.length === 0) {
    const rent = positive(product.rentPrice);
    if (String(product.pricingType || '').toUpperCase() === 'DAILY') perDay = rent;
    else perRental = rent;
  }
  let block: BlockTable | null = null;
  const blockOption = options.find((o) => typeOf(o) === 'BLOCK');
  if (blockOption && Array.isArray(blockOption.blockTiers)) {
    const tiers = (blockOption.blockTiers as unknown[]).map(money);
    const table = {
      tiers: tiers as number[],
      startDay: blockOption.blockStartDay ?? 1,
      extraMode: (blockOption.blockExtraMode ?? 'EXTRA_PER_DAY') as BlockExtraMode,
      extraPrice: money(blockOption.blockExtraPrice),
    };
    if (tiers.every((t) => t != null) && isValidBlockTable(table)) block = table;
  }
  return { perRental, perDay, block };
}

/** What the page shows for the product in `mode`; null = mode not chosen (the page as before) */
export function publicPriceFor(product: PriceKindsSource, mode: PublicPriceMode | null): PublicPrice | null {
  if (mode == null) return null;
  const kinds = priceKinds(product);
  if (mode === 'FIXED') return kinds.perRental != null ? { kind: 'once', amount: kinds.perRental } : { kind: 'contact' };
  if (mode === 'DAILY') return kinds.perDay != null ? { kind: 'daily', perDay: kinds.perDay } : { kind: 'contact' };
  if (kinds.block) return { kind: 'block', from: kinds.block.tiers[0], table: kinds.block };
  if (kinds.perDay != null) return { kind: 'daily', perDay: kinds.perDay };
  return { kind: 'contact' };
}

/** Whether the detail sheet shows the price card (only when the price depends on the days) */
export function dependsOnDays(price: PublicPrice | null): price is Extract<PublicPrice, { kind: 'block' | 'daily' }> {
  return price?.kind === 'block' || price?.kind === 'daily';
}

/** `tiers[i]` is the price of `startDay + i` days; fewer days than `startDay` cost the first tier */
export function blockSummary(table: BlockTable): BlockSummary {
  const rows = table.tiers.map((price, i) => ({ days: table.startDay + i, price }));
  const last = rows[rows.length - 1];
  const extra =
    table.extraMode === 'HOLD_LAST'
      ? { kind: 'hold' as const, days: last.days, price: last.price }
      : table.extraPrice != null
        ? { kind: 'perDay' as const, price: table.extraPrice }
        : null;
  return { first: rows[0], more: rows.slice(1), extra };
}

/**
 * #1718 what a booking is priced by: the mode price; for a shop without a mode, its old main price (per day → daily,
 * per rental → once, as the picker estimated before); "Liên hệ" when prices are hidden or missing.
 */
export function bookingPrice(
  modePrice: PublicPrice | null,
  main: { amount: number; unit: 'rent' | 'day' } | null | undefined,
  showPrices: boolean
): PublicPrice {
  if (!showPrices) return { kind: 'contact' };
  if (modePrice) return modePrice;
  if (!main) return { kind: 'contact' };
  return main.unit === 'day' ? { kind: 'daily', perDay: main.amount } : { kind: 'once', amount: main.amount };
}

/** Price of one unit for `days` days; null for "Liên hệ" */
export function priceForDays(price: PublicPrice, days: number, minorUnit = 1): DaysPrice | null {
  const d = Math.max(1, Math.floor(Number(days) || 1));
  switch (price.kind) {
    case 'contact':
      return null;
    case 'once':
      return { amount: price.amount, days: d, baseDays: null, basePrice: null, extraDays: 0, extraPrice: null };
    case 'daily':
      return { amount: price.perDay * d, days: d, baseDays: null, basePrice: null, extraDays: 0, extraPrice: null };
    case 'block': {
      const t = price.table;
      const detail = calculateBlockRentDetail(t.tiers, t.startDay, t.extraMode, t.extraPrice, d, minorUnit);
      return {
        amount: detail.total,
        days: d,
        baseDays: detail.extraDays > 0 ? detail.lastTierDay : null,
        basePrice: detail.extraDays > 0 ? detail.basePrice : null,
        extraDays: detail.extraDays,
        extraPrice: detail.extraDays > 0 ? t.extraPrice ?? 0 : null,
      };
    }
  }
}

/** Online booking "Tạm tính" for a mode that is chosen: one unit for `days` days × quantity; null = no estimate */
export function estimateFor(price: PublicPrice, days: number, quantity: number, minorUnit = 1): number | null {
  const one = priceForDays(price, days, minorUnit);
  return one == null ? null : one.amount * Math.max(1, Math.floor(quantity || 1));
}

/** "Trang shop đang hiện: …" on the shop-side product detail; null = no line (mode not chosen) */
export type ShopPageStatus =
  | { tone: 'warn'; shows: 'contact'; reason: 'pricesOff' | 'noFixed' | 'noDaily' | 'noBlock' }
  | { tone: 'ok'; shows: 'once'; amount: number }
  | { tone: 'ok'; shows: 'block'; from: number }
  | { tone: 'ok'; shows: 'daily'; perDay: number };

export function shopPageStatus(
  product: PriceKindsSource,
  showPublicPrice: boolean,
  mode: PublicPriceMode | null
): ShopPageStatus | null {
  if (!showPublicPrice) return { tone: 'warn', shows: 'contact', reason: 'pricesOff' };
  const price = publicPriceFor(product, mode);
  if (price == null) return null;
  switch (price.kind) {
    case 'contact':
      return { tone: 'warn', shows: 'contact', reason: mode === 'FIXED' ? 'noFixed' : mode === 'DAILY' ? 'noDaily' : 'noBlock' };
    case 'once':
      return { tone: 'ok', shows: 'once', amount: price.amount };
    case 'block':
      return { tone: 'ok', shows: 'block', from: price.from };
    case 'daily':
      return { tone: 'ok', shows: 'daily', perDay: price.perDay };
  }
}
