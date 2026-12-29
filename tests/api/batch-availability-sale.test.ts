/**
 * #1856 POST /api/products/batch-availability with `forSale: true`: what the sale carts read.
 *
 * Each result also carries `saleAvailable` (units that can be sold without leaving a rental on the books short;
 * null when no rental holds the product) and `saleConflict` (the 409 conflict POST /api/orders would answer for the
 * asked quantity, or null). Without `forSale` the response has neither field (installed apps, rent carts).
 *
 * Today is 29/12/2026 (Vietnam). Run under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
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
const OTHER = 48092;
const OUTLET = 399;
const outlets = [{ id: OUTLET, name: 'Cửa hàng chính', merchantId: 395, isActive: true, isDefault: true }];
let stocks: Array<{ productId: number; outletId: number; stock: number; available: number; renting: number; isListed: boolean }> = [];
let orders: OrderRow[] = [];

const inList = (cond: any, value: any) =>
  cond === undefined || (typeof cond === 'object' && cond !== null ? cond.in === undefined || cond.in.includes(value) : cond === value);

/** The parts of an Order `where` the route and the #1856 check use. */
function orderMatches(o: OrderRow, w: any): boolean {
  if (w.id !== undefined && typeof w.id === 'number' && o.id !== w.id) return false;
  if (w.outletId !== undefined && !inList(w.outletId, o.outletId)) return false;
  if (w.deletedAt === null && o.deletedAt !== null) return false;
  if (w.orderType !== undefined && o.orderType !== w.orderType) return false;
  if (w.status?.in && !w.status.in.includes(o.status)) return false;
  if (w.id?.not !== undefined && o.id === w.id.not) return false;
  if (w.orderItems?.some && !o.items.some((i) => inList(w.orderItems.some.productId, i.productId))) return false;
  if (w.OR) {
    const ok = w.OR.some((c: any) => {
      if (c.status !== undefined && c.returnPlanAt === undefined) return o.status === c.status; // #1856: out now
      if (c.returnPlanAt?.gte && c.pickupPlanAt === undefined) return !!o.returnPlanAt && o.returnPlanAt >= c.returnPlanAt.gte;
      if (c.returnPlanAt === null) return false;
      return !!o.pickupPlanAt && !!o.returnPlanAt && o.pickupPlanAt < c.pickupPlanAt.lt && o.returnPlanAt >= c.returnPlanAt.gte;
    });
    if (!ok) return false;
  }
  return true;
}

const toRow = (o: OrderRow, where: any) => ({
  id: o.id,
  outletId: o.outletId,
  orderType: o.orderType,
  status: o.status,
  orderNumber: o.orderNumber,
  deletedAt: o.deletedAt,
  pickupPlanAt: o.pickupPlanAt,
  returnPlanAt: o.returnPlanAt,
  customer: null,
  outlet: outlets.find((x) => x.id === o.outletId),
  orderItems: o.items.filter((i) => inList(where?.orderItems?.some?.productId, i.productId)),
});

const mockPrisma: any = {
  outlet: {
    findFirst: jest.fn(async ({ where }: any) => outlets.find((x) => x.id === where.id) || null),
    findMany: jest.fn(async () => outlets),
  },
  product: {
    findMany: jest.fn(async ({ where }: any) =>
      (where.id.in as number[]).map((id) => ({ id, name: id === PRODUCT ? 'Áo dài đỏ' : 'Vest', merchantId: 395, deletedAt: null }))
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
    findMany: jest.fn(async ({ where }: any) => orders.filter((o) => orderMatches(o, where)).map((o) => toRow(o, where))),
    findFirst: jest.fn(async ({ where }: any) => {
      const o = orders.find((x) => orderMatches(x, where));
      return o ? { ...toRow(o, undefined), orderItems: o.items } : null;
    }),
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
import { freezeClock } from '../api-compat/load-route';

const merchant = { user: { id: 3, role: 'MERCHANT', email: 'm@x' }, userScope: { merchantId: 395 } };
const req = (body: any) => ({ url: 'http://localhost/api/x', headers: { get: () => null }, json: async () => body }) as any;
const batch = (body: any): Promise<any> => BATCH(req(body)) as Promise<any>;

const start = (key: string) => new Date(`${key}T00:00:00+07:00`);
const end = (key: string) => new Date(`${key}T23:59:00+07:00`);
const NOW = new Date('2026-12-29T10:00:00+07:00');

let nextId = 1;
const order = (orderNumber: string, from: string, to: string, quantity: number, extra: Partial<OrderRow> = {}): OrderRow => ({
  id: nextId++,
  outletId: OUTLET,
  orderType: 'RENT',
  status: 'RESERVED',
  orderNumber,
  pickupPlanAt: start(from),
  returnPlanAt: end(to),
  deletedAt: null,
  items: [{ productId: PRODUCT, quantity }],
  ...extra,
});

/** What the sale cart sends: today, the asked quantities, forSale */
const saleBody = (quantity: number, extra: any = {}) => ({
  products: [{ productId: PRODUCT, quantity }],
  startDate: NOW.toISOString(),
  endDate: NOW.toISOString(),
  outletId: OUTLET,
  forSale: true,
  ...extra,
});

const result = (res: any, productId = PRODUCT) => res.body.data.results.find((r: any) => r.productId === productId);

beforeAll(() => freezeClock(NOW));
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  nextId = 1;
  ctx = merchant;
  stocks = [
    { productId: PRODUCT, outletId: OUTLET, stock: 3, available: 3, renting: 0, isListed: true },
    { productId: OTHER, outletId: OUTLET, stock: 3, available: 3, renting: 0, isListed: true },
  ];
  // spec case c: 2 units 05–07/01 and 1 unit 06–08/01 → 06/01 and 07/01 hold all 3
  orders = [order('C-1', '2027-01-05', '2027-01-07', 2), order('C-2', '2027-01-06', '2027-01-08', 1)];
});

describe('#1856 batch-availability forSale', () => {
  it('saleAvailable is stock minus the busiest rental day; asking 1 gives the conflict POST would answer', async () => {
    const res = await batch(saleBody(1));
    expect(res.status).toBe(200);
    expect(result(res).saleAvailable).toBe(0);
    expect(result(res).saleConflict).toEqual({
      productId: PRODUCT,
      productName: 'Áo dài đỏ',
      requested: 1,
      available: 0,
      days: ['2027-01-06', '2027-01-07'],
      orderNumbers: ['C-1', 'C-2'],
    });
  });

  it('within what is left: saleAvailable, no conflict', async () => {
    orders = [order('D-1', '2027-01-05', '2027-01-05', 2), order('D-2', '2027-01-20', '2027-01-20', 2)];
    const res = await batch(saleBody(1));
    expect(result(res).saleAvailable).toBe(1);
    expect(result(res).saleConflict).toBeNull();
  });

  it('a product no rental holds: saleAvailable null, no conflict (sell as before)', async () => {
    const res = await batch({ ...saleBody(1), products: [{ productId: OTHER, quantity: 9 }] });
    expect(result(res, OTHER).saleAvailable).toBeNull();
    expect(result(res, OTHER).saleConflict).toBeNull();
  });

  it('an overdue rental still out holds today', async () => {
    orders = [order('LATE', '2026-12-15', '2026-12-20', 1, { status: 'PICKUPED' })];
    const res = await batch(saleBody(3));
    expect(result(res).saleAvailable).toBe(2);
    expect(result(res).saleConflict.days).toEqual(['2026-12-29']);
  });

  it('editing a COMPLETED sale (excludeOrderId): its units come back first', async () => {
    // The sale #S took 2 of 3 (stock now 1); a rental needs 1 on 05/01 → 2 can be on the sale
    stocks[0].stock = 1;
    orders = [
      order('R', '2027-01-05', '2027-01-05', 1),
      order('S', '2026-12-28', '2026-12-28', 2, { orderType: 'SALE', status: 'COMPLETED', pickupPlanAt: null, returnPlanAt: null }),
    ];
    const saleId = orders[1].id;
    const keep = await batch(saleBody(2, { excludeOrderId: saleId }));
    expect(result(keep).saleAvailable).toBe(2);
    expect(result(keep).saleConflict).toBeNull();
    const raise = await batch(saleBody(3, { excludeOrderId: saleId }));
    expect(result(raise).saleConflict).toEqual(expect.objectContaining({ requested: 3, available: 2 }));
  });

  it('without forSale: neither field, the rest unchanged', async () => {
    const withFlag = await batch(saleBody(1));
    const withoutFlag = await batch({ ...saleBody(1), forSale: undefined });
    const plain = result(withoutFlag);
    expect('saleAvailable' in plain).toBe(false);
    expect('saleConflict' in plain).toBe(false);
    const { saleAvailable, saleConflict, ...rest } = result(withFlag);
    expect(rest).toEqual(plain);
  });
});
