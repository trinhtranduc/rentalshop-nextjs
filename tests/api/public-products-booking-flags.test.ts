/**
 * #1124 — GET /api/public/{tenantKey}/products tells the shop page whether to show "Đặt thuê": additive
 * `merchant.onlineBooking` and `outlets[].acceptsOnlineBooking`. Off (or unreadable) → false, page as today.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

const mockState = { enabled: true, showPrice: true, accepting: [3] as number[], prismaThrows: false, settings: null as any };
const mockDb: any = {
  merchants: { findByTenantKey: jest.fn(async () => ({ id: 2, name: 'Shop', isActive: true })) },
  products: { search: jest.fn(async () => ({ data: [], total: 0, page: 1, limit: 50, hasMore: false })) },
  categories: { search: jest.fn(async () => ({ data: [] })) },
  outlets: { search: jest.fn(async () => ({ data: [{ id: 3, name: 'Thủ Đức' }, { id: 4, name: 'Quận 1' }] })) },
  prisma: {
    merchant: {
      findUnique: jest.fn(async () => {
        if (mockState.prismaThrows) throw new Error('column "onlineBookingEnabled" does not exist');
        return { onlineBookingEnabled: mockState.enabled, showPublicPrice: mockState.showPrice, settings: mockState.settings };
      }),
    },
    outlet: { findMany: jest.fn(async () => mockState.accepting.map((id) => ({ id }))) },
  },
};
jest.mock('@rentalshop/database', () => ({ db: mockDb }));
jest.mock('@rentalshop/utils', () => ({
  ...jest.requireActual('../../packages/utils/src/core/outlet-links'),
  ResponseBuilder: { success: (code: string, data: any) => ({ success: true, code, data }), error: (code: string) => ({ success: false, code }) },
  handleApiError: (error: any) => ({ response: { success: false, message: String(error) }, statusCode: 500 }),
  parseProductImages: (images: any) => images,
}));
jest.mock('@rentalshop/utils/server', () => ({ buildCorsHeaders: () => ({}) }));

import { GET } from '../../apps/api/app/api/public/[tenantKey]/products/route';

async function shop() {
  const res: any = await GET({ url: 'https://api.anyrent.shop/api/public/shop/products' } as any, { params: { tenantKey: 'shop' } });
  expect(res.status).toBe(200);
  return res.body.data;
}

describe('public products: online booking flags (#1124)', () => {
  beforeEach(() => Object.assign(mockState, { enabled: true, showPrice: true, accepting: [3], prismaThrows: false, settings: null }));

  it('booking on: merchant.onlineBooking true, outlets flagged one by one', async () => {
    const data = await shop();
    expect(data.merchant.onlineBooking).toBe(true);
    expect(data.outlets.map((o: any) => [o.id, o.acceptsOnlineBooking])).toEqual([[3, true], [4, false]]);
  });

  it('booking off or unreadable: everything false (the page shows Gọi / Zalo as today)', async () => {
    mockState.enabled = false;
    let data = await shop();
    expect(data.merchant.onlineBooking).toBe(false);
    expect(data.outlets.every((o: any) => o.acceptsOnlineBooking === false)).toBe(true);
    mockState.prismaThrows = true;
    data = await shop();
    expect(data.merchant.onlineBooking).toBe(false);
  });
});

describe('public products: showPublicPrice (#1174)', () => {
  beforeEach(() => Object.assign(mockState, { enabled: true, showPrice: true, accepting: [3], prismaThrows: false, settings: null }));

  it('merchant.showPublicPrice true by default', async () => {
    const data = await shop();
    expect(data.merchant.showPublicPrice).toBe(true);
  });

  it('false when the shop turned prices off; unreadable column still shows prices', async () => {
    mockState.showPrice = false;
    expect((await shop()).merchant.showPublicPrice).toBe(false);
    mockState.prismaThrows = true;
    expect((await shop()).merchant.showPublicPrice).toBe(true);
  });
});

describe('public products: publicPriceMode (#1710)', () => {
  beforeEach(() => Object.assign(mockState, { enabled: true, showPrice: true, accepting: [3], prismaThrows: false, settings: null }));

  it('null when the shop never chose (the page stays as before)', async () => {
    expect((await shop()).merchant.publicPriceMode).toBeNull();
    mockState.settings = { payment: {}, publicPriceMode: 'daily' };
    expect((await shop()).merchant.publicPriceMode).toBeNull();
  });

  it('the stored mode while prices are shown', async () => {
    mockState.settings = { publicPriceMode: 'BLOCK' };
    expect((await shop()).merchant.publicPriceMode).toBe('BLOCK');
    mockState.settings = { publicPriceMode: 'FIXED' };
    expect((await shop()).merchant.publicPriceMode).toBe('FIXED');
    mockState.settings = { publicPriceMode: 'DAILY' };
    expect((await shop()).merchant.publicPriceMode).toBe('DAILY');
  });

  it('null while prices are hidden, and when the flags are unreadable', async () => {
    mockState.settings = { publicPriceMode: 'BLOCK' };
    mockState.showPrice = false;
    expect((await shop()).merchant.publicPriceMode).toBeNull();
    mockState.showPrice = true;
    mockState.prismaThrows = true;
    expect((await shop()).merchant.publicPriceMode).toBeNull();
  });
});
