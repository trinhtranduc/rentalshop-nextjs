/**
 * #1722 "Giỏ thuê" on the public shop page: one branch and one range for the whole cart, limits of the booking request
 * API (20 products, 50 each, 60 days), quantity changes in place, and the cart's money (mockup: a wedding áo dài shop
 * priced by day blocks, 12/12 → 14/12 = 3 days, then 12/12 → 15/12 = 4 days).
 */
jest.mock('@rentalshop/utils', () => ({
  ...(jest.requireActual('../packages/utils/src/core/block-pricing') as object),
}));
import {
  addToRequest,
  bookingErrorKey,
  cartDays,
  cartIsFull,
  dropPastDates,
  emptyRequest,
  itemCount,
  loadRequest,
  maxReturnDay,
  MAX_CART_ITEMS,
  nightsBetween,
  quantityOf,
  requestKey,
  saveRequest,
  setItemQuantity,
  withRange,
  type RequestItem,
} from '../apps/client/app/[tenantKey]/products/lib/booking';
import { cartEstimate, itemUnitForDays, lineEstimate } from '../apps/client/app/[tenantKey]/products/lib/cart';
import type { PublicPrice } from '../apps/client/app/[tenantKey]/products/lib/public-price';

const block = (first: number, extra: number | null, mode: 'EXTRA_PER_DAY' | 'HOLD_LAST' = 'EXTRA_PER_DAY'): PublicPrice => ({
  kind: 'block',
  from: first,
  table: { startDay: 3, tiers: [first], extraMode: mode, extraPrice: extra },
});
const where = { outletId: 3, pickupDate: '2026-12-12', returnDate: '2026-12-14' };
const item = (productId: number, quantity: number, price?: PublicPrice, extra: Partial<RequestItem> = {}): RequestItem => ({
  productId,
  name: `P${productId}`,
  quantity,
  unitPrice: null,
  ...(price ? { price } : {}),
  ...extra,
});

const DO = block(550000, 100000); // Áo dài cưới đỏ
const BUNG = block(200000, 50000); // Áo dài bưng quả
const KHAN = block(50000, null, 'HOLD_LAST'); // Khăn vấn cô dâu

describe('cart money (mockup example)', () => {
  const items = [item(1, 1, DO), item(2, 6, BUNG), item(3, 1, KHAN)];

  it('12/12 → 14/12 is 3 days: 550.000 + 6 × 200.000 + 50.000 = 1.800.000đ', () => {
    expect(nightsBetween('2026-12-12', '2026-12-14')).toBe(3);
    expect(items.map((i) => lineEstimate(i, 3))).toEqual([550000, 1200000, 50000]);
    expect(cartEstimate(items, 3)).toBe(1800000);
    expect(items.map((i) => itemUnitForDays(i, 3))).toEqual([550000, 200000, 50000]);
  });

  it('12/12 → 15/12 is 4 days: every line is recomputed, 2.200.000đ', () => {
    expect(items.map((i) => lineEstimate(i, 4))).toEqual([650000, 1500000, 50000]);
    expect(cartEstimate(items, 4)).toBe(2200000);
  });

  it('items saved before #1710 use their main price; a line without price leaves the total empty', () => {
    expect(lineEstimate(item(5, 2, undefined, { unitPrice: 100000, perDay: true }), 9)).toBe(1800000);
    expect(lineEstimate(item(6, 2, undefined, { unitPrice: 300000 }), 9)).toBe(600000);
    expect(lineEstimate(item(7, 1, { kind: 'contact' }), 3)).toBeNull();
    expect(cartEstimate([item(1, 1, DO), item(7, 1)], 3)).toBeNull();
    expect(cartEstimate([], 3)).toBe(0);
  });
});

describe('cart limits and changes', () => {
  it('adds up the same product, at most 50 units', () => {
    let r = addToRequest(emptyRequest(), where, item(1, 49, DO));
    r = addToRequest(r, where, item(1, 3, DO));
    expect(r.items).toEqual([item(1, 50, DO)]);
    expect(addToRequest(emptyRequest(), where, item(2, 80, BUNG)).items[0].quantity).toBe(50);
  });

  it('20 different products at most: the 21st is refused, more of one already in stays possible', () => {
    let r = emptyRequest();
    for (let id = 1; id <= MAX_CART_ITEMS; id += 1) r = addToRequest(r, where, item(id, 1, DO));
    expect(r.items).toHaveLength(20);
    expect(cartIsFull(r, 21)).toBe(true);
    expect(cartIsFull(r, 5)).toBe(false);
    expect(addToRequest(r, where, item(21, 1, DO))).toBe(r);
    expect(quantityOf(addToRequest(r, where, item(5, 1, DO)), 5)).toBe(2);
  });

  it('− / + set the quantity; 0 removes the item; the last one empties the cart', () => {
    let r = addToRequest(emptyRequest(), where, item(1, 1, DO));
    r = addToRequest(r, where, item(2, 6, BUNG));
    expect(itemCount(r)).toBe(7);
    expect(quantityOf(setItemQuantity(r, 2, 5), 2)).toBe(5);
    expect(quantityOf(setItemQuantity(r, 2, 99), 2)).toBe(50);
    r = setItemQuantity(r, 1, 0);
    expect(r.items.map((i) => i.productId)).toEqual([2]);
    expect(setItemQuantity(r, 2, 0)).toEqual(emptyRequest());
  });

  it('one branch and one range for the whole cart; changing them keeps the items', () => {
    const r = addToRequest(emptyRequest(), where, item(1, 1, DO));
    const later = withRange(r, { pickupDate: '2026-12-12', returnDate: '2026-12-15' });
    expect(later).toEqual({ ...r, returnDate: '2026-12-15' });
    expect(cartDays(later)).toEqual({ pickup: '2026-12-12', return: '2026-12-15', days: 4 });
    expect(withRange(r, { outletId: 4 })).toEqual({ ...r, outletId: 4 });
    expect(cartDays(emptyRequest())).toBeNull();
  });

  it('a rental lasts at most 60 days, both ends counted', () => {
    expect(maxReturnDay('2026-12-12')).toBe('2027-02-09');
    expect(nightsBetween('2026-12-12', maxReturnDay('2026-12-12'))).toBe(60);
  });

  it('a cart opened after its pickup day keeps the items and forgets the days', () => {
    const r = addToRequest(emptyRequest(), where, item(1, 1, DO));
    expect(dropPastDates(r, '2026-12-12')).toBe(r);
    expect(dropPastDates(r, '2026-12-13')).toEqual({ ...r, pickupDate: null, returnDate: null });
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    saveRequest(storage, 'aodaimai', r);
    expect(store.has(requestKey('aodaimai'))).toBe(true);
    expect(loadRequest(storage, 'aodaimai', '2026-12-20')).toEqual({ ...r, pickupDate: null, returnDate: null });
    expect(loadRequest(storage, 'aodaimai', '2026-12-03')).toEqual(r);
  });

  it('a cart saved before #1722 (no photo) still opens', () => {
    const store = new Map<string, string>([[requestKey('aodaimai'), JSON.stringify({ outletId: 3, pickupDate: '2026-12-12', returnDate: '2026-12-14', items: [{ productId: 7, name: 'A', quantity: 2, unitPrice: 250000 }] })]]);
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: () => undefined, removeItem: () => undefined };
    expect(loadRequest(storage, 'aodaimai', '2026-12-03').items).toEqual([{ productId: 7, name: 'A', quantity: 2, unitPrice: 250000 }]);
  });

  it('a product the shop removed: its own message', () => {
    expect(bookingErrorKey('PRODUCT_NOT_FOUND')).toBe('errorProductGone');
  });
});

describe('public stock client (#1722)', () => {
  it('asks one outlet, one range and many products, without the data cache', async () => {
    const ok = jest.fn(async (..._args: unknown[]) => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, code: 'BOOKING_STOCK', data: { showStock: true, products: [{ productId: 7, available: 1, date: '2026-12-13' }] } }),
    }));
    (global as any).fetch = ok;
    const { publicBookingApi } = await import('../packages/utils/src/api/public-booking');
    const res = await publicBookingApi.stock('aodaimai', { outletId: 3, from: '2026-12-12', to: '2026-12-14', productIds: [7, 9] });
    expect(res.data?.products).toEqual([{ productId: 7, available: 1, date: '2026-12-13' }]);
    expect((ok.mock.calls[0] as any[])[0]).toMatch(/\/api\/public\/aodaimai\/stock\?outletId=3&from=2026-12-12&to=2026-12-14&productIds=7%2C9$/);
    expect((ok.mock.calls[0] as any[])[1]).toMatchObject({ cache: 'no-store' });
  });
});
