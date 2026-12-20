/**
 * #1823 chuyển kho nhiều sản phẩm — planner thuần (spec .agent/changes/1823-stock-transfer, ví dụ 1-6).
 * Shop có chi nhánh A (1) và B (2). "Áo dài đỏ" (10): A stock 10 renting 3, B stock 2. "Vest đen" (11): A stock 4, B chưa có dòng.
 */
import { planStockTransfer, transferableOf } from '../apps/api/lib/stock-transfer';

const A = 1;
const B = 2;
const products = [
  { id: 10, name: 'Áo dài đỏ' },
  { id: 11, name: 'Vest đen' },
];
const fromRows = [
  { productId: 10, stock: 10, renting: 3 },
  { productId: 11, stock: 4, renting: 0 },
];
const toRows = [{ productId: 10, stock: 2, renting: 0 }];

const plan = (items: Array<{ productId: number; quantity: number }>, over: Record<string, unknown> = {}) =>
  planStockTransfer({ fromOutletId: A, toOutletId: B, items, products, fromRows, toRows, ...over } as never);

describe('transferableOf', () => {
  it('stock minus renting, never below 0', () => {
    expect(transferableOf({ stock: 10, renting: 3 })).toBe(7);
    expect(transferableOf({ stock: 2, renting: 5 })).toBe(0);
    expect(transferableOf(undefined)).toBe(0);
  });
});

describe('planStockTransfer (examples)', () => {
  it('1: Áo dài đỏ 5 → A stock 5 renting 3 available 2, B stock 7 available 7', () => {
    const r: any = plan([{ productId: 10, quantity: 5 }]);
    expect(r.ok).toBe(true);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].from).toEqual({ before: { stock: 10, renting: 3, available: 7 }, after: { stock: 5, renting: 3, available: 2 } });
    expect(r.lines[0].to).toEqual({ before: { stock: 2, renting: 0, available: 2 }, after: { stock: 7, renting: 0, available: 7 }, exists: true });
  });

  it('2: 8 is more than the 7 transferable → INSUFFICIENT with name and transferable', () => {
    expect(plan([{ productId: 10, quantity: 8 }])).toEqual({
      ok: false,
      code: 'STOCK_TRANSFER_INSUFFICIENT',
      productId: 10,
      name: 'Áo dài đỏ',
      transferable: 7,
    });
  });

  it('3: two products in one call; B gets a new row for Vest đen', () => {
    const r: any = plan([
      { productId: 10, quantity: 2 },
      { productId: 11, quantity: 4 },
    ]);
    expect(r.ok).toBe(true);
    const vest = r.lines.find((l: any) => l.productId === 11);
    expect(vest.to.exists).toBe(false);
    expect(vest.to.after).toEqual({ stock: 4, renting: 0, available: 4 });
    expect(r.lines.map((l: any) => l.quantity)).toEqual([2, 4]);
  });

  it('4: Vest đen 5 (only 4) refuses the whole call', () => {
    const r: any = plan([
      { productId: 10, quantity: 2 },
      { productId: 11, quantity: 5 },
    ]);
    expect(r).toEqual({ ok: false, code: 'STOCK_TRANSFER_INSUFFICIENT', productId: 11, name: 'Vest đen', transferable: 4 });
  });

  it('5: Vest đen 4 leaves A at stock 0 (row kept)', () => {
    const r: any = plan([{ productId: 11, quantity: 4 }]);
    expect(r.ok).toBe(true);
    expect(r.lines[0].from.after).toEqual({ stock: 0, renting: 0, available: 0 });
  });

  it('6: A → A is refused', () => {
    expect(plan([{ productId: 10, quantity: 1 }], { toOutletId: A })).toEqual({ ok: false, code: 'STOCK_TRANSFER_SAME_OUTLET' });
  });
});

describe('planStockTransfer (rules)', () => {
  it('total stock of the two branches does not change', () => {
    const r: any = plan([{ productId: 10, quantity: 7 }]);
    const l = r.lines[0];
    expect(l.from.after.stock + l.to.after.stock).toBe(l.from.before.stock + l.to.before.stock);
    expect(l.from.after.renting).toBe(3);
  });

  it('the sending branch has no row: nothing to transfer', () => {
    expect(plan([{ productId: 10, quantity: 1 }], { fromRows: [] })).toMatchObject({ ok: false, code: 'STOCK_TRANSFER_INSUFFICIENT', transferable: 0 });
  });

  it('refuses empty items, quantity < 1, fractions and duplicate products', () => {
    expect(plan([])).toEqual({ ok: false, code: 'STOCK_TRANSFER_INVALID' });
    expect(plan([{ productId: 10, quantity: 0 }])).toEqual({ ok: false, code: 'STOCK_TRANSFER_INVALID' });
    expect(plan([{ productId: 10, quantity: 1.5 }])).toEqual({ ok: false, code: 'STOCK_TRANSFER_INVALID' });
    expect(
      plan([
        { productId: 10, quantity: 1 },
        { productId: 10, quantity: 1 },
      ])
    ).toEqual({ ok: false, code: 'STOCK_TRANSFER_INVALID' });
  });

  it('more than 200 lines is invalid', () => {
    const items = Array.from({ length: 201 }, (_, i) => ({ productId: 1000 + i, quantity: 1 }));
    expect(plan(items)).toEqual({ ok: false, code: 'STOCK_TRANSFER_INVALID' });
  });

  it('a product not of the shop (not in `products`) is PRODUCT_NOT_FOUND', () => {
    expect(plan([{ productId: 99, quantity: 1 }])).toEqual({ ok: false, code: 'PRODUCT_NOT_FOUND', productId: 99 });
  });

  it('receiving branch with units on rent keeps renting: available = stock - renting', () => {
    const r: any = plan([{ productId: 10, quantity: 1 }], { toRows: [{ productId: 10, stock: 3, renting: 2 }] });
    expect(r.lines[0].to.after).toEqual({ stock: 4, renting: 2, available: 2 });
  });
});
