/**
 * #1767 PUT /api/orders/:id (route over a mocked db) with the shop setting "Cho chọn ngày quá khứ" off (the default):
 * an edit may not MOVE a rental's pickup to a Vietnam day before today (400 PICKUP_DATE_IN_PAST, nothing written).
 * The day the order already has stays editable (compared as Vietnam day keys: iOS rewrites the instant to the start of
 * the day on edit). Gia hạn and status bodies send no pickup and are not touched; a SALE is never checked.
 * "Now" is 12/12/2026 10:00 in Vietnam. Run under TZ=UTC and TZ=Asia/Ho_Chi_Minh (spec cases 14–26).
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
}));

const mockDb = {
  merchants: { findById: jest.fn() },
  orders: { findById: jest.fn(), update: jest.fn(), findByIdDetail: jest.fn() },
  outlets: { findById: jest.fn() },
  products: { findById: jest.fn() },
  customers: { findById: jest.fn() },
};
const mockMerchantRow = { settings: null as unknown, allowOverlappingOrders: true };
const mockFindMerchant = jest.fn(async (_args: any) => mockMerchantRow);
jest.mock('@rentalshop/database', () => ({
  db: Object.assign(mockDb, { prisma: { merchant: { findUnique: (args: any) => mockFindMerchant(args) } } }),
  prisma: { $transaction: jest.fn() },
}));
jest.mock('@rentalshop/utils', () => ({
  ...jest.requireActual('../../packages/utils/src/core/legacy-plan-days'),
  ...jest.requireActual('../../packages/utils/src/core/block-pricing'),
  countRentalDays: jest.requireActual('../../packages/utils/src/core/rental-days').countRentalDays,
  ResponseBuilder: { error: (code: string) => ({ success: false, code, message: code, error: code }) },
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  formatFullName: (a: string, b: string) => [a, b].filter(Boolean).join(' '),
  parseProductImages: () => [],
  generateStagingKey: jest.fn(),
  generateFileName: jest.fn(),
  splitKeyIntoParts: jest.fn(),
  extractStagingKeysFromUrls: () => [],
  mapStagingUrlsToProductionUrls: (a: any) => a,
}));
jest.mock('@rentalshop/utils/server', () => ({
  uploadToS3: jest.fn(),
  commitStagingFiles: jest.fn(),
  createAuditHelper: () => ({ logUpdate: jest.fn(() => Promise.resolve()) }),
}));
jest.mock('@rentalshop/loyalty', () => ({
  adjustRedeemOnOrderEdit: jest.fn(),
  calculateAmountDue: jest.fn().mockReturnValue(0),
  getLoyaltyProgram: jest.fn(),
  handleLoyaltyOnCancel: jest.fn(),
  merchantHasLoyaltyFeature: jest.fn().mockResolvedValue(false),
}));
jest.mock('../../apps/api/lib/image-compression', () => ({
  ...jest.requireActual('../../apps/api/lib/image-compression'),
  compressImageTo1MB: jest.fn(),
}));
jest.mock('../../apps/api/lib/push-notifications', () => ({ notifyOutletOrderEvent: jest.fn() }));

import { PUT } from '../../apps/api/app/api/orders/[orderId]/route';

/** 12/12/2026 10:00 in Vietnam */
const NOW = new Date('2026-12-12T03:00:00.000Z');
const staff = { user: { id: 9, role: 'OUTLET_STAFF', merchantId: 2, outletId: 1, email: 's@x' }, userScope: { merchantId: 2, outletId: 1 } };
const line = { id: 1, productId: 11, quantity: 1, unitPrice: 150000, totalPrice: 150000, deposit: 0, notes: null, rentalDays: 1, pricingType: 'FIXED', pricingOptionId: null, pricingSnapshot: null };

/** Order A: a rental picked up 05/12 10:00 VN (past), return 08/12 */
const ORDER_A = { pickupPlanAt: new Date('2026-12-05T03:00:00.000Z'), returnPlanAt: new Date('2026-12-08T03:00:00.000Z') };
/** Order B: a rental for 14/12 → 16/12 (future) */
const ORDER_B = { pickupPlanAt: new Date('2026-12-14T03:00:00.000Z'), returnPlanAt: new Date('2026-12-16T03:00:00.000Z') };

function put(body: any): any {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  return { url: 'http://localhost/api/orders/5', headers: { get: (k: string) => h[k.toLowerCase()] ?? null }, json: async () => body };
}

function givenOrder(order: any = {}) {
  const base = {
    id: 5, orderNumber: '123456', outletId: 1, customerId: null, orderType: 'RENT', status: 'RESERVED',
    ...ORDER_A, totalAmount: 150000, discountType: null, discountValue: 0, discountAmount: 0, orderItems: [line], ...order,
  };
  mockDb.orders.findById.mockResolvedValue(base);
  mockDb.orders.findByIdDetail.mockImplementation(async () => ({ ...base, outlet: { name: 'Outlet 1' }, payments: [] }));
}

async function send(body: any) {
  const res: any = await PUT(put(body), { params: { orderId: '5' } });
  return { res, code: res.body?.code ?? res.body?.error?.code, written: mockDb.orders.update.mock.calls.length > 0 };
}

/** Reads of the shop's `settings` column (the #1767 check; other merchant reads select other columns) */
const settingsReads = () => mockFindMerchant.mock.calls.filter(([args]) => args?.select?.settings === true);

beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.setSystemTime(NOW);
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  ctx = staff;
  mockMerchantRow.settings = null;
  mockDb.outlets.findById.mockImplementation(async (id: number) => ({ id, merchantId: 2 }));
  mockDb.merchants.findById.mockResolvedValue({ id: 2, currency: 'VND', timezone: 'Asia/Ho_Chi_Minh' });
  mockDb.orders.update.mockImplementation(async (_id: number, data: any) => ({ id: 5, ...data }));
  mockDb.products.findById.mockImplementation(async (id: number) => ({ id, merchantId: 2, pricingOptions: [] }));
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('#1767 setting off: an order whose pickup day is already past stays editable', () => {
  it('14: no pickup in the body (notes, lines, return day): saved, no setting read', async () => {
    givenOrder();
    const { res, written } = await send({ notes: 'Khách hẹn trả sau', returnPlanAt: '2026-12-14T03:00:00.000Z', orderItems: [{ productId: 11, quantity: 2, unitPrice: 150000 }] });
    expect(res.status).toBe(200);
    expect(written).toBe(true);
    expect(settingsReads()).toHaveLength(0);
  });

  it.each([
    ['15: the start of the same Vietnam day (iOS rewrites it on edit)', '2026-12-04T17:00:00.000Z'],
    ['16: the same instant', '2026-12-05T03:00:00.000Z'],
    ['16: the same day as a day key', '2026-12-05'],
    ['the last second of the same Vietnam day', '2026-12-05T16:59:59.000Z'],
  ])('%s: not a change, saved', async (_name, pickup) => {
    givenOrder();
    const { res, written } = await send({ pickupPlanAt: pickup, returnPlanAt: '2026-12-08T03:00:00.000Z', notes: 'x' });
    expect(res.status).toBe(200);
    expect(written).toBe(true);
  });

  it('17: moved to another past day (06/12): 400 PICKUP_DATE_IN_PAST, nothing written', async () => {
    givenOrder();
    const { res, code, written } = await send({ pickupPlanAt: '2026-12-06T03:00:00.000Z', returnPlanAt: '2026-12-08T03:00:00.000Z' });
    expect(res.status).toBe(400);
    expect(code).toBe('PICKUP_DATE_IN_PAST');
    expect(written).toBe(false);
    expect(settingsReads()).toEqual([[expect.objectContaining({ where: { id: 2 }, select: { settings: true } })]]);
  });

  it('17: moved one second before its Vietnam day (04/12 23:59:59 VN): a change to a past day, refused', async () => {
    givenOrder();
    const { res, written } = await send({ pickupPlanAt: '2026-12-04T16:59:59.000Z' });
    expect(res.status).toBe(400);
    expect(written).toBe(false);
  });

  it.each([
    ['18: today 00:10 VN (11/12 17:10Z: the UTC date is still yesterday)', '2026-12-11T17:10:00.000Z'],
    ['18: today as a day key', '2026-12-12'],
    ['19: tomorrow', '2026-12-13T03:00:00.000Z'],
  ])('%s: saved', async (_name, pickup) => {
    givenOrder();
    const { res, written } = await send({ pickupPlanAt: pickup, returnPlanAt: '2026-12-15T03:00:00.000Z' });
    expect(res.status).toBe(200);
    expect(written).toBe(true);
  });
});

describe('#1767 setting off: an order picked up later (14/12)', () => {
  it('20: moved to yesterday 23:30 VN (11/12 16:30Z): refused', async () => {
    givenOrder(ORDER_B);
    const { res, code, written } = await send({ pickupPlanAt: '2026-12-11T16:30:00.000Z' });
    expect(res.status).toBe(400);
    expect(code).toBe('PICKUP_DATE_IN_PAST');
    expect(written).toBe(false);
  });

  it('20: moved to UTC midnight of yesterday (11/12 00:00Z = 07:00 VN on 11/12): refused', async () => {
    givenOrder(ORDER_B);
    const { res } = await send({ pickupPlanAt: '2026-12-11T00:00:00.000Z' });
    expect(res.status).toBe(400);
  });

  it('21: moved to today 00:10 VN (11/12 17:10Z): saved', async () => {
    givenOrder(ORDER_B);
    const { res, written } = await send({ pickupPlanAt: '2026-12-11T17:10:00.000Z' });
    expect(res.status).toBe(200);
    expect(written).toBe(true);
  });
});

describe('#1767 bodies that are not touched', () => {
  it('22: Gia hạn {returnPlanAt, rentalDuration, totalAmount} on a past order: saved, no setting read', async () => {
    givenOrder({ status: 'PICKUPED' });
    const { res, written } = await send({ returnPlanAt: '2026-12-15T16:59:59.000Z', rentalDuration: 11, totalAmount: 200000 });
    expect(res.status).toBe(200);
    expect(written).toBe(true);
    expect(settingsReads()).toHaveLength(0);
  });

  it('23: Giao đồ {status: PICKUPED} on a past order: saved', async () => {
    givenOrder();
    const { res, written } = await send({ status: 'PICKUPED' });
    expect(res.status).toBe(200);
    expect(written).toBe(true);
  });

  it('24: a SALE order is never checked', async () => {
    givenOrder({ orderType: 'SALE', status: 'COMPLETED', pickupPlanAt: null, returnPlanAt: null });
    const { res } = await send({ pickupPlanAt: '2026-12-06T03:00:00.000Z', notes: 'x' });
    expect(res.status).toBe(200);
    expect(settingsReads()).toHaveLength(0);
  });

  it('26: pickupPlanAt null is not a past day', async () => {
    givenOrder();
    const { res } = await send({ pickupPlanAt: null, notes: 'x' });
    expect(res.status).not.toBe(400);
  });
});

describe('#1767 the shop setting', () => {
  it('25: on: a pickup moved to a past day is saved', async () => {
    givenOrder();
    mockMerchantRow.settings = { orders: { allowPastDates: true } };
    const { res, written } = await send({ pickupPlanAt: '2026-12-06T03:00:00.000Z', returnPlanAt: '2026-12-08T03:00:00.000Z' });
    expect(res.status).toBe(200);
    expect(written).toBe(true);
  });

  it.each([
    ['missing column', null],
    ['other keys only', { payment: { v: 1 } }],
    ['explicitly off', { orders: { allowPastDates: false } }],
    ['not a boolean', { orders: { allowPastDates: 'true' } }],
  ])('off (%s): refused', async (_name, settings) => {
    givenOrder();
    mockMerchantRow.settings = settings;
    const { res, written } = await send({ pickupPlanAt: '2026-12-06T03:00:00.000Z' });
    expect(res.status).toBe(400);
    expect(written).toBe(false);
  });

  it('a 403 for an order of another outlet stays a 403 (checked before the day)', async () => {
    givenOrder({ outletId: 3 });
    const { res, written } = await send({ pickupPlanAt: '2026-12-06T03:00:00.000Z' });
    expect(res.status).toBe(403);
    expect(written).toBe(false);
  });
});
