/**
 * #1860 Units left per day use the real hand-over and receive dates (owner 31/12/2026: "nếu có book hoặc trả thực tế
 * thì dùng ngày đó").
 *
 * Shop chat 31/12: a product with 3 units, all 3 rented. Order #664972 was booked for 01/01 and handed over early,
 * 31/12 15:04. The product page still said "31/12: 1": every count held a rental from its planned pickup day.
 *
 * Rules (spec `.agent/changes/1860-real-pickup-return-days/spec.md`):
 * 1. A PICKUPED order with `pickedUpAt` holds from the Vietnam day of `pickedUpAt`.
 * 2. A PICKUPED order without `pickedUpAt` holds from `pickupPlanAt`.
 * 3. A RESERVED order holds from `pickupPlanAt`, even with a left-over `pickedUpAt`.
 * 4. An order whose items came back (#1744 `itemsReceivedAt`) holds nothing.
 * 5. Every count agrees: product calendar, single / legacy / batch availability, other branches, product list,
 *    public shop days, the #518 overlap check.
 *
 * The fake Prisma below applies each `where` (OR / AND, null, in, not, lt, gte, …) and returns only the selected
 * fields, so a query that forgets to load an order or a field fails here as it would on Postgres.
 * Run under TZ=UTC and TZ=Asia/Ho_Chi_Minh: same result.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
}));

type Item = { productId: number; quantity: number };
type OrderRow = {
  id: number;
  orderNumber: string;
  outletId: number;
  orderType: 'RENT' | 'SALE';
  status: string;
  deletedAt: Date | null;
  createdAt: Date;
  pickupPlanAt: Date | null;
  returnPlanAt: Date | null;
  pickedUpAt: Date | null;
  itemsReceivedAt: Date | null;
  customerId: number | null;
  items: Item[];
};

/** A Vietnam wall-clock time. */
const vn = (local: string) => new Date(`${local}+07:00`);

let nextId = 1;
function rent(
  orderNumber: string,
  productId: number,
  status: 'RESERVED' | 'PICKUPED',
  plan: [string, string],
  real: { pickedUpAt?: string; itemsReceivedAt?: string } = {},
  outletId = 1
): OrderRow {
  return {
    id: nextId++,
    orderNumber,
    outletId,
    orderType: 'RENT',
    status,
    deletedAt: null,
    createdAt: vn('2026-12-01T10:00:00'),
    pickupPlanAt: vn(plan[0]),
    returnPlanAt: vn(plan[1]),
    pickedUpAt: real.pickedUpAt ? vn(real.pickedUpAt) : null,
    itemsReceivedAt: real.itemsReceivedAt ? vn(real.itemsReceivedAt) : null,
    customerId: null,
    items: [{ productId, quantity: 1 }],
  };
}

/** P11 is the shop's product (3 units); P12–P14 cover the other rules (1 unit each). */
const ORDERS: OrderRow[] = [
  rent('292827', 11, 'PICKUPED', ['2026-12-23T13:39:00', '2027-01-06T18:00:00'], { pickedUpAt: '2026-12-23T13:39:00' }),
  rent('199535', 11, 'PICKUPED', ['2026-12-27T18:40:00', '2027-01-02T18:00:00'], { pickedUpAt: '2026-12-27T18:40:00' }),
  // booked for 01/01, handed over a day early
  rent('664972', 11, 'PICKUPED', ['2027-01-01T10:00:00', '2027-01-07T18:00:00'], { pickedUpAt: '2026-12-31T15:04:00' }),
  // items came back 31/12, money not settled yet (#1744)
  rent('555001', 12, 'PICKUPED', ['2026-12-28T10:00:00', '2027-01-03T18:00:00'], {
    pickedUpAt: '2026-12-28T10:00:00',
    itemsReceivedAt: '2026-12-31T09:00:00',
  }),
  // booked for 29/12, handed over late on 31/12
  rent('555002', 13, 'PICKUPED', ['2026-12-29T10:00:00', '2027-01-02T18:00:00'], { pickedUpAt: '2026-12-31T08:00:00' }),
  // not handed over; a left-over pickedUpAt must not move it
  rent('555003', 14, 'RESERVED', ['2027-01-02T10:00:00', '2027-01-03T18:00:00'], { pickedUpAt: '2026-12-30T10:00:00' }),
];

const MERCHANT = 2;
const OUTLETS = [
  { id: 1, name: 'Cửa hàng chính', address: null, merchantId: MERCHANT, isActive: true, isDefault: true },
  { id: 3, name: 'Chi nhánh 2', address: null, merchantId: MERCHANT, isActive: true, isDefault: false },
];
const PRODUCTS = [11, 12, 13, 14].map((id) => ({ id, name: `P${id}`, merchantId: MERCHANT, deletedAt: null }));
const STOCKS = [
  { productId: 11, stock: 3 },
  { productId: 12, stock: 1 },
  { productId: 13, stock: 1 },
  { productId: 14, stock: 1 },
].flatMap(({ productId, stock }) => [
  { productId, outletId: 1, stock, available: stock, renting: 0, isListed: true },
  // the asking branch of "Chi nhánh khác còn N" has none
  { productId, outletId: 3, stock: 0, available: 0, renting: 0, isListed: true },
]);

// ---------------------------------------------------------------------------------------------------------------
// Fake Prisma: applies `where`, honours `select`
// ---------------------------------------------------------------------------------------------------------------

function holds(value: any, cond: any): boolean {
  if (cond === undefined) return true;
  if (cond === null) return value === null || value === undefined;
  if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
  if (typeof cond === 'object' && !Array.isArray(cond)) {
    if ('in' in cond && cond.in !== undefined && !cond.in.includes(value)) return false;
    if ('not' in cond && cond.not !== undefined) {
      if (cond.not === null ? value === null || value === undefined : value === cond.not) return false;
    }
    if ('lt' in cond && !(value != null && value < cond.lt)) return false;
    if ('lte' in cond && !(value != null && value <= cond.lte)) return false;
    if ('gt' in cond && !(value != null && value > cond.gt)) return false;
    if ('gte' in cond && !(value != null && value >= cond.gte)) return false;
    return true;
  }
  return value === cond;
}

function matches(row: any, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, cond]: [string, any]) => {
    if (cond === undefined) return true;
    if (key === 'OR') return cond.some((w: any) => matches(row, w));
    if (key === 'AND') return (Array.isArray(cond) ? cond : [cond]).every((w: any) => matches(row, w));
    if (key === 'NOT') return !(Array.isArray(cond) ? cond : [cond]).some((w: any) => matches(row, w));
    if (key === 'orderItems') return !cond.some || row.items.some((i: Item) => holds(i.productId, cond.some.productId));
    if (!(key in row)) throw new Error(`fake row has no column "${key}"`);
    return holds(row[key], cond);
  });
}

function projectOrder(row: OrderRow, args: any) {
  const shape = args.select ?? args.include ?? {};
  const itemsWhere = shape.orderItems?.where?.productId;
  const orderItems = row.items
    .filter((i) => holds(i.productId, itemsWhere))
    .map((i) => ({ ...i, rentalDays: 1, product: PRODUCTS.find((p) => p.id === i.productId) }));
  const relations: Record<string, any> = {
    orderItems,
    outlet: OUTLETS.find((o) => o.id === row.outletId),
    customer: null,
    createdBy: null,
    _count: { payments: 0 },
  };
  if (args.select) {
    const out: any = {};
    for (const [key, on] of Object.entries(args.select)) {
      if (!on) continue;
      out[key] = key in relations ? relations[key] : (row as any)[key];
    }
    return out;
  }
  const { items: _items, ...columns } = row;
  return { ...columns, ...relations };
}

function pick(row: any, select: any) {
  if (!select) return row;
  return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]]));
}

let orders: OrderRow[] = [];
const stockRow = (s: (typeof STOCKS)[number]) => ({ ...s, outlet: OUTLETS.find((o) => o.id === s.outletId) });

const mockPrisma: any = {
  order: {
    findMany: jest.fn(async (args: any = {}) => orders.filter((o) => matches(o, args.where)).map((o) => projectOrder(o, args))),
  },
  outletStock: {
    findFirst: jest.fn(async ({ where }: any) => {
      const s = STOCKS.find((row) => matches(row, where));
      return s ? stockRow(s) : null;
    }),
    findMany: jest.fn(async ({ where, select }: any) => STOCKS.filter((row) => matches(row, where)).map((s) => pick(stockRow(s), select))),
  },
  product: {
    findMany: jest.fn(async ({ where, select }: any) => PRODUCTS.filter((row) => matches(row, where)).map((p) => pick(p, select))),
  },
  outlet: {
    findFirst: jest.fn(async ({ where, select }: any) => {
      const o = OUTLETS.find((row) => matches(row, where));
      return o ? pick(o, select) : null;
    }),
    findMany: jest.fn(async ({ where, select }: any = {}) => OUTLETS.filter((row) => matches(row, where)).map((o) => pick(o, select))),
  },
};

jest.mock('@rentalshop/database', () => ({
  db: {
    prisma: mockPrisma,
    products: {
      findById: jest.fn(async (id: number) => ({ id, name: `P${id}`, merchant: { id: 2 } })),
    },
    outlets: { findDefaultForMerchant: jest.fn(async () => ({ id: 1, name: 'Cửa hàng chính' })) },
  },
  prisma: mockPrisma,
}));

jest.mock('@rentalshop/utils', () => ({
  handleApiError: (e: any) => ({ response: { success: false, message: String(e?.stack ?? e) }, statusCode: 500 }),
  formatFullName: (a?: string | null, b?: string | null) => [a, b].filter(Boolean).join(' '),
  parseProductImages: () => [],
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code }),
    success: (code: string, data: any) => ({ success: true, code, data }),
    validationError: (e: any) => ({ success: false, code: 'VALIDATION_ERROR', error: e }),
  },
}));

import {
  calendarDayAvailability,
  getAvailabilityCivilRangeBounds,
  orderOverlapsAvailabilityBounds,
  peakHeldInWindow,
} from '../../apps/api/lib/availability-calendar-days';
import { findScheduleConflicts } from '../../apps/api/lib/schedule-conflict';
import { loadSaleReservation, loadScheduleConflicts } from '../../apps/api/lib/schedule-conflict-check';
import { loadProductDays, loadProductsDays } from '../../apps/api/lib/booking-requests';
import { batchTodayEffectiveAvailability } from '../../apps/api/lib/product-list-effective-availability';
import { freeByDay, toHolders } from '../../apps/client/app/availability/availability-model';
import { toAvailabilityCivilDateKey } from '../../apps/api/lib/availability-calendar-days';
import { GET as CALENDAR } from '../../apps/api/app/api/products/[id]/availability-calendar/route';
import { GET as SINGLE } from '../../apps/api/app/api/products/[id]/availability/route';
import { GET as LEGACY } from '../../apps/api/app/api/products/availability/route';
import { POST as BATCH } from '../../apps/api/app/api/products/batch-availability/route';
import { POST as OTHER_OUTLETS } from '../../apps/api/app/api/products/other-outlets-availability/route';

const getReq = (path: string) => ({ url: `http://localhost${path}`, headers: { get: () => null } }) as any;
const postReq = (body: any) => ({ url: 'http://localhost/api/x', headers: { get: () => null }, json: async () => body }) as any;
/** Units left per day, in day order. */
const left = (days: Array<{ available: number }>) => days.map((d) => d.available);
/** The model input for one product, as a route maps a loaded order. */
const modelOrders = (productId: number) =>
  ORDERS.filter((o) => o.items[0].productId === productId).map((o) => ({
    pickupPlanAt: o.pickupPlanAt,
    returnPlanAt: o.returnPlanAt,
    pickedUpAt: o.pickedUpAt,
    status: o.status,
    itemsReceivedAt: o.itemsReceivedAt,
    quantity: 1,
  }));
/** One Vietnam day as the apps send it. */
const dayWindow = (ymd: string) => ({
  startDate: vn(`${ymd}T00:00:00`).toISOString(),
  endDate: vn(`${ymd}T23:59:00`).toISOString(),
});

beforeAll(() => {
  // 31/12/2026 16:16 in Vietnam, when the shop asked
  jest.useFakeTimers({ now: vn('2026-12-31T16:16:00'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  orders = ORDERS.map((o) => ({ ...o, items: o.items.map((i) => ({ ...i })) }));
  ctx = { user: { id: 3, role: 'MERCHANT', email: 'm@x' }, userScope: { merchantId: MERCHANT } };
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('the day model (rules 1–4)', () => {
  it('the shop case: the order handed over 31/12 holds 31/12, so 31/12 has 0 of 3 left', () => {
    const days = calendarDayAvailability({ stock: 3, orders: modelOrders(11), fromYmd: '2026-12-31', toYmd: '2027-01-05' });
    expect(left(days)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it('items received 31/12 hold nothing, like a returned order', () => {
    const days = calendarDayAvailability({ stock: 1, orders: modelOrders(12), fromYmd: '2026-12-31', toYmd: '2027-01-05' });
    expect(left(days)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('a late hand-over holds from the real day, not the booked one', () => {
    const days = calendarDayAvailability({ stock: 1, orders: modelOrders(13), fromYmd: '2026-12-29', toYmd: '2027-01-02' });
    expect(left(days)).toEqual([1, 1, 0, 0, 0]);
  });

  it('a RESERVED order keeps its planned day even with a left-over pickedUpAt', () => {
    const days = calendarDayAvailability({ stock: 1, orders: modelOrders(14), fromYmd: '2026-12-31', toYmd: '2027-01-03' });
    expect(left(days)).toEqual([1, 1, 0, 0]);
  });

  it('a PICKUPED order without pickedUpAt (old rows) holds from its planned day', () => {
    const old = { ...modelOrders(11)[2], pickedUpAt: null };
    const days = calendarDayAvailability({ stock: 1, orders: [old], fromYmd: '2026-12-31', toYmd: '2027-01-01' });
    expect(left(days)).toEqual([1, 0]);
  });

  it('overlap and peak helpers use the same rule', () => {
    const dec31 = getAvailabilityCivilRangeBounds('2026-12-31', '2026-12-31')!;
    const [, , early] = modelOrders(11);
    const [received] = modelOrders(12);
    expect(orderOverlapsAvailabilityBounds(early, dec31)).toBe(true);
    expect(orderOverlapsAvailabilityBounds(received, dec31)).toBe(false);
    expect(peakHeldInWindow({ orders: modelOrders(11), fromYmd: '2026-12-31', toYmd: '2026-12-31' })).toBe(3);
    expect(peakHeldInWindow({ orders: modelOrders(12), fromYmd: '2026-12-31', toYmd: '2026-12-31' })).toBe(0);
  });
});

describe('every count agrees (rule 5)', () => {
  it('GET /api/products/[id]/availability-calendar: 31/12 has 0 left, a received order frees its unit', async () => {
    const strip = (await CALENDAR(getReq('/api/products/11/availability-calendar?from=2026-12-31&to=2027-01-05&outletId=1'), {
      params: { id: '11' },
    })) as any;
    expect(strip.status).toBe(200);
    expect(left(strip.body.data.days)).toEqual([0, 0, 0, 1, 1, 1]);

    // one day only: the early order's planned pickup (01/01) is after the window, it must still be loaded
    const one = (await CALENDAR(getReq('/api/products/11/availability-calendar?from=2026-12-31&to=2026-12-31&outletId=1'), {
      params: { id: '11' },
    })) as any;
    expect(left(one.body.data.days)).toEqual([0]);

    const received = (await CALENDAR(getReq('/api/products/12/availability-calendar?from=2026-12-31&to=2027-01-05&outletId=1'), {
      params: { id: '12' },
    })) as any;
    expect(left(received.body.data.days)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('GET /api/products/[id]/availability?date=2026-12-31: nothing left of P11, P12 free again', async () => {
    const p11 = (await SINGLE(getReq('/api/products/11/availability?date=2026-12-31&outletId=1'), { params: { id: '11' } })) as any;
    expect(p11.status).toBe(200);
    expect(p11.body.data.totalAvailableStock).toBe(0);
    expect(p11.body.data.isAvailable).toBe(false);

    const p12 = (await SINGLE(getReq('/api/products/12/availability?date=2026-12-31&outletId=1'), { params: { id: '12' } })) as any;
    expect(p12.body.data.totalAvailableStock).toBe(1);
  });

  it('GET /api/products/availability (legacy): same numbers', async () => {
    const p11 = (await LEGACY(getReq('/api/products/availability?productId=11&date=2026-12-31&outletId=1'))) as any;
    expect(p11.status).toBe(200);
    expect(p11.body.data.summary.totalAvailable).toBe(0);

    const p12 = (await LEGACY(getReq('/api/products/availability?productId=12&date=2026-12-31&outletId=1'))) as any;
    expect(p12.body.data.summary.totalAvailable).toBe(1);
  });

  it('POST /api/products/batch-availability (carts): 31/12 has 0 of P11, 1 of P12', async () => {
    const res = (await BATCH(
      postReq({
        products: [
          { productId: 11, quantity: 1 },
          { productId: 12, quantity: 1 },
        ],
        outletId: 1,
        ...dayWindow('2026-12-31'),
      })
    )) as any;
    expect(res.status).toBe(200);
    const byId = new Map(res.body.data.results.map((r: any) => [r.productId, r]));
    expect((byId.get(11) as any).totalAvailableStock).toBe(0);
    expect((byId.get(11) as any).isAvailable).toBe(false);
    expect((byId.get(12) as any).totalAvailableStock).toBe(1);
  });

  it('POST /api/products/other-outlets-availability: "Cửa hàng chính" is not offered for P11, is for P12', async () => {
    const res = (await OTHER_OUTLETS(
      postReq({
        products: [{ productId: 11 }, { productId: 12 }],
        outletId: 3,
        ...dayWindow('2026-12-31'),
      })
    )) as any;
    expect(res.status).toBe(200);
    const byId = new Map(res.body.data.results.map((r: any) => [r.productId, r.outlets]));
    expect(byId.get(11)).toEqual([]);
    expect(byId.get(12)).toEqual([{ outletId: 1, outletName: 'Cửa hàng chính', available: 1 }]);
  });

  it('product list "còn hôm nay": P11 0, P12 1, P13 0, P14 1', async () => {
    const today = await batchTodayEffectiveAvailability([{ id: 11 }, { id: 12 }, { id: 13 }, { id: 14 }], 1, '2026-12-31');
    expect(Object.fromEntries(today)).toEqual({ 11: 0, 12: 1, 13: 0, 14: 1 });
  });

  it('public shop days (loadProductDays / loadProductsDays)', async () => {
    const one = await loadProductDays(mockPrisma, { productId: 11, outletId: 1, fromYmd: '2026-12-31', toYmd: '2026-12-31' });
    expect(left(one)).toEqual([0]);

    const many = await loadProductsDays(mockPrisma, { productIds: [11, 12, 13, 14], outletId: 1, fromYmd: '2026-12-29', toYmd: '2027-01-05' });
    expect(left(many.get(11)!)).toEqual([1, 1, 0, 0, 0, 1, 1, 1]);
    expect(left(many.get(12)!)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(left(many.get(13)!)).toEqual([1, 1, 0, 0, 0, 1, 1, 1]);
    expect(left(many.get(14)!)).toEqual([1, 1, 1, 1, 0, 0, 1, 1]);
  });

  it('#518 overlap check (shop has overlap off): a new rental of P11 on 31/12 is refused, one of P12 goes through', async () => {
    const client = { order: mockPrisma.order, outletStock: mockPrisma.outletStock, product: mockPrisma.product };
    const tonight = { outletId: 1, pickupPlanAt: vn('2026-12-31T18:00:00'), returnPlanAt: vn('2026-12-31T21:00:00') };

    const p11 = await loadScheduleConflicts(client as any, { ...tonight, items: [{ productId: 11, quantity: 1, productName: 'P11' }] });
    expect(p11).toEqual([
      expect.objectContaining({ productId: 11, days: ['2026-12-31'], available: 0, orderNumbers: ['199535', '292827', '664972'] }),
    ]);

    const p12 = await loadScheduleConflicts(client as any, { ...tonight, items: [{ productId: 12, quantity: 1, productName: 'P12' }] });
    expect(p12).toEqual([]);

    // the pure check on already-loaded orders gives the same answer
    const pure = findScheduleConflicts({
      ...tonight,
      items: [{ productId: 11, quantity: 1 }],
      stockByProductId: { 11: 3 },
      existingOrders: ORDERS.filter((o) => o.items[0].productId === 11).map((o) => ({ ...o, orderItems: o.items })),
    });
    expect(pure.map((c) => c.days)).toEqual([['2026-12-31']]);
  });

  it('#1856 sale check: a received rental no longer blocks selling its unit; P11 stays fully booked', async () => {
    const client = { order: mockPrisma.order, outletStock: mockPrisma.outletStock, product: mockPrisma.product };
    const now = vn('2026-12-31T16:16:00');

    const p12 = await loadSaleReservation(client as any, { outletId: 1, items: [{ productId: 12, quantity: 1, productName: 'P12' }], now });
    expect(p12.conflicts).toEqual([]);

    const p11 = await loadSaleReservation(client as any, { outletId: 1, items: [{ productId: 11, quantity: 1, productName: 'P11' }], now });
    expect(p11.conflicts).toEqual([expect.objectContaining({ productId: 11, available: 0 })]);
    expect(p11.availableByProduct.get(11)).toBe(0);
  });

  it('#1856 sale check: an early hand-over holds from its real day (2 units: one booked tonight, one handed over early)', async () => {
    const local = [
      rent('900001', 15, 'RESERVED', ['2026-12-31T18:00:00', '2026-12-31T21:00:00']),
      // booked for 02/01, handed over 31/12
      rent('900002', 15, 'PICKUPED', ['2027-01-02T10:00:00', '2027-01-03T18:00:00'], { pickedUpAt: '2026-12-31T15:04:00' }),
    ];
    const client = {
      order: { findMany: async (args: any) => local.filter((o) => matches(o, args.where)).map((o) => projectOrder(o, args)) },
      outletStock: { findMany: async () => [{ productId: 15, stock: 2 }] },
      product: { findMany: async () => [] },
    };
    const sale = await loadSaleReservation(client as any, {
      outletId: 1,
      items: [{ productId: 15, quantity: 1, productName: 'P15' }],
      now: vn('2026-12-31T16:16:00'),
    });
    expect(sale.conflicts).toEqual([expect.objectContaining({ productId: 15, available: 0, days: ['2026-12-31'] })]);
    expect(sale.availableByProduct.get(15)).toBe(0);
  });
});

describe('web "Kiểm tra hàng trống" counts the days itself from GET /api/orders?productId= (rule 5)', () => {
  // the order list JSON: dates as ISO strings, the #1744 / hand-over fields included (findManyLightweight)
  const raw = (productId: number): any[] =>
    ORDERS.filter((o) => o.items[0].productId === productId).map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      orderType: o.orderType,
      pickupPlanAt: o.pickupPlanAt?.toISOString() ?? null,
      returnPlanAt: o.returnPlanAt?.toISOString() ?? null,
      pickedUpAt: o.pickedUpAt?.toISOString() ?? null,
      itemsReceivedAt: o.itemsReceivedAt?.toISOString() ?? null,
      orderItems: o.items,
    }));
  const toDayKey = (iso: string) => toAvailabilityCivilDateKey(new Date(iso));
  const days = (from: string, n: number) =>
    Array.from({ length: n }, (_, i) => toAvailabilityCivilDateKey(new Date(vn(`${from}T12:00:00`).getTime() + i * 86_400_000)));
  const free = (productId: number, stock: number, from: string, n: number) => {
    const strip = days(from, n);
    return freeByDay(stock, toHolders(raw(productId), productId, { from: strip[0], to: strip[n - 1] }, toDayKey), strip);
  };

  it('the shop case: 0 left on 31/12, and the early order\'s bar starts on 31/12', () => {
    expect(free(11, 3, '2026-12-31', 6)).toEqual([0, 0, 0, 1, 1, 1]);
    const early = toHolders(raw(11), 11, { from: '2026-12-31', to: '2027-01-05' }, toDayKey).find((h) => h.orderNumber === '664972');
    expect(early?.pickupKey).toBe('2026-12-31');
  });

  it('received items free the unit; a RESERVED order keeps its planned day', () => {
    expect(free(12, 1, '2026-12-31', 6)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(free(13, 1, '2026-12-29', 5)).toEqual([1, 1, 0, 0, 0]);
    expect(free(14, 1, '2026-12-31', 4)).toEqual([1, 1, 0, 0]);
  });
});
