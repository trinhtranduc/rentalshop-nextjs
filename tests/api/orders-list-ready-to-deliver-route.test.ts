/**
 * #1751 — GET /api/orders passes the optional `isReadyToDeliver` param on (spec 1–3), next to #1744 `itemsReceived`.
 * Absent: the filters handed to the database are exactly as before. A bad value: 400 VALIDATION_ERROR.
 * Run with TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  // The export answers `new NextResponse(file)`; the rest answer NextResponse.json
  NextResponse: Object.assign(
    function NextResponse(this: any, body: any, init?: any) {
      return { body, status: init?.status || 200 };
    },
    { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
  ),
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
}));

const mockDb: any = {
  orders: { findManyLightweight: jest.fn() },
  products: { findById: jest.fn() },
  outletOperations: { merchantOutletIds: jest.fn() },
};
const mockPrisma: any = { payment: { groupBy: jest.fn() }, order: { findMany: jest.fn() } };
jest.mock('@rentalshop/database', () => ({ db: mockDb, prisma: mockPrisma }));

jest.mock('@rentalshop/utils', () => {
  const schemas = jest.requireActual('../../packages/utils/src/core/validation-schemas');
  const dateRange = jest.requireActual('../../packages/utils/src/core/date-range');
  return {
    ordersQuerySchema: schemas.ordersQuerySchema,
    orderCreateSchema: { safeParse: () => ({ success: false }) },
    orderUpdateSchema: { safeParse: () => ({ success: false }) },
    PricingResolver: {},
    resolveSelectedOption: () => null,
    calculateDurationInUnit: () => ({ duration: 1 }),
    countRentalDays: () => 1,
    getDurationUnitLabel: () => '',
    ResponseBuilder: {
      error: (code: string) => ({ success: false, code }),
      validationError: (e: any) => ({ success: false, code: 'VALIDATION_ERROR', error: e }),
    },
    handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
    formatFullName: (a: string, b: string) => [a, b].filter(Boolean).join(' '),
    parseProductImages: () => [],
    generateStagingKey: jest.fn(),
    generateFileName: jest.fn(),
    splitKeyIntoParts: jest.fn(),
    extractStagingKeysFromUrls: () => [],
    mapStagingUrlsToProductionUrls: (a: any) => a,
    getUtcRangeForDateKeys: dateRange.getUtcRangeForDateKeys,
    toDateKeyInTimeZone: dateRange.toDateKeyInTimeZone,
    PerformanceMonitor: { measureQuery: (_name: string, fn: () => any) => fn() },
    parseDateRangeFromQuery: () => ({ startDate: new Date('2026-01-01T00:00:00Z'), endDate: new Date('2026-10-11T00:00:00Z') }),
    createExcelWorkbook: () => Buffer.from('xlsx'),
    formatDateForExcel: () => '',
    generateExcelFilename: () => 'orders.xlsx',
    formatDateKeyInTimeZone: () => '2026-10-11',
    SHOP_TIMEZONE: 'Asia/Ho_Chi_Minh',
  };
});
jest.mock('@rentalshop/utils/server', () => ({
  uploadToS3: jest.fn(),
  commitStagingFiles: jest.fn(),
  checkPlanLimitIfNeeded: jest.fn(),
  createAuditHelper: () => ({}),
}));
jest.mock('@rentalshop/loyalty', () => ({
  calculateAmountDue: jest.fn(),
  handleLoyaltyOnOrderCreate: jest.fn(),
  merchantHasLoyaltyFeature: jest.fn(),
}));
jest.mock('../../apps/api/lib/image-compression', () => ({
  ...jest.requireActual('../../apps/api/lib/image-compression'),
  compressImageTo1MB: jest.fn(),
}));
jest.mock('../../apps/api/lib/analytics-days', () => ({
  readAnalyticsTimeZone: (params: URLSearchParams) => params.get('timeZone') || 'Asia/Ho_Chi_Minh',
}));
jest.mock('../../apps/api/lib/push-notifications', () => ({ notifyOutletOrderEvent: jest.fn() }));

import { GET } from '../../apps/api/app/api/orders/route';

const merchant = { user: { id: 3, role: 'MERCHANT', email: 'm@x' }, userScope: { merchantId: 2 } };
const staff = { user: { id: 9, role: 'OUTLET_STAFF', email: 's@x' }, userScope: { merchantId: 2, outletId: 3 } };
const req = (path: string): any => ({ url: `http://localhost${path}` });
const filters = () => mockDb.orders.findManyLightweight.mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  ctx = merchant;
  mockDb.orders.findManyLightweight.mockResolvedValue({ data: [], total: 0, page: 1, limit: 10 });
  mockDb.outletOperations.merchantOutletIds.mockResolvedValue([3, 4, 7]);
  mockPrisma.payment.groupBy.mockResolvedValue([]);
});

describe('GET /api/orders isReadyToDeliver (#1751)', () => {
  it('absent: no isReadyToDeliver and no itemsReceived key reach the database (installed apps)', async () => {
    const res: any = await GET(req('/api/orders?status=RESERVED&orderType=RENT'));
    expect(res.status).toBe(200);
    expect(filters()).not.toHaveProperty('isReadyToDeliver');
    expect(filters()).not.toHaveProperty('itemsReceived');
    expect(filters().status).toBe('RESERVED');
  });

  it('"Đã soạn đồ": status=RESERVED&isReadyToDeliver=true', async () => {
    const res: any = await GET(req('/api/orders?status=RESERVED&orderType=RENT&isReadyToDeliver=true'));
    expect(res.status).toBe(200);
    expect(filters()).toMatchObject({ status: 'RESERVED', orderType: 'RENT', isReadyToDeliver: true, merchantId: 2 });
  });

  it('false is passed as false', async () => {
    await GET(req('/api/orders?isReadyToDeliver=false'));
    expect(filters().isReadyToDeliver).toBe(false);
  });

  it('"Đã nhận đồ, chưa hoàn tiền": status=PICKUPED&itemsReceived=true, unchanged (#1744)', async () => {
    await GET(req('/api/orders?status=PICKUPED&itemsReceived=true'));
    expect(filters()).toMatchObject({ status: 'PICKUPED', itemsReceived: true });
    expect(filters()).not.toHaveProperty('isReadyToDeliver');
  });

  it('a bad value is a 400 and nothing is read', async () => {
    const res: any = await GET(req('/api/orders?isReadyToDeliver=yes'));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(mockDb.orders.findManyLightweight).not.toHaveBeenCalled();
  });

  it('outlet staff keep their outlet scope with the filter', async () => {
    ctx = staff;
    await GET(req('/api/orders?status=RESERVED&isReadyToDeliver=true'));
    expect(filters()).toMatchObject({ outletId: 3, merchantId: 2, isReadyToDeliver: true });
  });
});
