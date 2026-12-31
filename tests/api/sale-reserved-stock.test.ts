/**
 * #1856: a SALE may only take the units that rentals already on the books do not need.
 *
 * Owner, 29/12: "nếu có đơn cọc trong tương lai thì tính nếu số còn lại đủ số lượng mới được bán". For every shop
 * (the #518 setting is about rentals), counting units out on rent, overdue ones included (they hold today).
 *
 * Rule (apps/api/lib/schedule-conflict.ts, `saleReservationCheck`): on every Vietnam civil day D from today on,
 * booked(D) > 0 and booked(D) + sold > stock → conflict. Days with no rental never block (a shop that does not
 * track stock keeps selling). Busiest day, never a sum. Cases a–f are spec.md rule 5.
 *
 * Run under TZ=UTC and TZ=Asia/Ho_Chi_Minh; results must be identical.
 */
import { saleReservationCheck, type ScheduleExistingOrder } from '../../apps/api/lib/schedule-conflict';
import { findEditSaleConflicts, loadSaleReservation } from '../../apps/api/lib/schedule-conflict-check';

/** Instant at `hour`:00 Vietnam time (UTC+7) on civil day `ymd`. */
function vn(ymd: string, hour = 9): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour - 7));
}

const NOW = vn('2026-12-29', 10);
const P = 11;

let nextId = 1;
function rental(
  orderNumber: string,
  pickup: Date | null,
  ret: Date | null,
  quantity: number,
  extra: Partial<ScheduleExistingOrder> = {}
): ScheduleExistingOrder {
  return {
    id: nextId++,
    orderNumber,
    outletId: 1,
    orderType: 'RENT',
    status: 'RESERVED',
    deletedAt: null,
    pickupPlanAt: pickup,
    returnPlanAt: ret,
    orderItems: [{ productId: P, quantity }],
    ...extra,
  };
}

function sell(quantity: number, existing: ScheduleExistingOrder[], stock = 3, extra: Partial<Parameters<typeof saleReservationCheck>[0]> = {}) {
  return saleReservationCheck({
    outletId: 1,
    now: NOW,
    items: [{ productId: P, quantity, productName: 'Áo dài đỏ' }],
    stockByProductId: { [P]: stock },
    existingOrders: existing,
    ...extra,
  });
}

/** spec.md rule 5: holders of each case, today 29/12/2026, stock 3 */
const CASES: Record<string, () => ScheduleExistingOrder[]> = {
  a: () => [],
  b: () => [
    rental('B-OUT', vn('2026-12-27'), vn('2027-01-02', 18), 1, { status: 'PICKUPED' }),
    rental('B-RES', vn('2027-01-05'), vn('2027-01-05', 18), 1),
  ],
  c: () => [rental('C-1', vn('2027-01-05'), vn('2027-01-07'), 2), rental('C-2', vn('2027-01-06'), vn('2027-01-08'), 1)],
  d: () => [rental('D-1', vn('2027-01-05'), vn('2027-01-05', 18), 2), rental('D-2', vn('2027-01-20'), vn('2027-01-20', 18), 2)],
  e: () => [rental('E-LATE', vn('2026-12-15'), vn('2026-12-20'), 1, { status: 'PICKUPED' })],
  f: () => [rental('F-NOSHOW', vn('2026-12-20'), vn('2026-12-22'), 1)],
};

describe('#1856 saleReservationCheck: worked cases (stock 3)', () => {
  it.each([
    // case, units that can be sold (null = no rental holds it), first refused quantity (null = never)
    ['a', null, null],
    ['b', 2, 3],
    ['c', 0, 1],
    ['d', 1, 2],
    ['e', 2, 3],
    ['f', null, null],
  ])('case %s: sellable %p, refused from %p', (key, sellable, refusedFrom) => {
    for (let quantity = 1; quantity <= 3; quantity += 1) {
      const { conflicts, availableByProduct } = sell(quantity, CASES[key]());
      expect(availableByProduct.get(P)).toBe(sellable);
      const refused = refusedFrom != null && quantity >= refusedFrom;
      expect(conflicts.length).toBe(refused ? 1 : 0);
      if (refused) {
        expect(conflicts[0]).toEqual(
          expect.objectContaining({ productId: P, productName: 'Áo dài đỏ', requested: quantity, available: sellable })
        );
      }
    }
  });

  it('case c, selling 1: only the busiest days (06/01 and 07/01 hold all 3) block, and name both orders', () => {
    // 05/01 holds 2 (2 + 1 = 3 is fine), 06/01 and 07/01 hold 3, 08/01 holds 1
    const { conflicts } = sell(1, CASES.c());
    expect(conflicts[0].days).toEqual(['2027-01-06', '2027-01-07']);
    expect(conflicts[0].orderNumbers).toEqual(['C-1', 'C-2']);
  });

  it('case e: an overdue rental holds today only, and names itself', () => {
    const { conflicts } = sell(3, CASES.e());
    expect(conflicts[0].days).toEqual(['2026-12-29']);
    expect(conflicts[0].orderNumbers).toEqual(['E-LATE']);
  });
});

describe('#1856 saleReservationCheck: what counts', () => {
  it('a rental picked up with no return day still holds today', () => {
    const { conflicts } = sell(3, [rental('OUT', vn('2026-12-28'), null, 1, { status: 'PICKUPED' })]);
    expect(conflicts.map((c) => c.days)).toEqual([['2026-12-29']]);
  });

  it('other outlets, sales, cancelled, returned and deleted orders never count', () => {
    const existing = [
      rental('OTHER-OUTLET', vn('2027-01-05'), vn('2027-01-06'), 3, { outletId: 2 }),
      rental('SALE', vn('2027-01-05'), vn('2027-01-06'), 3, { orderType: 'SALE' }),
      rental('CANCELLED', vn('2027-01-05'), vn('2027-01-06'), 3, { status: 'CANCELLED' }),
      rental('RETURNED', vn('2027-01-05'), vn('2027-01-06'), 3, { status: 'RETURNED' }),
      rental('DELETED', vn('2027-01-05'), vn('2027-01-06'), 3, { deletedAt: new Date() }),
    ];
    const { conflicts, availableByProduct } = sell(3, existing);
    expect(conflicts).toEqual([]);
    expect(availableByProduct.get(P)).toBeNull();
  });

  it('a rental of another product does not limit this one', () => {
    const other = rental('OTHER', vn('2027-01-05'), vn('2027-01-06'), 3);
    other.orderItems = [{ productId: 99, quantity: 3 }];
    expect(sell(3, [other]).conflicts).toEqual([]);
    expect(sell(3, [other]).availableByProduct.get(P)).toBeNull();
  });

  it('no rental holds it: selling past stock goes through as before', () => {
    expect(sell(10, [], 0).conflicts).toEqual([]);
  });

  it('the lines of one product are added up', () => {
    const { conflicts } = saleReservationCheck({
      outletId: 1,
      now: NOW,
      items: [
        { productId: P, quantity: 1 },
        { productId: P, quantity: 2 },
      ],
      stockByProductId: { [P]: 3 },
      existingOrders: [rental('R', vn('2027-01-05'), vn('2027-01-05', 18), 1)],
    });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].requested).toBe(3);
  });

  it('a far-away booking still counts (no horizon)', () => {
    const { conflicts } = sell(3, [rental('FAR', vn('2028-06-01'), vn('2028-06-02'), 1)]);
    expect(conflicts[0].days).toEqual(['2028-06-01', '2028-06-02']);
  });

  it('edit: the units this sale already took come back first (addBack)', () => {
    // stock is 1 after the sale of 2; the rental on 05/01 needs 1. Raising the sale from 2 to 2 or to 3:
    const holders = [rental('R', vn('2027-01-05'), vn('2027-01-05', 18), 1)];
    expect(sell(2, holders, 1, { addBackByProductId: new Map([[P, 2]]) }).conflicts).toEqual([]);
    const raised = sell(3, holders, 1, { addBackByProductId: new Map([[P, 2]]) });
    expect(raised.conflicts).toHaveLength(1);
    expect(raised.availableByProduct.get(P)).toBe(2);
  });
});

describe('#1856 loadSaleReservation (DB side)', () => {
  function client(rows: ScheduleExistingOrder[], stock: Record<number, number>) {
    return {
      outletStock: {
        findMany: jest.fn(async ({ where }: any) =>
          where.productId.in.filter((id: number) => stock[id] !== undefined).map((id: number) => ({ productId: id, stock: stock[id] }))
        ),
      },
      order: { findMany: jest.fn(async () => rows) },
      product: { findMany: jest.fn(async () => [{ id: P, name: 'Áo dài đỏ' }]) },
    };
  }

  it('reads the outlet stock and the rentals that may still hold a day, without the shop setting', async () => {
    const c = client(CASES.b(), { [P]: 3 });
    const result = await loadSaleReservation(c as any, { outletId: 1, items: [{ productId: P, quantity: 3 }], now: NOW });
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].productName).toBe('Áo dài đỏ');
    const where = c.order.findMany.mock.calls[0][0].where;
    expect(where).toEqual(
      expect.objectContaining({
        outletId: 1,
        orderType: 'RENT',
        status: { in: ['RESERVED', 'PICKUPED'] },
        deletedAt: null,
        orderItems: { some: { productId: { in: [P] } } },
      })
    );
    // Rentals that end today or later, plus every rental out now (overdue ones hold today)
    expect(where.OR).toEqual([{ returnPlanAt: { gte: vn('2026-12-29', 0) } }, { status: 'PICKUPED' }]);
  });

  it('no products: no query', async () => {
    const c = client([], {});
    const result = await loadSaleReservation(c as any, { outletId: 1, items: [], now: NOW });
    expect(result.conflicts).toEqual([]);
    expect(c.order.findMany).not.toHaveBeenCalled();
  });
});

describe('#1856 findEditSaleConflicts (PUT a COMPLETED sale)', () => {
  const sale = (extra: any = {}) => ({
    id: 70,
    orderType: 'SALE',
    status: 'COMPLETED',
    outletId: 1,
    pickupPlanAt: null,
    returnPlanAt: null,
    orderItems: [{ productId: P, quantity: 2, product: { name: 'Áo dài đỏ' } }],
    ...extra,
  });
  const holders = (outletId: number) => [rental('R', vn('2027-01-05'), vn('2027-01-05', 18), 1, { outletId })];
  function client(stock: number) {
    return {
      outletStock: { findMany: jest.fn(async () => [{ productId: P, stock }]) },
      order: { findMany: jest.fn(async ({ where }: any) => holders(where.outletId)) },
      product: { findMany: jest.fn(async () => []) },
    };
  }

  it('raising the units past what is left → conflict; the old units count as free', async () => {
    const c = client(1); // 3 units, this sale took 2, the rental needs 1 on 05/01
    const raised = await findEditSaleConflicts(c as any, { existingOrder: sale(), next: { orderItems: [{ productId: P, quantity: 3 }] }, now: NOW });
    expect(raised).toHaveLength(1);
    expect(raised[0]).toEqual(expect.objectContaining({ requested: 3, available: 2, days: ['2027-01-05'] }));
  });

  it('keeping or lowering the units, or a rental order, runs no query', async () => {
    const c = client(1);
    expect(await findEditSaleConflicts(c as any, { existingOrder: sale(), next: { orderItems: [{ productId: P, quantity: 2 }] }, now: NOW })).toEqual([]);
    expect(await findEditSaleConflicts(c as any, { existingOrder: sale(), next: { orderItems: [{ productId: P, quantity: 1 }] }, now: NOW })).toEqual([]);
    expect(await findEditSaleConflicts(c as any, { existingOrder: sale(), next: { notes: 'x' } as any, now: NOW })).toEqual([]);
    expect(await findEditSaleConflicts(c as any, { existingOrder: sale({ orderType: 'RENT', status: 'RESERVED' }), next: { orderItems: [{ productId: P, quantity: 5 }] }, now: NOW })).toEqual([]);
    expect(c.order.findMany).not.toHaveBeenCalled();
  });

  it('a sale not completed (old RESERVED sale) holds no stock and is not checked', async () => {
    const c = client(1);
    expect(await findEditSaleConflicts(c as any, { existingOrder: sale({ status: 'RESERVED' }), next: { orderItems: [{ productId: P, quantity: 5 }] }, now: NOW })).toEqual([]);
  });

  it('moving the sale to another outlet checks all its units there, with nothing added back', async () => {
    const c = client(2);
    const moved = await findEditSaleConflicts(c as any, { existingOrder: sale(), next: { outletId: 2 }, now: NOW });
    expect(c.order.findMany.mock.calls[0][0].where.outletId).toBe(2);
    // stock 2 at outlet 2, the rental needs 1 → 1 left, the sale moves 2
    expect(moved.map((x) => x.available)).toEqual([1]);
  });
});
