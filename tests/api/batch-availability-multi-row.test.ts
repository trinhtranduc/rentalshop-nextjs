/**
 * #1795 POST /api/products/batch-availability: an order with several rows of the same product.
 *
 * 16/12/2026, iOS cart, BOT-023 (stock 10), 01/01/27 -> 08/01/27, quantity 1. The cart showed "Hết 06/01/27" while
 * Lịch trống said 06/01 still had 2. Order #247435 holds the product on two rows (1 + 1). The route put an order into
 * the product's list once per row, then added every row each time: n rows counted n × n (2 rows = 4 pieces).
 *
 * Right answer: the busiest day (01/01) holds 9 of 10, so 1 piece is free for the whole window, and `conflicts`
 * lists each row once.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
}));

type OrderRow = {
  id: number;
  outletId: number;
  orderType: 'RENT' | 'SALE';
  status: string;
  orderNumber: string;
  pickupPlanAt: Date | null;
  returnPlanAt: Date | null;
  deletedAt: Date | null;
  items: Array<{ productId: number; quantity: number }>;
};

const PRODUCT = 48091;
const OUTLET = 399;
const outlets = [{ id: OUTLET, name: 'Cửa hàng chính', merchantId: 395, isActive: true, isDefault: true }];
let stocks: Array<{ productId: number; outletId: number; stock: number; available: number; renting: number; isListed: boolean }> = [];
let orders: OrderRow[] = [];

const inList = (cond: any, value: any) =>
  cond === undefined || (typeof cond === 'object' && cond !== null ? cond.in === undefined || cond.in.includes(value) : cond === value);

/** The parts of an Order `where` this route uses. */
function orderMatches(o: OrderRow, w: any): boolean {
  if (w.outletId !== undefined && !inList(w.outletId, o.outletId)) return false;
  if (w.deletedAt === null && o.deletedAt !== null) return false;
  if (w.orderType !== undefined && o.orderType !== w.orderType) return false;
  if (w.status?.in && !w.status.in.includes(o.status)) return false;
  if (w.id?.not !== undefined && o.id === w.id.not) return false;
  if (w.orderItems?.some && !o.items.some((i) => inList(w.orderItems.some.productId, i.productId))) return false;
  if (w.OR) {
    const ok = w.OR.some((c: any) => {
      if (c.returnPlanAt === null) return false;
      // #1860: the branch on the real hand-over compares pickedUpAt
      const from = c.pickedUpAt ? (o as any).pickedUpAt : o.pickupPlanAt;
      return !!from && !!o.returnPlanAt && from < (c.pickedUpAt ?? c.pickupPlanAt).lt && o.returnPlanAt >= c.returnPlanAt.gte;
    });
    if (!ok) return false;
  }
  return true;
}

const mockPrisma: any = {
  outlet: {
    findFirst: jest.fn(async ({ where }: any) => outlets.find((x) => x.id === where.id) || null),
    findMany: jest.fn(async () => outlets),
  },
  product: {
    findMany: jest.fn(async ({ where }: any) =>
      (where.id.in as number[]).map((id) => ({ id, name: 'BOT-023', merchantId: 395, deletedAt: null }))
    ),
  },
  outletStock: {
    findMany: jest.fn(async ({ where }: any) =>
      stocks
        .filter((s) => inList(where.productId, s.productId) && inList(where.outletId, s.outletId))
        .map((s) => ({ ...s, outlet: outlets.find((o) => o.id === s.outletId) }))
    ),
  },
  order: {
    findMany: jest.fn(async ({ where }: any) =>
      orders
        .filter((o) => orderMatches(o, where))
        .map((o) => ({
          id: o.id,
          outletId: o.outletId,
          orderType: o.orderType,
          status: o.status,
          orderNumber: o.orderNumber,
          pickupPlanAt: o.pickupPlanAt,
          returnPlanAt: o.returnPlanAt,
          customer: null,
          outlet: outlets.find((x) => x.id === o.outletId),
          orderItems: o.items.filter((i) => inList(where.orderItems?.some?.productId, i.productId)),
        }))
    ),
  },
};
jest.mock('@rentalshop/database', () => ({
  db: {
    prisma: mockPrisma,
    outlets: { findDefaultForMerchant: jest.fn(async () => outlets[0]) },
  },
  prisma: mockPrisma,
}));

jest.mock('@rentalshop/utils', () => ({
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  formatFullName: (a?: string | null, b?: string | null) => [a, b].filter(Boolean).join(' '),
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code, message: code, error: code }),
    success: (code: string, data: any) => ({ success: true, code, data }),
    validationError: (e: any) => ({ success: false, code: 'VALIDATION_ERROR', error: e }),
  },
}));

import { POST as BATCH } from '../../apps/api/app/api/products/batch-availability/route';

const merchant = { user: { id: 3, role: 'MERCHANT', email: 'm@x' }, userScope: { merchantId: 395 } };
const req = (body: any) => ({ url: 'http://localhost/api/x', headers: { get: () => null }, json: async () => body }) as any;
const batch = (body: any): Promise<any> => BATCH(req(body)) as Promise<any>;

/** Vietnam midnight of a civil day, and its last minute. */
const start = (key: string) => new Date(`${key}T00:00:00+07:00`);
const end = (key: string) => new Date(`${key}T23:59:00+07:00`);

let nextId = 1;
const rent = (orderNumber: string, from: string, to: string, rows: number[]): OrderRow => ({
  id: nextId++,
  outletId: OUTLET,
  orderType: 'RENT',
  status: 'RESERVED',
  orderNumber,
  pickupPlanAt: start(from),
  returnPlanAt: end(to),
  deletedAt: null,
  items: rows.map((quantity) => ({ productId: PRODUCT, quantity })),
});

/** The orders of 16/12 that touch 01/01–08/01 (production read), `sl` split into rows as stored. */
const BOT_023_ORDERS = (): OrderRow[] => [
  rent('110662', '2026-12-22', '2027-01-02', [1]),
  rent('693807', '2026-12-25', '2027-01-06', [1]),
  rent('508367', '2026-12-26', '2027-01-01', [1]),
  rent('198940', '2026-12-26', '2027-01-01', [1]),
  rent('626943', '2026-12-28', '2027-01-02', [1]),
  rent('734768', '2026-12-28', '2027-01-09', [1]),
  rent('726011', '2026-12-30', '2027-01-04', [1]),
  rent('503233', '2026-12-31', '2027-01-06', [1]),
  rent('664972', '2027-01-01', '2027-01-07', [1]),
  rent('247435', '2027-01-05', '2027-01-12', [1, 1]), // two rows of the same product
  rent('608907', '2027-01-05', '2027-01-15', [1]),
  rent('227797', '2027-01-06', '2027-01-15', [1]),
];

const window = (from: string, to: string, quantity = 1) => ({
  products: [{ productId: PRODUCT, quantity }],
  startDate: start(from).toISOString(),
  endDate: end(to).toISOString(),
  outletId: OUTLET,
});

const outletOf = (res: any) => res.body.data.results[0].availabilityByOutlet[0];

beforeEach(() => {
  jest.clearAllMocks();
  nextId = 1;
  ctx = merchant;
  stocks = [{ productId: PRODUCT, outletId: OUTLET, stock: 10, available: 5, renting: 5, isListed: true }];
  orders = BOT_023_ORDERS();
});

describe('POST /api/products/batch-availability, order with several rows of one product (#1795)', () => {
  it('BOT-023 01/01–08/01: 1 piece is free (busiest day holds 9 of 10), not "hết"', async () => {
    const res = await batch(window('2027-01-01', '2027-01-08'));
    const result = res.body.data.results[0];
    expect(outletOf(res).conflictingQuantity).toBe(9);
    expect(outletOf(res).effectivelyAvailable).toBe(1);
    expect(result.totalAvailableStock).toBe(1);
    expect(result.isAvailable).toBe(true);
  });

  it('lists each row once in `conflicts`: #247435 appears twice (1 + 1), not four times', async () => {
    const res = await batch(window('2027-01-01', '2027-01-08'));
    const rows = outletOf(res).conflicts.filter((c: any) => c.orderNumber === '247435');
    expect(rows.map((c: any) => c.quantity)).toEqual([1, 1]);
    // 11 single-row orders + 2 rows of #247435
    expect(outletOf(res).conflicts).toHaveLength(13);
  });

  it('06/01 alone holds 8: 2 pieces free, quantity 2 fits and quantity 3 does not', async () => {
    const two = await batch(window('2027-01-06', '2027-01-06', 2));
    expect(outletOf(two).effectivelyAvailable).toBe(2);
    expect(two.body.data.results[0].isAvailable).toBe(true);
    const three = await batch(window('2027-01-06', '2027-01-06', 3));
    expect(three.body.data.results[0].isAvailable).toBe(false);
  });

  it('three rows of one product count 3, not 9', async () => {
    orders = [rent('900001', '2027-01-03', '2027-01-04', [1, 1, 1])];
    const res = await batch(window('2027-01-03', '2027-01-04'));
    expect(outletOf(res).conflictingQuantity).toBe(3);
    expect(outletOf(res).effectivelyAvailable).toBe(7);
    expect(outletOf(res).conflicts).toHaveLength(3);
  });

  it('an order with one row is unchanged', async () => {
    orders = [rent('900002', '2027-01-03', '2027-01-04', [2])];
    const res = await batch(window('2027-01-03', '2027-01-04'));
    expect(outletOf(res).conflictingQuantity).toBe(2);
    expect(outletOf(res).effectivelyAvailable).toBe(8);
    expect(outletOf(res).conflicts).toHaveLength(1);
  });
});
