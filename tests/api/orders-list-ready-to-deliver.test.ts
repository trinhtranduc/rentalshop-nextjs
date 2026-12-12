/**
 * #1751 — optional `isReadyToDeliver=true|false` on GET /api/orders ("Đã soạn đồ" tag of Lọc & sắp xếp).
 * Spec 1–5 of .agent/changes/1751-orders-filter-tags/spec.md:
 * - the param filters the existing column; absent = the `where`, rows and `total` exactly as before (installed apps);
 * - any other value is a 400 like `itemsReceived`;
 * - it combines with status, itemsReceived, type, dates, search, scope and paging;
 * - "Đã soạn đồ" = RESERVED + ready (the flag stays true after the hand-over), "Đã nhận đồ, chưa hoàn tiền" =
 *   PICKUPED + itemsReceived (#1744).
 *
 * The orders table is an in-memory stand-in for Prisma: it evaluates the `where` that
 * `simplifiedOrders.findManyLightweight` builds. Run with TZ=UTC and TZ=Asia/Ho_Chi_Minh: the results must be identical.
 */
const matches = (row: any, where: any): boolean =>
  Object.entries(where).every(([key, cond]: [string, any]) => {
    if (cond === undefined) return true;
    if (key === 'OR') return cond.some((w: any) => matches(row, w));
    if (key === 'AND') return (Array.isArray(cond) ? cond : [cond]).every((w: any) => matches(row, w));
    if (key === 'outlet') return true; // merchant scope: every fixture row is in scope
    if (key === 'customer') return false; // search by customer: no fixture customer
    const value = row[key];
    if (cond === null) return value === null;
    if (cond instanceof Date || typeof cond !== 'object') return value === cond;
    return Object.entries(cond).every(([op, bound]: [string, any]) => {
      if (op === 'contains') return typeof value === 'string' && value.includes(bound);
      if (op === 'mode') return true;
      if (op === 'not') return bound === null ? value !== null : value !== bound;
      if (op === 'in') return (bound as any[]).includes(value);
      if (value === null || value === undefined) return false; // SQL: NULL never satisfies a range
      if (op === 'gte') return value >= bound;
      if (op === 'lte') return value <= bound;
      return true;
    });
  });

const vn = (iso: string) => new Date(`${iso}+07:00`); // Vietnam wall clock -> instant

const order = (id: number, o: Record<string, any>) => ({
  id,
  orderNumber: `90${String(id).padStart(4, '0')}`, // 900001 … 900010: no number contains another
  orderType: 'RENT',
  status: 'RESERVED',
  isReadyToDeliver: false,
  itemsReceivedAt: null,
  deletedAt: null,
  outletId: 3,
  pickupPlanAt: vn('2026-12-10T09:00:00'),
  returnPlanAt: vn('2026-12-12T09:00:00'),
  pickedUpAt: null,
  returnedAt: null,
  createdAt: vn('2026-12-01T09:00:00'),
  orderItems: [],
  customer: null,
  outlet: null,
  ...o,
});

const table = [
  // 1: booked, prepared — "Đã soạn đồ"
  order(1, { isReadyToDeliver: true }),
  // 2: booked, not prepared
  order(2, {}),
  // 3: prepared, then handed over: the flag stays true after pickup (no code clears it)
  order(3, { status: 'PICKUPED', isReadyToDeliver: true, pickedUpAt: vn('2026-12-10T09:30:00') }),
  // 4: rented out, items back, money open (#1744) — "Đã nhận đồ, chưa hoàn tiền"
  order(4, { status: 'PICKUPED', isReadyToDeliver: true, pickedUpAt: vn('2026-12-08T09:00:00'), itemsReceivedAt: vn('2026-12-09T08:00:00') }),
  // 5: received then settled: RETURNED keeps itemsReceivedAt
  order(5, { status: 'RETURNED', isReadyToDeliver: true, itemsReceivedAt: vn('2026-12-07T08:00:00'), returnedAt: vn('2026-12-07T18:00:00') }),
  // 6: booked, prepared, pickup on 11/12 00:30 Vietnam time (= 10/12 17:30Z)
  order(6, { isReadyToDeliver: true, pickupPlanAt: new Date('2026-12-10T17:30:00.000Z') }),
  // 7: cancelled after it was prepared
  order(7, { status: 'CANCELLED', isReadyToDeliver: true }),
  // 8: sale, completed
  order(8, { orderType: 'SALE', status: 'COMPLETED', pickupPlanAt: null, returnPlanAt: null }),
  // 9: booked, prepared, soft-deleted
  order(9, { isReadyToDeliver: true, deletedAt: vn('2026-12-02T10:00:00') }),
  // 10: booked, prepared, another outlet of the same shop
  order(10, { isReadyToDeliver: true, outletId: 4 }),
];

const prismaMock: any = {
  order: { findMany: jest.fn(), count: jest.fn() },
  orderItem: { groupBy: jest.fn().mockResolvedValue([]) },
  payment: { groupBy: jest.fn().mockResolvedValue([]) },
  $queryRaw: jest.fn().mockResolvedValue([]),
};
jest.mock('../../packages/database/src/client', () => ({ prisma: prismaMock }));
jest.mock('@rentalshop/utils', () => ({ removeVietnameseDiacritics: (s: string) => s }));

import { simplifiedOrders } from '../../packages/database/src/order';
import { ordersQuerySchema } from '../../packages/utils/src/core/validation-schemas';
import { getUtcRangeForDateKeys } from '../../packages/utils/src/core/date-range';
import { orderListFlagFilters } from '../../apps/api/lib/order-list-flags';

const TZ_VN = 'Asia/Ho_Chi_Minh';

beforeEach(() => {
  prismaMock.order.findMany.mockReset().mockImplementation(async ({ where, skip = 0, take }: any) => {
    const rows = table.filter((r) => matches(r, where)).sort((a, b) => a.id - b.id);
    return rows.slice(skip, take === undefined ? undefined : skip + take);
  });
  prismaMock.order.count.mockReset().mockImplementation(async ({ where }: any) => table.filter((r) => matches(r, where)).length);
});

/** The filters the route builds from a query string: zod, then the flag mapping, then the list call */
async function list(query: Record<string, string>, extra: Record<string, any> = {}) {
  const parsed = ordersQuerySchema.safeParse(query);
  if (!parsed.success) throw new Error('invalid query');
  const { status, orderType, startDate, endDate, dateField, q, page, limit } = parsed.data;
  return simplifiedOrders.findManyLightweight({
    merchantId: 2,
    status,
    orderType,
    ...(startDate ? { startDate: getUtcRangeForDateKeys({ from: startDate }, TZ_VN).start } : {}),
    ...(endDate ? { endDate: getUtcRangeForDateKeys({ from: endDate }, TZ_VN).end, exactDateRange: true } : {}),
    dateField,
    ...orderListFlagFilters(parsed.data),
    q,
    page: page || 1,
    limit: limit || 50,
    ...extra,
  } as any);
}
const ids = (res: any) => res.data.map((o: any) => o.id).sort((a: number, b: number) => a - b);
const lastWhere = () => prismaMock.order.findMany.mock.calls[prismaMock.order.findMany.mock.calls.length - 1][0].where;

describe('isReadyToDeliver query param (#1751)', () => {
  it('1. absent: the where has no isReadyToDeliver key and every live order is listed, as before', async () => {
    const res = await list({});
    expect(lastWhere()).not.toHaveProperty('isReadyToDeliver');
    expect(ids(res)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10]);
    expect(res.total).toBe(9);
  });

  it('1. true lists the prepared orders only; false the others', async () => {
    expect(ids(await list({ isReadyToDeliver: 'true' }))).toEqual([1, 3, 4, 5, 6, 7, 10]);
    expect(lastWhere().isReadyToDeliver).toBe(true);
    expect(ids(await list({ isReadyToDeliver: 'false' }))).toEqual([2, 8]);
    expect(lastWhere().isReadyToDeliver).toBe(false);
  });

  it('2. any other value is rejected by the schema (400 VALIDATION_ERROR in the route)', () => {
    for (const bad of ['yes', '1', '', 'TRUE']) {
      expect(ordersQuerySchema.safeParse({ isReadyToDeliver: bad }).success).toBe(false);
    }
    expect(ordersQuerySchema.parse({ isReadyToDeliver: 'true' }).isReadyToDeliver).toBe('true');
    expect(ordersQuerySchema.parse({}).isReadyToDeliver).toBeUndefined();
  });

  it('2. the flag mapping: strings become booleans, absent stays absent', () => {
    expect(orderListFlagFilters({})).toEqual({});
    expect(orderListFlagFilters({ isReadyToDeliver: 'true' })).toEqual({ isReadyToDeliver: true });
    expect(orderListFlagFilters({ isReadyToDeliver: 'false' })).toEqual({ isReadyToDeliver: false });
    expect(orderListFlagFilters({ itemsReceived: 'true' })).toEqual({ itemsReceived: true });
    expect(orderListFlagFilters({ itemsReceived: 'false', isReadyToDeliver: 'true' })).toEqual({ itemsReceived: false, isReadyToDeliver: true });
  });

  it('4. "Đã soạn đồ" = status=RESERVED&isReadyToDeliver=true: a prepared order already handed over is not listed', async () => {
    const res = await list({ status: 'RESERVED', isReadyToDeliver: 'true', orderType: 'RENT' });
    expect(ids(res)).toEqual([1, 6, 10]);
    expect(ids(res)).not.toContain(3); // PICKUPED, flag still true
    expect(res.total).toBe(3);
  });

  it('5. "Đã nhận đồ, chưa hoàn tiền" = status=PICKUPED&itemsReceived=true (#1744): a settled order is not listed', async () => {
    const res = await list({ status: 'PICKUPED', itemsReceived: 'true', orderType: 'RENT' });
    expect(ids(res)).toEqual([4]);
    expect(ids(res)).not.toContain(5); // RETURNED keeps itemsReceivedAt
  });

  it('3. combines with another status (the app never sends this pair; the API just ANDs)', async () => {
    expect(ids(await list({ status: 'PICKUPED', isReadyToDeliver: 'true' }))).toEqual([3, 4]);
    expect(ids(await list({ status: 'PICKUPED', isReadyToDeliver: 'true', itemsReceived: 'false' }))).toEqual([3]);
  });

  it('3. combines with the date range on Vietnam civil days', async () => {
    // pickup 11/12 00:30 VN (10/12 17:30Z) is 11/12, not 10/12
    const tenth = await list({ status: 'RESERVED', isReadyToDeliver: 'true', dateField: 'pickupPlanAt', startDate: '2026-12-10', endDate: '2026-12-10' });
    expect(ids(tenth)).toEqual([1, 10]);
    const eleventh = await list({ status: 'RESERVED', isReadyToDeliver: 'true', dateField: 'pickupPlanAt', startDate: '2026-12-11', endDate: '2026-12-11' });
    expect(ids(eleventh)).toEqual([6]);
  });

  it('3. combines with the outlet scope and search, and keeps paging and totals', async () => {
    expect(ids(await list({ status: 'RESERVED', isReadyToDeliver: 'true' }, { outletId: 3 }))).toEqual([1, 6]);
    expect(ids(await list({ status: 'RESERVED', isReadyToDeliver: 'true', q: '900001' }))).toEqual([1]);
    expect(ids(await list({ status: 'RESERVED', isReadyToDeliver: 'true', q: '900002' }))).toEqual([]); // booked, not prepared
    const p1 = await list({ status: 'RESERVED', isReadyToDeliver: 'true', page: '1', limit: '2' });
    const p2 = await list({ status: 'RESERVED', isReadyToDeliver: 'true', page: '2', limit: '2' });
    expect([p1.total, p2.total]).toEqual([3, 3]);
    expect([...ids(p1), ...ids(p2)].sort((a, b) => a - b)).toEqual([1, 6, 10]);
  });

  it('soft-deleted and cancelled orders follow their usual rules', async () => {
    expect(ids(await list({ isReadyToDeliver: 'true' }))).not.toContain(9);
    expect(ids(await list({ status: 'CANCELLED', isReadyToDeliver: 'true' }))).toEqual([7]);
  });
});
