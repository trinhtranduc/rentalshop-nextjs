/**
 * #1856 shop web Tạo đơn / Sửa đơn, sale cart: a sale may only take the units that rentals booked for today or later
 * do not need. The batch answer asked with `forSale` carries `saleAvailable` (null = no rental holds the product);
 * the screen asks with quantity 1, so the cart compares the units of all lines of a product with it (spec rule 8).
 */
import { describe, expect, it } from '@jest/globals';
import { saleAvailableOf, saleHeldProducts, saleStock, type BatchResultLike } from '../apps/client/app/orders/create/schedule-model';

const answer = (productId: number, saleAvailable: number | null | undefined): BatchResultLike => ({
  productId,
  isAvailable: true,
  totalStock: 3,
  totalAvailableStock: 3,
  ...(saleAvailable === undefined ? {} : { saleAvailable }),
  availabilityByOutlet: [{ outletId: 1, stock: 3, effectivelyAvailable: 3, conflicts: [] }],
});

const held = (
  lines: Array<{ productId: number; quantity: number }>,
  available: Record<number, number | null>,
  opts: { checked?: boolean; saved?: Map<number, number> | null } = {},
) =>
  saleHeldProducts({
    checked: opts.checked ?? true,
    lines,
    saleAvailable: (id) => (id in available ? available[id] : null),
    saved: opts.saved,
  });

describe('saleAvailable from the batch answer', () => {
  it('reads the number, floored at 0', () => {
    expect(saleAvailableOf(answer(7, 2))).toBe(2);
    expect(saleAvailableOf(answer(7, 0))).toBe(0);
    expect(saleAvailableOf(answer(7, -1))).toBe(0);
  });

  it('null, missing (asked without forSale), an error or no answer: nothing holds the product', () => {
    expect(saleAvailableOf(answer(7, null))).toBeNull();
    expect(saleAvailableOf(answer(7, undefined))).toBeNull();
    expect(saleAvailableOf({ productId: 7, error: 'NOT_FOUND', saleAvailable: 1 })).toBeNull();
    expect(saleAvailableOf(undefined)).toBeNull();
  });
});

describe('stock shown on a sale card or line', () => {
  it('uses saleAvailable when rentals hold the product', () => {
    expect(saleStock({ free: 3, total: 3 }, 1)).toEqual({ free: 1, total: 3 });
    expect(saleStock({ free: 3, total: 3 }, 0)).toEqual({ free: 0, total: 3 });
  });

  it('keeps today stock when nothing holds the product', () => {
    const today = { free: 2, total: 3 };
    expect(saleStock(today, null)).toBe(today);
  });

  it('an edit adds back the units the sale took: the total never reads below the free units', () => {
    expect(saleStock({ free: 1, total: 1 }, 3)).toEqual({ free: 3, total: 3 });
  });
});

describe('sale lines held by rentals', () => {
  it('null (no rental holds the product) never blocks, even past stock', () => {
    expect(held([{ productId: 7, quantity: 9 }], { 7: null }).size).toBe(0);
    expect(held([{ productId: 7, quantity: 9 }], {}).size).toBe(0);
  });

  it('quantity 2 with saleAvailable 1 is held; 1 with 1 fits', () => {
    expect(held([{ productId: 7, quantity: 2 }], { 7: 1 })).toEqual(new Map([[7, 1]]));
    expect(held([{ productId: 7, quantity: 1 }], { 7: 1 }).size).toBe(0);
  });

  it('saleAvailable 0 holds any unit', () => {
    expect(held([{ productId: 7, quantity: 1 }], { 7: 0 })).toEqual(new Map([[7, 0]]));
  });

  it('adds up the lines of one product (#951)', () => {
    const lines = [
      { productId: 7, quantity: 1 },
      { productId: 8, quantity: 1 },
      { productId: 7, quantity: 1 },
    ];
    expect(held(lines, { 7: 1, 8: 5 })).toEqual(new Map([[7, 1]]));
    expect(held(lines, { 7: 2, 8: 5 }).size).toBe(0);
  });

  it('a rental never reads saleAvailable', () => {
    expect(held([{ productId: 7, quantity: 2 }], { 7: 0 }, { checked: false }).size).toBe(0);
  });

  it('an edit only checks a product raised above the units the saved sale has', () => {
    const saved = new Map([[7, 2]]);
    // kept or lowered: no check, like the API (PUT of a COMPLETED sale)
    expect(held([{ productId: 7, quantity: 2 }], { 7: 1 }, { saved }).size).toBe(0);
    expect(held([{ productId: 7, quantity: 1 }], { 7: 0 }, { saved }).size).toBe(0);
    // raised: checked against saleAvailable (the API added the order's own units back)
    expect(held([{ productId: 7, quantity: 3 }], { 7: 2 }, { saved })).toEqual(new Map([[7, 2]]));
    expect(held([{ productId: 7, quantity: 3 }], { 7: 3 }, { saved }).size).toBe(0);
    // a product the saved sale did not have
    expect(held([{ productId: 8, quantity: 1 }], { 8: 0 }, { saved })).toEqual(new Map([[8, 0]]));
  });

  it('ignores empty lines', () => {
    expect(held([{ productId: 7, quantity: 0 }], { 7: 0 }).size).toBe(0);
  });
});
