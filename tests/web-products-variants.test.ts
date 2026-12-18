/**
 * #1305 child products (loại) on the web: list rows grouped by main product, flag off = no change.
 * Pure modules; runs under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it } from '@jest/globals';
import {
  buildRow,
  expandPickedIds,
  lowestPrices,
  rowProductIds,
  sumStock,
  toApiFilters,
  parseListQuery,
  type ProductLike,
} from '../apps/client/app/products/list/list-model';

const row = (id: number, variantName: string, extra: Partial<ProductLike> = {}): ProductLike => ({
  id,
  name: `Áo dài đỏ · ${variantName}`,
  barcode: `89300${id}`,
  variantName,
  groupId: 7,
  rentPrice: 300000,
  pricingType: 'FIXED',
  salePrice: 0,
  totalStock: 3,
  renting: 1,
  available: 2,
  images: ['https://x.test/a.jpg'],
  category: { id: 1, name: 'Áo dài' },
  ...extra,
});

const mainRow = (variants: ProductLike[]): ProductLike => ({
  ...variants[0],
  group: { id: 7, name: 'Áo dài đỏ', variants },
});

describe('list rows of main products (#1305)', () => {
  const s = row(11, 'S', { totalStock: 2, available: 2, renting: 0 });
  const m = row(12, 'M', { totalStock: 3, available: 1, renting: 2 });
  const l = row(13, 'L', { totalStock: 1, available: 0, renting: 1 });

  it('a main product is one row: the main name, its loại under it, stock added up', () => {
    const r = buildRow(mainRow([s, m, l]));
    expect(r.id).toBe(11);
    expect(r.name).toBe('Áo dài đỏ');
    expect(r.code).toBe('');
    expect(r.group?.count).toBe(3);
    expect(r.group?.id).toBe(7);
    expect(r.group?.variants.map((v) => v.variantName)).toEqual(['S', 'M', 'L']);
    expect(r.stock).toEqual({ total: 6, available: 3, renting: 3, out: false });
    expect(r.image).toBe('https://x.test/a.jpg');
  });

  it('the sum of the quantities of the loại is the main quantity', () => {
    const r = buildRow(mainRow([s, m, l]));
    expect(r.group!.variants.reduce((n, v) => n + v.stock.total, 0)).toBe(r.stock.total);
    expect(sumStock([{ total: 2, available: 0, renting: 2, out: true }, { total: 1, available: 0, renting: 1, out: true }]).out).toBe(true);
  });

  it('a plain product is a row exactly as before (no group, no new keys)', () => {
    const plain: ProductLike = { id: 5, name: 'Mũ', barcode: '123', rentPrice: 50000, pricingType: 'FIXED', totalStock: 4, available: 4, renting: 0 };
    const r = buildRow(plain);
    expect(r.group).toBeUndefined();
    expect(r.priceFrom).toBeUndefined();
    expect(Object.keys(r).sort()).toEqual(['branches', 'category', 'code', 'id', 'image', 'name', 'otherAvailable', 'prices', 'stock']);
  });

  it('a loại row of the ungrouped list (flag off) is a plain row with its full name', () => {
    const r = buildRow(m);
    expect(r.group).toBeUndefined();
    expect(r.name).toBe('Áo dài đỏ · M');
  });

  it('the shared price shows once; different prices show the lowest with "từ"', () => {
    const same = buildRow(mainRow([s, m]));
    expect(same.prices.once).toBe(300000);
    expect(same.priceFrom).toEqual({ once: false, day: false, sale: false, block: false });
    const own = row(14, 'XL', { rentPrice: 350000, ownPrice: true });
    const diff = buildRow(mainRow([s, m, own]));
    expect(diff.prices.once).toBe(300000);
    expect(diff.priceFrom?.once).toBe(true);
    const cheap = row(15, 'XS', { rentPrice: 250000, ownPrice: true });
    expect(buildRow(mainRow([s, cheap])).prices.once).toBe(250000);
  });

  it('lowestPrices: a kind only some loại have is "từ" too', () => {
    const base = { once: null, day: null, hour: null, block: null, sale: null };
    const r = lowestPrices([{ ...base, once: 100, sale: 500 }, { ...base, once: 100 }]);
    expect(r.prices.once).toBe(100);
    expect(r.from.once).toBe(false);
    expect(r.prices.sale).toBe(500);
    expect(r.from.sale).toBe(true);
  });

  it('branch columns: the loại cells are added per branch', () => {
    const a = row(11, 'S', { outletStock: [{ stock: 2, renting: 0, available: 2, isListed: true, outlet: { id: 1 } }, { stock: 1, renting: 0, available: 1, isListed: false, outlet: { id: 2 } }] });
    const b = row(12, 'M', { outletStock: [{ stock: 3, renting: 1, available: 2, isListed: true, outlet: { id: 1 } }, { stock: 0, renting: 0, available: 0, isListed: false, outlet: { id: 2 } }] });
    const cols = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
    const r = buildRow(mainRow([a, b]), undefined, cols);
    expect(r.branches).toEqual([
      { outletId: 1, listed: true, total: 5, available: 4, out: false },
      { outletId: 2, listed: false, total: 1, available: 1, out: false },
    ]);
  });

  it('a picked main product brings every loại (export, delete, labels)', () => {
    const r = buildRow(mainRow([s, m, l]));
    expect(rowProductIds(r)).toEqual([11, 12, 13]);
    expect(rowProductIds(buildRow(row(40, 'x', { groupId: null })))).toEqual([40]);
    const known = new Map([[11, [11, 12, 13]]]);
    expect(expandPickedIds([11, 99], known)).toEqual([11, 12, 13, 99]);
    expect(expandPickedIds([11, 12], new Map([[11, [11, 12]]]))).toEqual([11, 12]);
  });
});

describe('list query and the flag (#1305)', () => {
  const query = parseListQuery(() => null);
  it('flag off: the call is exactly as before (no grouped)', () => {
    expect(toApiFilters(query)).not.toHaveProperty('grouped');
    expect(toApiFilters(query, { listed: true, grouped: false })).not.toHaveProperty('grouped');
  });
  it('flag on: grouped=true', () => {
    expect(toApiFilters(query, { grouped: true })).toMatchObject({ grouped: true });
  });
});
