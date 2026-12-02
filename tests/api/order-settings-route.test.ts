/**
 * #1698 GET /api/settings/orders (every signed-in role) and PUT (shop owner only): default false, other settings keys kept.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
const mockPermissionWrapper = jest.fn();
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: (perms: string[]) => {
    mockPermissionWrapper(perms);
    return (handler: any) => (request: any) => handler(request, ctx);
  },
  withAnyAuth: (handler: any) => (request: any) => handler(request, ctx),
}));

let settingsColumn: any = null;
const mockDb: any = {
  users: { findById: jest.fn(async () => ({ id: 10, merchant: { id: 2 } })) },
  prisma: {
    merchant: {
      findUnique: jest.fn(async () => ({ settings: settingsColumn })),
      update: jest.fn(async ({ data }: any) => {
        settingsColumn = data.settings;
        return { settings: settingsColumn };
      }),
    },
  },
};
jest.mock('@rentalshop/database', () => ({ db: mockDb }));
jest.mock('@rentalshop/utils', () => ({
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code }),
    success: (code: string, data: any) => ({ success: true, code, data }),
  },
}));

import { GET, PUT } from '../../apps/api/app/api/settings/orders/route';

const as = (role: string) => ({ user: { id: 10, role, email: 'u@x', merchantId: 2 }, userScope: { merchantId: 2 } });
const req = (body?: any): any => ({ url: 'http://localhost/api/settings/orders', json: async () => body });

beforeEach(() => {
  jest.clearAllMocks();
  settingsColumn = null;
  ctx = as('MERCHANT');
});

describe('GET /api/settings/orders', () => {
  it('a shop that never set it: allowPastDates false', async () => {
    const res: any = await GET(req());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, code: 'ORDER_SETTINGS_SUCCESS', data: { allowPastDates: false, showFullPhone: false } });
  });

  it.each(['MERCHANT', 'OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY'])('%s reads the stored value', async (role) => {
    ctx = as(role);
    settingsColumn = { orders: { allowPastDates: true } };
    expect(((await GET(req())) as any).body.data).toEqual({ allowPastDates: true, showFullPhone: false });
  });

  it('a user with no shop: 403 NO_MERCHANT_ACCESS', async () => {
    mockDb.users.findById.mockResolvedValueOnce({ id: 10, merchant: null });
    const res: any = await GET(req());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_MERCHANT_ACCESS');
  });
});

describe('PUT /api/settings/orders', () => {
  it('asks for merchant.manage', () => {
    jest.isolateModules(() => {
      require('../../apps/api/app/api/settings/orders/route');
    });
    expect(mockPermissionWrapper).toHaveBeenCalledWith(['merchant.manage']);
  });

  it('the owner turns it on; GET then reads true; other keys are kept', async () => {
    settingsColumn = { payment: { v: 1, depositMode: 'STAGED' }, blockPricing: { oldApps: 'block' } };
    const res: any = await PUT(req({ allowPastDates: true }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: 'ORDER_SETTINGS_UPDATED', data: { allowPastDates: true } });
    expect(settingsColumn).toEqual({ payment: { v: 1, depositMode: 'STAGED' }, blockPricing: { oldApps: 'block' }, orders: { allowPastDates: true } });
    expect(((await GET(req())) as any).body.data.allowPastDates).toBe(true);
  });

  it('the owner turns it back off', async () => {
    settingsColumn = { orders: { allowPastDates: true } };
    expect(((await PUT(req({ allowPastDates: false }))) as any).body.data.allowPastDates).toBe(false);
  });

  // #1706 "Hiện đủ số điện thoại ở danh sách đơn"
  it('the owner shows the full phone; allowPastDates and other keys are kept', async () => {
    settingsColumn = { payment: { v: 1 }, orders: { allowPastDates: true } };
    const res: any = await PUT(req({ showFullPhone: true }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: 'ORDER_SETTINGS_UPDATED', data: { allowPastDates: true, showFullPhone: true } });
    expect(settingsColumn).toEqual({ payment: { v: 1 }, orders: { allowPastDates: true, showFullPhone: true } });
    expect(((await GET(req())) as any).body.data).toEqual({ allowPastDates: true, showFullPhone: true });
  });

  it('an installed app saves { allowPastDates } only: the phone switch is not touched', async () => {
    settingsColumn = { orders: { showFullPhone: true } };
    const res: any = await PUT(req({ allowPastDates: false }));
    expect(res.status).toBe(200);
    expect(settingsColumn).toEqual({ orders: { showFullPhone: true, allowPastDates: false } });
    expect(res.body.data).toEqual({ allowPastDates: false, showFullPhone: true });
  });

  it('both keys in one body', async () => {
    const res: any = await PUT(req({ allowPastDates: true, showFullPhone: true }));
    expect(res.body.data).toEqual({ allowPastDates: true, showFullPhone: true });
  });

  it.each(['OUTLET_ADMIN', 'OUTLET_STAFF'])('%s cannot change the phone switch', async (role) => {
    ctx = as(role);
    const res: any = await PUT(req({ showFullPhone: true }));
    expect(res.status).toBe(403);
    expect(mockDb.prisma.merchant.update).not.toHaveBeenCalled();
  });

  it.each(['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY'])('%s: 403 INSUFFICIENT_PERMISSIONS, nothing written', async (role) => {
    ctx = as(role);
    const res: any = await PUT(req({ allowPastDates: true }));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    expect(mockDb.prisma.merchant.update).not.toHaveBeenCalled();
  });

  it.each([
    [{}], [{ allowPastDates: 'yes' }], [{ allowPastDates: 1 }], [{ allowPastDates: true, extra: 1 }], [null],
    [{ showFullPhone: 'yes' }], [{ showFullPhone: null }], [{ showFullPhone: true, extra: 1 }],
  ])('%j: 400 VALIDATION_ERROR', async (body) => {
    const res: any = await PUT(req(body));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(mockDb.prisma.merchant.update).not.toHaveBeenCalled();
  });
});
