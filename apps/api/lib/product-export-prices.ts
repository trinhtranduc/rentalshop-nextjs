/**
 * #1784 Price columns of the products file (GET /api/products/export): every price type a product has, not only the
 * default price that `rentPrice` copies. Pure, so the route test and this file's test share one source.
 */

export interface ExportPricingOption {
  type?: string | null;
  price?: number | null;
  isDefault?: boolean | null;
  isActive?: boolean | null;
  blockTiers?: unknown;
  blockStartDay?: number | null;
  blockExtraMode?: string | null;
  blockExtraPrice?: number | null;
}

export interface ExportPriceProduct {
  rentPrice?: number | null;
  salePrice?: number | null;
  costPrice?: number | null;
  pricingType?: string | null;
  category?: { name?: string | null } | null;
  pricingOptions?: ExportPricingOption[] | null;
}

export interface ExportPrices {
  category: string;
  perRental: number | null;
  perDay: number | null;
  dayBlock: string;
  defaultPricing: string;
  salePrice: number | null;
  /** null when the caller may not see it (no `products.manage`) */
  costPrice: number | null;
}

const PRICING_LABEL: Record<string, string> = {
  FIXED: 'Per rental',
  DAILY: 'Per day',
  BLOCK: 'Day block',
  HOURLY: 'Per hour',
};

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const numberOrNull = (n: unknown): number | null => (isNumber(n) ? n : null);

/** Whole amounts without decimals (VND), others with two (USD) */
function money(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * A day-block table as one cell: `1 day: 80000; 2 days: 100000; 3 days: 120000; +20000 per extra day`.
 * `blockTiers[i]` is the all-in price of `startDay + i` days, and fewer days than `startDay` cost the first tier
 * (`packages/utils/src/core/block-pricing.ts`), so a start day N > 1 writes the first entry as `1-N days`.
 */
export function dayBlockText(option: ExportPricingOption): string {
  const tiers = (Array.isArray(option.blockTiers) ? option.blockTiers : []).map(Number).filter(isNumber);
  if (tiers.length === 0) return '';
  const start = isNumber(option.blockStartDay) && option.blockStartDay > 1 ? Math.floor(option.blockStartDay) : 1;
  const parts = tiers.map((price, i) => {
    const day = start + i;
    const days = i === 0 && start > 1 ? `1-${start} days` : `${day} ${day === 1 ? 'day' : 'days'}`;
    return `${days}: ${money(price)}`;
  });
  if ((option.blockExtraMode ?? 'EXTRA_PER_DAY') === 'HOLD_LAST') parts.push('same price after');
  else if (isNumber(option.blockExtraPrice)) parts.push(`+${money(option.blockExtraPrice)} per extra day`);
  return parts.join('; ');
}

/**
 * The price cells of one product. With pricing options each type has its own cell; an old product without options
 * has only `rentPrice`, placed by `pricingType` (missing = FIXED, as `product-branch-rules.ts` reads it).
 */
export function exportPrices(product: ExportPriceProduct, canViewCostPrice: boolean): ExportPrices {
  const options = (product.pricingOptions ?? []).filter((o) => o && o.isActive !== false);
  let perRental: number | null = null;
  let perDay: number | null = null;
  let dayBlock = '';
  let defaultType: string;

  if (options.length > 0) {
    const ofType = (type: string) => options.find((o) => o.type === type);
    perRental = numberOrNull(ofType('FIXED')?.price);
    perDay = numberOrNull(ofType('DAILY')?.price);
    const block = ofType('BLOCK');
    dayBlock = block ? dayBlockText(block) : '';
    defaultType = String((options.find((o) => o.isDefault) ?? options[0]).type ?? '');
  } else {
    defaultType = product.pricingType ?? 'FIXED';
    if (defaultType === 'DAILY') perDay = numberOrNull(product.rentPrice);
    else if (defaultType === 'FIXED') perRental = numberOrNull(product.rentPrice);
  }

  return {
    category: product.category?.name ?? '',
    perRental,
    perDay,
    dayBlock,
    defaultPricing: PRICING_LABEL[defaultType] ?? '',
    salePrice: numberOrNull(product.salePrice),
    costPrice: canViewCostPrice ? numberOrNull(product.costPrice) : null,
  };
}
