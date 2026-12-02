/**
 * #1710 "Cách tính giá" of the public shop page: PUT /api/settings/merchant { publicPriceMode: 'FIXED' | 'DAILY' | 'BLOCK' }
 * (MERCHANT or ADMIN, merged into Merchant.settings) and GET /api/users/profile merchant.publicPriceMode.
 * Additive only: installed apps never send or read the key, and no other settings key is lost.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  // merchant.manage is granted by the wrapper; custom roles can union-grant it, so the handler checks the role
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
  withAnyAuth: (handler: any) => (request: any) => handler(request, ctx),
}));

const mockDb: any = {
  users: { findById: jest.fn() },
  merchants: {
    findById: jest.fn(),
    findByTenantKey: jest.fn(async () => null),
    update: jest.fn(),
  },
};
jest.mock('@rentalshop/database', () => ({ db: mockDb, prisma: {}, getDefaultBankAccount: async () => null }));
jest.mock('@rentalshop/utils', () => ({
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code, message: code, error: code }),
    success: (code: string, data: any) => ({ success: true, code, data }),
  },
}));

import { PUT as putMerchantSettings } from '../../apps/api/app/api/settings/merchant/route';
import { GET as getProfile } from '../../apps/api/app/api/users/profile/route';
import { isPublicPriceMode, readPublicPriceMode } from '../../apps/api/lib/public-price-mode';

const as = (role: string, extra: any = {}) => ({
  user: { id: 10, role, email: 'u@x', merchantId: 2, ...extra },
  userScope: { merchantId: 2, ...(extra.outletId ? { outletId: extra.outletId } : {}) },
});
const req = (body?: any): any => ({
  url: 'http://localhost/api/settings/merchant',
  method: 'PUT',
  headers: { get: () => null, entries: () => [][Symbol.iterator]() },
  json: async () => body,
});

const MERCHANT_ROW = {
  id: 2,
  name: 'Shop',
  email: 'shop@x',
  phone: '090',
  tenantKey: 'shop',
  isActive: true,
  planId: 1,
  totalRevenue: 0,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  lastActiveAt: null,
};

const STORED = { payment: { depositMode: 'STAGED' }, blockPricing: { oldApps: 'block' }, shareOrderNote: true };

describe('PUT /api/settings/merchant publicPriceMode (#1710)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.users.findById.mockResolvedValue({ id: 10, merchant: { id: 2, settings: STORED } });
    mockDb.merchants.update.mockImplementation(async (_id: number, data: any) => ({ ...MERCHANT_ROW, ...data }));
  });

  it.each(['FIXED', 'DAILY', 'BLOCK'])('the owner sets %s; the other keys of settings are kept; the answer carries it', async (mode) => {
    ctx = as('MERCHANT');
    const res: any = await putMerchantSettings(req({ publicPriceMode: mode }));
    expect(res.status).toBe(200);
    expect(mockDb.merchants.update).toHaveBeenCalledWith(2, { settings: { ...STORED, publicPriceMode: mode } });
    expect(res.body.data.publicPriceMode).toBe(mode);
  });

  it('platform ADMIN may set it too (like showPublicPrice)', async () => {
    ctx = as('ADMIN');
    const res: any = await putMerchantSettings(req({ publicPriceMode: 'BLOCK' }));
    expect(res.status).toBe(200);
  });

  it('a body with only this key needs no name and writes nothing but settings', async () => {
    ctx = as('MERCHANT');
    const res: any = await putMerchantSettings(req({ publicPriceMode: 'FIXED' }));
    expect(res.status).toBe(200);
    expect(Object.keys(mockDb.merchants.update.mock.calls[0][1])).toEqual(['settings']);
  });

  it('works when the shop has no settings yet', async () => {
    ctx = as('MERCHANT');
    mockDb.users.findById.mockResolvedValue({ id: 10, merchant: { id: 2, settings: null } });
    await putMerchantSettings(req({ publicPriceMode: 'BLOCK' }));
    expect(mockDb.merchants.update).toHaveBeenCalledWith(2, { settings: { publicPriceMode: 'BLOCK' } });
  });

  it('403 INSUFFICIENT_PERMISSIONS for outlet roles, nothing written', async () => {
    for (const role of ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY']) {
      ctx = as(role, { outletId: 3 });
      const res: any = await putMerchantSettings(req({ publicPriceMode: 'BLOCK' }));
      expect({ role, status: res.status, code: res.body.code }).toEqual({ role, status: 403, code: 'INSUFFICIENT_PERMISSIONS' });
    }
    expect(mockDb.merchants.update).not.toHaveBeenCalled();
  });

  it('400 INVALID_INPUT for anything but FIXED / DAILY / BLOCK, nothing written', async () => {
    ctx = as('MERCHANT');
    for (const bad of ['fixed', 'block', 'daily', 'HOURLY', '', null, 1, true, {}, []]) {
      const res: any = await putMerchantSettings(req({ publicPriceMode: bad }));
      expect({ bad, status: res.status, code: res.body.code }).toEqual({ bad, status: 400, code: 'INVALID_INPUT' });
    }
    expect(mockDb.merchants.update).not.toHaveBeenCalled();
  });

  it('old bodies (showPublicPrice alone, shareOrderNote alone) do not touch it', async () => {
    ctx = as('MERCHANT');
    mockDb.users.findById.mockResolvedValue({ id: 10, merchant: { id: 2, settings: { ...STORED, publicPriceMode: 'BLOCK' } } });
    await putMerchantSettings(req({ showPublicPrice: false }));
    expect(mockDb.merchants.update.mock.calls[0][1]).toEqual({ showPublicPrice: false });
    await putMerchantSettings(req({ shareOrderNote: false }));
    expect(mockDb.merchants.update.mock.calls[1][1].settings.publicPriceMode).toBe('BLOCK');
  });

  it('the answer says null when the shop never chose', async () => {
    ctx = as('MERCHANT');
    const res: any = await putMerchantSettings(req({ showPublicPrice: true }));
    expect(res.body.data.publicPriceMode).toBeNull();
  });
});

describe('readPublicPriceMode / isPublicPriceMode (#1710)', () => {
  it('only the exact values count; anything else is "not chosen"', () => {
    for (const settings of [undefined, null, {}, [], 'x', 5, { publicPriceMode: 'fixed' }, { publicPriceMode: 'HOURLY' }, { publicPriceMode: null }, { publicPriceMode: 1 }]) {
      expect(readPublicPriceMode(settings)).toBeNull();
    }
    expect(readPublicPriceMode({ publicPriceMode: 'FIXED' })).toBe('FIXED');
    expect(readPublicPriceMode({ payment: {}, publicPriceMode: 'BLOCK' })).toBe('BLOCK');
    expect(readPublicPriceMode({ publicPriceMode: 'DAILY' })).toBe('DAILY');
    expect(isPublicPriceMode('BLOCK')).toBe(true);
    expect(isPublicPriceMode('Block')).toBe(false);
  });
});

describe('profile carries merchant.publicPriceMode (#1710)', () => {
  const profileFor = async (role: string, merchantExtra: any, extra: any = {}) => {
    ctx = as(role, extra);
    mockDb.users.findById.mockResolvedValue({
      id: 10, email: 'u@x', role, merchantId: 2,
      merchant: { ...MERCHANT_ROW, ...merchantExtra },
    });
    const res: any = await getProfile(req());
    return res.body.data.merchant;
  };

  it('null when settings is missing, null or has no key; the value when stored; for every shop role', async () => {
    for (const role of ['MERCHANT', 'OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY']) {
      // the mock row has no `settings` column at all, like a query that did not select it
      expect((await profileFor(role, {})).publicPriceMode).toBeNull();
      expect((await profileFor(role, { settings: null })).publicPriceMode).toBeNull();
      expect((await profileFor(role, { settings: { payment: {} } })).publicPriceMode).toBeNull();
      expect((await profileFor(role, { settings: { publicPriceMode: 'BLOCK' } })).publicPriceMode).toBe('BLOCK');
      expect((await profileFor(role, { settings: { publicPriceMode: 'FIXED' } })).publicPriceMode).toBe('FIXED');
      expect((await profileFor(role, { settings: { publicPriceMode: 'DAILY' } })).publicPriceMode).toBe('DAILY');
    }
  });

  it('only adds a field: showPublicPrice and the keys old apps read keep their value', async () => {
    const m = await profileFor('MERCHANT', { showPublicPrice: false, allowOverlappingOrders: false, settings: { shareOrderNote: true, publicPriceMode: 'FIXED' } });
    expect(m.showPublicPrice).toBe(false);
    expect(m.allowOverlappingOrders).toBe(false);
    expect(m.shareOrderNote).toBe(true);
    expect(m.name).toBe('Shop');
  });
});
