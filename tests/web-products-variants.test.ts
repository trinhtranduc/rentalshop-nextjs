/**
 * #1305 child products (loại) on the web: list rows grouped by main product, flag off = no change.
 * Pure modules; runs under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it, jest } from '@jest/globals';

// create-model imports the @rentalshop/utils barrel (React files); it only needs the pure pricing modules
jest.mock('@rentalshop/utils', () => ({
  ...(jest.requireActual('../packages/utils/src/core/order-line-pricing') as object),
  ...(jest.requireActual('../packages/utils/src/core/rental-days') as object),
  ...(jest.requireActual('../packages/utils/src/core/block-pricing') as object),
  ...(jest.requireActual('../packages/utils/src/core/block-line-text') as object),
}));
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

// ---------------------------------------------------------------------------
// The form: loại drafts and what Save sends
// ---------------------------------------------------------------------------
import {
  addVariant,
  createVariants,
  diffVariants,
  draftsFromGroup,
  draftTotal,
  newDraft,
  outletSums,
  priceKey,
  removeUnsaved,
  sharedPriceTargets,
  showsFirstNote,
  syncMainStock,
  validateVariants,
  variantsPriceBody,
  variantsTotal,
  type VariantDraft,
} from '../apps/client/app/products/form/variants-form';
import { emptyForm, formFromProduct } from '../apps/client/app/products/form/form-model';

const outlets = [
  { id: 1, name: 'Chính', isDefault: true, isActive: true },
  { id: 2, name: 'Phụ', isDefault: false, isActive: true },
];
const one = [outlets[0]];
const categories = [{ id: 9 }];

describe('form: "+ Thêm loại" (#1305)', () => {
  it('the first click makes the product itself the first loại (keeps quantity and code) and adds an empty one', () => {
    const form = { ...emptyForm(one, categories, 'CODE1'), totalStock: 5, outletStock: [{ outletId: 1, stock: 5 }] };
    const drafts = addVariant([], form);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({ existing: true, id: null, barcode: 'CODE1', stock: [{ outletId: 1, stock: 5 }] });
    expect(drafts[1]).toMatchObject({ id: null, name: '', barcode: '' });
    expect(drafts[1].existing).toBeUndefined();
    expect(showsFirstNote(drafts)).toBe(true);
    expect(addVariant(drafts, form)).toHaveLength(3);
  });

  it('at most 50 loại', () => {
    const form = emptyForm(one, categories, 'C');
    let drafts: VariantDraft[] = [];
    for (let i = 0; i < 60; i++) drafts = addVariant(drafts, form);
    expect(drafts).toHaveLength(50);
  });

  it('the main quantity is the sum of the loại, per branch too', () => {
    const form = emptyForm(outlets, categories, 'C');
    const a = newDraft([1, 2], { stock: [{ outletId: 1, stock: 2 }, { outletId: 2, stock: 1 }] });
    const b = newDraft([1, 2], { stock: [{ outletId: 1, stock: 3 }, { outletId: 2, stock: 0 }] });
    expect(draftTotal(a)).toBe(3);
    expect(variantsTotal([a, b])).toBe(6);
    expect(outletSums([a, b], [1, 2])).toEqual([{ outletId: 1, stock: 5 }, { outletId: 2, stock: 1 }]);
    const synced = syncMainStock(form, [a, b]);
    expect(synced.totalStock).toBe(6);
    expect(synced.outletStock).toEqual([{ outletId: 1, stock: 5 }, { outletId: 2, stock: 1 }]);
    // no loại: the form is untouched
    expect(syncMainStock(form, [])).toBe(form);
  });

  it('removing the new loại leaves the product plain again, with its quantity and code', () => {
    const form = { ...emptyForm(one, categories, 'CODE1'), totalStock: 5, outletStock: [{ outletId: 1, stock: 5 }] };
    const drafts = addVariant([], form);
    const r = removeUnsaved(drafts, drafts[1].key, { ...form, totalStock: 5 });
    expect(r.drafts).toEqual([]);
    expect(r.form.totalStock).toBe(5);
    expect(r.form.barcode).toBe('CODE1');
    // with three loại, removing one keeps the others
    const three = addVariant(drafts, form);
    expect(removeUnsaved(three, three[2].key, form).drafts).toHaveLength(2);
  });

  it('names: required, at most 40 characters, no two the same (any case)', () => {
    const a = newDraft([1], { name: 'S' });
    const b = newDraft([1], { name: ' s ' });
    const c = newDraft([1], { name: 'x'.repeat(41) });
    const d = newDraft([1], { name: '' });
    const e = newDraft([1], { name: 'M', ownPrice: true, price: -1 });
    const errors = validateVariants([a, b, c, d, e]);
    expect(errors[a.key]).toBeUndefined();
    expect(errors[b.key]).toBe('nameDuplicate');
    expect(errors[c.key]).toBe('nameTooLong');
    expect(errors[d.key]).toBe('nameRequired');
    expect(errors[e.key]).toBe('priceNegative');
  });
});

describe('form: create body (#1305)', () => {
  const a = newDraft([1], { name: 'S', stock: [{ outletId: 1, stock: 2 }] });
  const b = newDraft([1], { name: ' M ', barcode: ' 8930 ', stock: [{ outletId: 1, stock: 3 }], ownPrice: true, price: 350000 });
  it('variants carry name, code, stock per branch and own price', () => {
    expect(createVariants([a, b], { canEditPricing: true })).toEqual([
      { variantName: 'S', outletStock: [{ outletId: 1, stock: 2 }] },
      { variantName: 'M', barcode: '8930', ownPrice: true, rentPrice: 350000, outletStock: [{ outletId: 1, stock: 3 }] },
    ]);
  });
  it('OUTLET_STAFF sends no price, a branch role only its own branch', () => {
    const two = newDraft([1, 2], { name: 'S', ownPrice: true, price: 5, stock: [{ outletId: 1, stock: 2 }, { outletId: 2, stock: 4 }] });
    expect(createVariants([two], { canEditPricing: false, branchOutletId: 2 })).toEqual([{ variantName: 'S', outletStock: [{ outletId: 2, stock: 4 }] }]);
  });
  it('a new main product with several branches carries the ticks', () => {
    const two = newDraft([1, 2], { name: 'S', stock: [{ outletId: 1, stock: 2 }, { outletId: 2, stock: 4 }] });
    expect(createVariants([two], { canEditPricing: true, ticks: { 1: true, 2: false } })[0].outletStock).toEqual([
      { outletId: 1, stock: 2, isListed: true },
      { outletId: 2, stock: 4, isListed: false },
    ]);
  });
});

describe('form: edit diff (#1305)', () => {
  const group = {
    variants: [
      { id: 11, variantName: 'S', barcode: 'B1', ownPrice: false, rentPrice: 300000, outletStock: [{ outletId: 1, stock: 2, renting: 1 }] },
      { id: 12, variantName: 'M', barcode: 'B2', ownPrice: true, rentPrice: 350000, outletStock: [{ outletId: 1, stock: 3, renting: 0 }] },
      { id: 13, variantName: 'L', barcode: 'B3', ownPrice: false, rentPrice: 300000, outletStock: [{ outletId: 1, stock: 1, renting: 0 }] },
    ],
  };
  const load = () => draftsFromGroup(group.variants, [1]);
  const opts = { canEditPricing: true, ownPriceMode: 'FIXED' as const };

  it('loads the loại: units on rent, own price only on a loại that has one', () => {
    const d = load();
    expect(d.map((x) => [x.id, x.name, x.barcode, draftTotal(x), x.renting, x.ownPrice, x.price])).toEqual([
      [11, 'S', 'B1', 2, 1, false, null],
      [12, 'M', 'B2', 3, 0, true, 350000],
      [13, 'L', 'B3', 1, 0, false, null],
    ]);
  });

  it('nothing changed: nothing is sent', () => {
    expect(diffVariants(load(), load(), opts)).toEqual({ updates: [], adds: [], removes: [] });
  });

  it('a changed quantity, code or own price is one PUT of that loại only', () => {
    const cur = load();
    cur[0].stock[0].stock = 5;
    cur[1].barcode = 'NEW';
    cur[2].ownPrice = true;
    cur[2].price = 280000;
    const diff = diffVariants(load(), cur, opts);
    expect(diff.updates).toEqual([
      { id: 11, body: { id: 11, outletStock: [{ outletId: 1, stock: 5 }], totalStock: 5 } },
      { id: 12, body: { id: 12, barcode: 'NEW' } },
      { id: 13, body: { id: 13, ownPrice: true, rentPrice: 280000, pricingOptions: [{ type: 'FIXED', price: 280000, isDefault: true }], pricingSchemaVersion: 2 } },
    ]);
    expect(diff.adds).toEqual([]);
    expect(diff.removes).toEqual([]);
  });

  it('own price off: ownPrice false (the API gives the group price back); a day-priced product uses a DAILY own price', () => {
    const cur = load();
    cur[1].ownPrice = false;
    cur[1].price = null;
    expect(diffVariants(load(), cur, opts).updates).toEqual([{ id: 12, body: { id: 12, ownPrice: false } }]);
    const own = load();
    own[0].ownPrice = true;
    own[0].price = 90000;
    expect(diffVariants(load(), own, { ...opts, ownPriceMode: 'DAILY' }).updates[0].body.pricingOptions).toEqual([{ type: 'DAILY', price: 90000, isDefault: true }]);
  });

  it('new loại are added, deleted ones removed', () => {
    const cur = load().filter((d) => d.id !== 13);
    cur.push(newDraft([1], { name: 'XL', stock: [{ outletId: 1, stock: 4 }] }));
    const diff = diffVariants(load(), cur, opts);
    expect(diff.adds).toEqual([{ variantName: 'XL', outletStock: [{ outletId: 1, stock: 4 }] }]);
    expect(diff.removes).toEqual([13]);
  });

  it('a plain product with its first loại: the product is not an "add", only the others are', () => {
    const form = { ...emptyForm(one, categories, 'C'), totalStock: 5, outletStock: [{ outletId: 1, stock: 5 }] };
    const drafts = addVariant([], form);
    drafts[0].name = 'S';
    drafts[1].name = 'M';
    drafts[1].stock[0].stock = 2;
    const diff = diffVariants([], drafts, opts);
    expect(diff.adds).toEqual([{ variantName: 'M', outletStock: [{ outletId: 1, stock: 2 }] }]);
    expect(diff.updates).toEqual([]);
  });

  it('stock only (OUTLET_STAFF): only quantities, never a name, code, price, add or delete', () => {
    const cur = load().filter((d) => d.id !== 13);
    cur[0].stock[0].stock = 9;
    cur[0].barcode = 'X';
    cur[1].ownPrice = false;
    cur.push(newDraft([1], { name: 'XL' }));
    const diff = diffVariants(load(), cur, { ...opts, stockOnly: true, canEditPricing: false });
    expect(diff).toEqual({ updates: [{ id: 11, body: { id: 11, outletStock: [{ outletId: 1, stock: 9 }], totalStock: 9 } }], adds: [], removes: [] });
  });

  it('a branch role writes its own branch row only', () => {
    const d = draftsFromGroup([{ id: 1, variantName: 'S', barcode: 'B', outletStock: [{ outletId: 1, stock: 1 }, { outletId: 2, stock: 1 }] }], [1, 2]);
    const cur = cloneStock(d);
    cur[0].stock[1].stock = 7;
    expect(diffVariants(d, cur, { canEditPricing: false, branchOutletId: 2 }).updates[0].body.outletStock).toEqual([{ outletId: 2, stock: 7 }]);
  });

  it('the shared price follows only the loại without "Giá riêng"', () => {
    expect(sharedPriceTargets(load())).toEqual([11, 13]);
  });

  it('the shared price is written when it changed (day table included), not otherwise', () => {
    const form = formFromProduct({ id: 11, name: 'x', rentPrice: 300000, pricingType: 'FIXED', pricingOptions: [{ type: 'FIXED', price: 300000, isDefault: true }], outletStock: [] }, one, categories);
    const same = { ...form };
    expect(priceKey(same)).toBe(priceKey(form));
    expect(priceKey({ ...form, perRental: 310000 })).not.toBe(priceKey(form));
    expect(priceKey({ ...form, salePrice: 1 })).not.toBe(priceKey(form));
    const body = variantsPriceBody({ ...form, block: { tiers: [100, 90], startDay: 1, extraMode: 'HOLD_LAST', extraPrice: null } });
    expect(body.pricingSchemaVersion).toBe(2);
    expect((body.pricingOptions as Array<{ type: string }>).map((o) => o.type)).toEqual(['FIXED', 'BLOCK']);
    expect(body).not.toHaveProperty('name');
  });
});

function cloneStock(list: VariantDraft[]): VariantDraft[] {
  return list.map((d) => ({ ...d, stock: d.stock.map((r) => ({ ...r })) }));
}

// ---------------------------------------------------------------------------
// Detail of a main product
// ---------------------------------------------------------------------------
import {
  addDaysKey,
  calendarOutletId,
  freeByDay,
  mainOutletRows,
  sumLines,
  variantLines,
  weekWindow,
} from '../apps/client/app/products/variants/detail-model';

describe('detail of a main product (#1305)', () => {
  const variants = [
    { id: 11, variantName: 'S', barcode: 'B1', outletStock: [{ outletId: 1, stock: 2, available: 1, renting: 1 }, { outletId: 2, stock: 1, available: 1, renting: 0 }] },
    { id: 12, variantName: 'M', barcode: 'B2', outletStock: [{ outletId: 1, stock: 3, available: 3, renting: 0 }, { outletId: 2, stock: 0, available: 0, renting: 0 }] },
  ];

  it('one line per loại with quantity, on rent, code and free; the sum is "Tất cả"', () => {
    const lines = variantLines(variants, null);
    expect(lines).toEqual([
      { id: 11, name: 'S', barcode: 'B1', total: 3, renting: 1, available: 2 },
      { id: 12, name: 'M', barcode: 'B2', total: 3, renting: 0, available: 3 },
    ]);
    expect(sumLines(lines)).toEqual({ total: 6, renting: 1, available: 5 });
  });

  it('a branch role sees only its branch', () => {
    expect(sumLines(variantLines(variants, [2]))).toEqual({ total: 1, renting: 0, available: 1 });
  });

  it('the branch table of the main product adds every loại up', () => {
    const rows = mainOutletRows([{ outlet: { id: 1, name: 'A' }, stock: 2 }, { outlet: { id: 2, name: 'B' }, stock: 1 }], variants);
    expect(rows.map((r) => [r.outlet?.id, r.stock, r.available, r.renting])).toEqual([[1, 5, 4, 1], [2, 1, 1, 0]]);
  });

  it('7 civil days from today, whatever the time zone of the machine', () => {
    expect(weekWindow('2026-12-28')).toEqual({ from: '2026-12-28', to: '2027-01-03', days: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'] });
    expect(addDaysKey('2028-02-28', 2)).toBe('2028-03-01');
  });

  it('"Tất cả" adds the loại per day, one loại shows itself; a loại that did not load counts 0', () => {
    const days = ['2026-12-18', '2026-12-19'];
    const by = new Map([
      [11, [{ date: '2026-12-18', available: 1 }, { date: '2026-12-19', available: 0 }]],
      [12, [{ date: '2026-12-18', available: 3 }, { date: '2026-12-19', available: 2 }]],
    ]);
    expect(freeByDay(days, by, null)).toEqual([{ date: '2026-12-18', free: 4 }, { date: '2026-12-19', free: 2 }]);
    expect(freeByDay(days, by, 11)).toEqual([{ date: '2026-12-18', free: 1 }, { date: '2026-12-19', free: 0 }]);
    expect(freeByDay(days, by, 99)).toEqual([{ date: '2026-12-18', free: 0 }, { date: '2026-12-19', free: 0 }]);
  });

  it('the calendar opens on the own branch, else the default open one', () => {
    const outlets = [{ id: 1, isActive: false }, { id: 2, isDefault: true, isActive: true }, { id: 3, isActive: true }];
    expect(calendarOutletId(outlets, 3)).toBe(3);
    expect(calendarOutletId(outlets, null)).toBe(2);
    expect(calendarOutletId([{ id: 5 }], null)).toBe(5);
    expect(calendarOutletId([], null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tạo đơn: Chọn loại
// ---------------------------------------------------------------------------
import {
  findLoaiByBarcode,
  gridProductIds,
  isMainProduct,
  pickedCount,
  pickedItems,
  pickerRows,
  stepQty,
  sumFree,
  type GridRow,
} from '../apps/client/app/orders/create/variants-model';
import { findByBarcode } from '../apps/client/app/orders/create/create-model';

describe('create order: Chọn loại (#1305)', () => {
  const s = { id: 11, name: 'Áo dài · S', barcode: 'AAA', variantName: 'S' };
  const m = { id: 12, name: 'Áo dài · M', barcode: 'BBB', variantName: 'M' };
  const main: GridRow = { ...s, group: { id: 7, name: 'Áo dài', variants: [s, m] } };
  const plain: GridRow = { id: 5, name: 'Mũ', barcode: 'CCC' };

  it('a main product is a grid row with loại; a plain product is not', () => {
    expect(isMainProduct(main)).toBe(true);
    expect(isMainProduct(plain)).toBe(false);
    expect(gridProductIds([main, plain])).toEqual([11, 12, 5]);
  });

  it('a typed or scanned loại code adds that loại itself, not the main row', () => {
    expect(findLoaiByBarcode([main, plain], 'bbb')?.id).toBe(12);
    expect(findLoaiByBarcode([main, plain], ' AAA ')?.name).toBe('Áo dài · S');
    expect(findLoaiByBarcode([main, plain], 'CCC')?.id).toBe(5);
    expect(findLoaiByBarcode([main, plain], 'nope')).toBeNull();
    expect(findLoaiByBarcode([main], '')).toBeNull();
    // flag off: rows have no group and the old lookup still works
    expect(findByBarcode([s, m], 'BBB')?.id).toBe(12);
  });

  it('the card of a main product adds the free units of its loại', () => {
    const stock = (free: number, total: number) => ({ kind: 'stock' as const, stock: { free, total } });
    expect(sumFree([stock(1, 2), stock(2, 3)])).toEqual(stock(3, 5));
    expect(sumFree([stock(1, 2), { kind: 'loading' }])).toEqual({ kind: 'loading' });
    expect(sumFree([stock(1, 2), { kind: 'noDays' }])).toEqual({ kind: 'noDays' });
    expect(sumFree([{ kind: 'unknown' }])).toEqual({ kind: 'unknown' });
  });

  it('rows: free count, dimmed when nothing is free (unless overlap is allowed), + stops at the free units', () => {
    const free = (id: number) => (id === 11 ? 0 : 2);
    const rows = pickerRows([s, m], free, { 12: 2 }, false);
    expect(rows).toEqual([
      { id: 11, name: 'S', free: 0, qty: 0, dim: true, canAdd: false },
      { id: 12, name: 'M', free: 2, qty: 2, dim: false, canAdd: false },
    ]);
    const overlap = pickerRows([s, m], free, { 12: 2 }, true);
    expect(overlap.map((r) => [r.dim, r.canAdd])).toEqual([[false, true], [false, true]]);
    // days not chosen yet: nothing known, nothing dimmed
    expect(pickerRows([s], () => null, {}, false)[0]).toMatchObject({ free: null, dim: false, canAdd: true });
  });

  it('− and + keep the count between 0 and the free units; "Thêm vào giỏ · N món" counts the units', () => {
    const row = { id: 12, free: 2 };
    let q: Record<number, number> = {};
    q = stepQty(q, row, 1, false);
    q = stepQty(q, row, 1, false);
    q = stepQty(q, row, 1, false);
    expect(q).toEqual({ 12: 2 });
    q = stepQty({ ...q, 11: 1 }, row, -1, false);
    expect(q).toEqual({ 11: 1, 12: 1 });
    expect(pickedCount(q)).toBe(2);
    expect(stepQty({}, row, -1, false)).toEqual({});
    expect(stepQty({ 12: 2 }, row, 1, true)).toEqual({ 12: 3 });
    expect(pickedItems([s, m], q).map((i) => [i.product.id, i.quantity])).toEqual([[11, 1], [12, 1]]);
  });
});

// ---------------------------------------------------------------------------
// Public shop
// ---------------------------------------------------------------------------
import { groupNameOf, groupTiles, lowestLoai, tileOf, variantLabelOf } from '../apps/client/app/[tenantKey]/products/lib/variants';

describe('public shop tiles (#1305)', () => {
  const s = { id: 11, name: 'Áo dài · S', groupId: 7, variantName: 'S', price: 300 };
  const m = { id: 12, name: 'Áo dài · M', groupId: 7, variantName: 'M', price: 350 };
  const hat = { id: 5, name: 'Mũ', groupId: null, variantName: null, price: 50 };
  const other = { id: 21, name: 'Vest · L', groupId: 8, variantName: 'L', price: 500 };

  it('flag on: one tile per main product, in list order, plain products stay', () => {
    const tiles = groupTiles([s, hat, m, other], true);
    expect(tiles.map((t) => [t.product.id, t.name, t.variants?.map((v) => v.label) ?? null])).toEqual([
      [11, 'Áo dài', ['S', 'M']],
      [5, 'Mũ', null],
      [21, 'Vest', ['L']],
    ]);
  });

  it('flag off, or an old API with no groupId: every product is a tile as before', () => {
    expect(groupTiles([s, hat, m], false).map((t) => [t.product.id, t.name, t.variants])).toEqual([
      [11, 'Áo dài · S', null],
      [5, 'Mũ', null],
      [12, 'Áo dài · M', null],
    ]);
    const old = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
    expect(groupTiles(old, true).map((t) => t.variants)).toEqual([null, null]);
  });

  it('names: the main name drops the loại tail; an odd name stays whole', () => {
    expect(groupNameOf(s)).toBe('Áo dài');
    expect(groupNameOf({ id: 1, name: 'Áo dài', groupId: 7, variantName: 'S' })).toBe('Áo dài');
    expect(variantLabelOf(m)).toBe('M');
    expect(variantLabelOf({ id: 1, name: 'Mũ' })).toBe('Mũ');
  });

  it('"từ": the lowest-priced loại stands for the tile, and it says so only when prices differ', () => {
    const tile = groupTiles([m, s], true)[0];
    expect(lowestLoai(tile, (p: typeof s) => p.price)).toMatchObject({ product: { id: 11 }, differs: true });
    const same = groupTiles([s, { ...m, price: 300 }], true)[0];
    expect(lowestLoai(same, (p: typeof s) => p.price)).toMatchObject({ product: { id: 11 }, differs: false });
    const noPrice = groupTiles([{ ...s, price: null as unknown as number }, m], true)[0];
    expect(lowestLoai(noPrice, (p: typeof s) => p.price).product.id).toBe(12);
    expect(lowestLoai(groupTiles([hat], true)[0], (p: typeof s) => p.price)).toMatchObject({ product: { id: 5 }, differs: false });
  });

  it('an opened loại (or image-search hit) finds its tile; a product off the page does not', () => {
    const tiles = groupTiles([s, hat, m], true);
    expect(tileOf(tiles, 12)?.name).toBe('Áo dài');
    expect(tileOf(tiles, 5)?.variants).toBeNull();
    expect(tileOf(tiles, 99)).toBeNull();
  });
});
