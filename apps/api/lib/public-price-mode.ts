/**
 * `Merchant.settings.publicPriceMode` (#1710) "Cách tính giá" of the public shop page, chosen under
 * "Hiện giá trên trang shop": `'FIXED'` = one price per rental; `'DAILY'` = the customer picks the number of days,
 * per-day price × days; `'BLOCK'` = the customer picks the number of days and the price comes from the product's
 * day-block table (a per-day-only product: per day × days).
 * Missing or anything else = not chosen: the public page stays as it was before #1710. Only the shop owner (or ADMIN)
 * changes it; every role reads it from GET /api/users/profile.
 */
export type PublicPriceMode = 'FIXED' | 'DAILY' | 'BLOCK';

export function isPublicPriceMode(value: unknown): value is PublicPriceMode {
  return value === 'FIXED' || value === 'DAILY' || value === 'BLOCK';
}

export function readPublicPriceMode(settings: unknown): PublicPriceMode | null {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  const mode = (settings as { publicPriceMode?: unknown }).publicPriceMode;
  return isPublicPriceMode(mode) ? mode : null;
}
