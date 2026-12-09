/**
 * #1724 / #1732 — GET /api/public/{tenantKey}/products?outletId=N lists products **listed** at branch N
 * (`OutletStock.isListed = true`), when N is an active branch of this shop. Missing, malformed or another
 * shop's id: ignored, the answer is the same as before (additive).
 *
 * #1732: a stock row alone is not enough — create/import writes `isListed: false` rows on other branches.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

const mockDb: any = {
  merchants: { findByTenantKey: jest.fn(async () => ({ id: 2, name: 'Shop', isActive: true })) },
  products: { search: jest.fn(async () => ({ data: [], total: 0, page: 1, limit: 50, hasMore: false })) },
  categories: { search: jest.fn(async () => ({ data: [] })) },
  outlets: { search: jest.fn(async () => ({ data: [{ id: 3, name: 'Thủ Đức' }, { id: 4, name: 'Quận 1', isDefault: true }] })) },
  prisma: {
    merchant: { findUnique: jest.fn(async () => ({ onlineBookingEnabled: false, showPublicPrice: true, settings: null })) },
    outlet: { findMany: jest.fn(async () => []) },
    product: { findFirst: jest.fn(async () => null) },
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

async function filtersFor(query: string) {
  mockDb.products.search.mockClear();
  const res: any = await GET({ url: `https://api.anyrent.shop/api/public/shop/products${query}` } as any, { params: { tenantKey: 'shop' } });
  expect(res.status).toBe(200);
  expect(mockDb.products.search).toHaveBeenCalledTimes(1);
  return mockDb.products.search.mock.calls[0][0];
}

describe('public products: outletId (#1724 / #1732)', () => {
  it('a branch of this shop: only products with Hiện ở chi nhánh (listedOutletId)', async () => {
    const a = await filtersFor('?outletId=3');
    expect(a.listedOutletId).toBe(3);
    expect(a).not.toHaveProperty('outletId');
    const b = await filtersFor('?categoryId=5&outletId=4&page=2');
    expect(b.listedOutletId).toBe(4);
    expect(b).not.toHaveProperty('outletId');
  });

  it('no outletId: every product, as before', async () => {
    const f = await filtersFor('');
    expect(f).not.toHaveProperty('outletId');
    expect(f).not.toHaveProperty('listedOutletId');
  });

  it('another shop\'s or an unknown branch: ignored', async () => {
    const f = await filtersFor('?outletId=99');
    expect(f).not.toHaveProperty('outletId');
    expect(f).not.toHaveProperty('listedOutletId');
  });

  it('not a positive integer: ignored', async () => {
    for (const q of ['?outletId=abc', '?outletId=0', '?outletId=-3', '?outletId=3.5', '?outletId=']) {
      const f = await filtersFor(q);
      expect(f).not.toHaveProperty('outletId');
      expect(f).not.toHaveProperty('listedOutletId');
    }
  });

  it('the response keeps its shape (outlets listed, no new field)', async () => {
    const res: any = await GET({ url: 'https://api.anyrent.shop/api/public/shop/products?outletId=3' } as any, { params: { tenantKey: 'shop' } });
    expect(Object.keys(res.body.data).sort()).toEqual(['categories', 'merchant', 'outlets', 'pagination', 'products']);
    expect(res.body.data.outlets.map((o: any) => o.id)).toEqual([3, 4]);
  });
});
