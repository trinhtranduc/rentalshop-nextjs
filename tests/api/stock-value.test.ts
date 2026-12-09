/**
 * #1745 Vốn hàng — GET /api/analytics/stock-value and its rules (apps/api/lib/stock-value.ts).
 * Example shop (mockup): Quận 1 (outlet 2) and Thủ Đức (outlet 4).
 *   Váy cưới A: cost 15.000.000, units 2 + 0, earned 18.000.000 + 0
 *   Áo dài B:   cost 800.000,    units 6 + 4, earned 7.000.000 + 5.000.000
 *   Vest C:     no cost,         units 2 + 3, earned 1.500.000 + 2.500.000
 * Whole shop: 3 products · 17 units · cost 38.000.000 (1 missing) · earned 34.000.000.
 */
jest.mock('next/server', () => {
  const json = (body: any, init?: any) => ({ body, status: init?.status || 200 });
  function NextResponse(this: any, body: any, init?: any) {
    return { body, status: init?.status || 200 };
  }
  (NextResponse as any).json = json;
  return { NextRequest: jest.fn(), NextResponse };
});

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
}));

const mockDb: any = { merchants: { findById: jest.fn() }, outlets: { findById: jest.fn() } };
const mockPrisma: any = {
  outletStock: { findMany: jest.fn() },
  orderItem: { groupBy: jest.fn() },
  product: { findMany: jest.fn() },
};
jest.mock('@rentalshop/database', () => ({ db: mockDb, prisma: mockPrisma }));

jest.mock('@rentalshop/utils', () => ({
  ResponseBuilder: {
    success: (code: string, data: any) => ({ success: true, code, data }),
    error: (code: string) => ({ success: false, code }),
  },
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  parseProductImages: (images: any) => (Array.isArray(images) ? images : []),
}));

jest.mock('@rentalshop/utils/server', () => {
  const report = jest.requireActual('../../packages/utils/src/analytics/period-report');
  return { resolveAnalyticsOutletFilter: report.resolveAnalyticsOutletFilter };
});

import { GET } from '../../apps/api/app/api/analytics/stock-value/route';
import { buildStockValue, EARNED_ORDER_WHERE } from '../../apps/api/lib/stock-value';

const PRODUCTS = [
  { id: 11, name: 'Váy cưới trắng đuôi dài', costPrice: 15000000, images: ['https://img/a.jpg'], category: { name: 'Váy cưới' } },
  { id: 12, name: 'Áo dài lụa đỏ', costPrice: 800000, images: [], category: { name: 'Áo dài' } },
  { id: 13, name: 'Vest nam xanh than', costPrice: null, images: null, category: { name: 'Vest' } },
];
const STOCK = [
  { productId: 11, outletId: 2, stock: 2 },
  { productId: 11, outletId: 4, stock: 0 },
  { productId: 12, outletId: 2, stock: 6 },
  { productId: 12, outletId: 4, stock: 4 },
  { productId: 13, outletId: 2, stock: 2 },
  { productId: 13, outletId: 4, stock: 3 },
];
const EARNED = [
  { productId: 11, outletId: 2, total: 18000000 },
  { productId: 12, outletId: 2, total: 7000000 },
  { productId: 12, outletId: 4, total: 5000000 },
  { productId: 13, outletId: 2, total: 1500000 },
  { productId: 13, outletId: 4, total: 2500000 },
];

/** The fake Prisma applies the outlet filter the route passes */
function inScope(where: any, outletId: number): boolean {
  const f = where?.outletId;
  if (typeof f === 'number') return f === outletId;
  if (f && Array.isArray(f.in)) return f.in.includes(outletId);
  return true;
}

const merchant = { user: { id: 2, role: 'MERCHANT' }, userScope: { merchantId: 2 } };
const outletAdmin = { user: { id: 8, role: 'OUTLET_ADMIN' }, userScope: { merchantId: 2, outletId: 4 } };
const req = (path: string): any => ({ url: `http://localhost${path}`, headers: { get: () => null } });

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.merchants.findById.mockResolvedValue({ id: 2, outlets: [{ id: 2 }, { id: 4 }] });
  mockDb.outlets.findById.mockImplementation(async (id: number) => ({ id, name: `Outlet ${id}` }));
  mockPrisma.outletStock.findMany.mockImplementation(async (args: any) =>
    STOCK.filter((r) => inScope(args.where, r.outletId) && (!args.where.product.id || args.where.product.id === r.productId))
  );
  mockPrisma.orderItem.groupBy.mockImplementation(async (args: any) => {
    const sums = new Map<number, number>();
    for (const r of EARNED) {
      if (!inScope(args.where.order, r.outletId)) continue;
      if (typeof args.where.productId === 'number' && args.where.productId !== r.productId) continue;
      sums.set(r.productId, (sums.get(r.productId) ?? 0) + r.total);
    }
    return [...sums].map(([productId, total]) => ({ productId, _sum: { totalPrice: total } }));
  });
  mockPrisma.product.findMany.mockImplementation(async (args: any) => PRODUCTS.filter((p) => args.where.id.in.includes(p.id)));
});

describe('buildStockValue (rules)', () => {
  it('cost = cost × units (rented units included), missing cost not added, earned summed', () => {
    const r = buildStockValue(STOCK, EARNED, PRODUCTS);
    expect(r.summary).toEqual({ productCount: 3, unitCount: 17, costTotal: 38000000, missingCostCount: 1, rentEarned: 34000000 });
    expect(r.items.map((i) => [i.id, i.units, i.costPrice, i.costTotal, i.rentEarned])).toEqual([
      [11, 2, 15000000, 30000000, 18000000],
      [12, 10, 800000, 8000000, 12000000],
      [13, 5, null, null, 4000000],
    ]);
    expect(r.items[0].image).toBe('https://img/a.jpg');
    expect(r.items[2].image).toBeNull();
  });

  it('a cost of 0 counts as not entered', () => {
    const r = buildStockValue([{ productId: 1, stock: 3 }], [], [{ id: 1, name: 'X', costPrice: 0 }]);
    expect(r.items[0].costPrice).toBeNull();
    expect(r.summary).toMatchObject({ costTotal: 0, missingCostCount: 1, unitCount: 3 });
  });

  it('a product with 0 units and nothing earned is left out; 0 units but earned stays', () => {
    const r = buildStockValue(
      [{ productId: 1, stock: 0 }, { productId: 2, stock: 0 }],
      [{ productId: 2, total: 500000 }],
      [{ id: 1, name: 'A', costPrice: 100 }, { id: 2, name: 'B', costPrice: 100 }]
    );
    expect(r.items.map((i) => i.id)).toEqual([2]);
    expect(r.items[0]).toMatchObject({ units: 0, costTotal: 0, rentEarned: 500000 });
  });

  it('sort: cost total high first, missing cost last by earned, then name', () => {
    const r = buildStockValue(
      [1, 2, 3, 4].map((productId) => ({ productId, stock: 1 })),
      [{ productId: 3, total: 10 }, { productId: 4, total: 90 }],
      [
        { id: 1, name: 'Low', costPrice: 100 },
        { id: 2, name: 'High', costPrice: 900 },
        { id: 3, name: 'No cost, little', costPrice: null },
        { id: 4, name: 'No cost, more', costPrice: null },
      ]
    );
    expect(r.items.map((i) => i.id)).toEqual([2, 1, 4, 3]);
  });

  it('earned counts only handed-over rentals that are not deleted', () => {
    expect(EARNED_ORDER_WHERE).toEqual({ deletedAt: null, orderType: 'RENT', status: { in: ['PICKUPED', 'RETURNED'] } });
  });
});

describe('GET /api/analytics/stock-value', () => {
  it('owner: whole shop, as in the mockup', async () => {
    ctx = merchant;
    const res: any = await GET(req('/api/analytics/stock-value'));
    expect(res.status).toBe(200);
    expect(res.body.code).toBe('STOCK_VALUE_SUCCESS');
    expect(res.body.data.summary).toEqual({ productCount: 3, unitCount: 17, costTotal: 38000000, missingCostCount: 1, rentEarned: 34000000 });
    expect(res.body.data).toMatchObject({ page: 1, limit: 50, total: 3, totalPages: 1 });
    // the order filter is the shop's outlets plus the handed-over rule; deleted products are left out
    const where = mockPrisma.orderItem.groupBy.mock.calls[0][0].where;
    expect(where.order).toEqual({ outletId: { in: [2, 4] }, ...EARNED_ORDER_WHERE });
    expect(where.product).toEqual({ deletedAt: null });
    expect(mockPrisma.outletStock.findMany.mock.calls[0][0].where.product).toEqual({ deletedAt: null });
  });

  it('owner picks Quận 1: 34.800.000 cost, 26.500.000 earned', async () => {
    ctx = merchant;
    const res: any = await GET(req('/api/analytics/stock-value?outletIds=2'));
    expect(res.body.data.summary).toEqual({ productCount: 3, unitCount: 10, costTotal: 34800000, missingCostCount: 1, rentEarned: 26500000 });
  });

  it('owner: another shop\'s outlet is refused', async () => {
    ctx = merchant;
    const res: any = await GET(req('/api/analytics/stock-value?outletIds=9'));
    expect(res.status).toBe(403);
    expect(mockPrisma.outletStock.findMany).not.toHaveBeenCalled();
  });

  it('branch manager: own outlet only, outletIds ignored', async () => {
    ctx = outletAdmin;
    const res: any = await GET(req('/api/analytics/stock-value?outletIds=2'));
    expect(res.status).toBe(200);
    expect(res.body.data.summary).toEqual({ productCount: 2, unitCount: 7, costTotal: 3200000, missingCostCount: 1, rentEarned: 7500000 });
  });

  it.each(['OUTLET_STAFF', 'OUTLET_INVENTORY', 'ADMIN'])('%s gets 403', async (role) => {
    ctx = { user: { id: 9, role }, userScope: { merchantId: 2, outletId: 2 } };
    const res: any = await GET(req('/api/analytics/stock-value'));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('productId: that product only (product detail box)', async () => {
    ctx = merchant;
    const res: any = await GET(req('/api/analytics/stock-value?productId=11'));
    expect(res.body.data.items).toEqual([
      { id: 11, name: 'Váy cưới trắng đuôi dài', image: 'https://img/a.jpg', category: 'Váy cưới', units: 2, costPrice: 15000000, costTotal: 30000000, rentEarned: 18000000 },
    ]);
    expect(mockPrisma.orderItem.groupBy.mock.calls[0][0].where.productId).toBe(11);
  });

  it('paging: summary covers every row, items the page', async () => {
    ctx = merchant;
    const res: any = await GET(req('/api/analytics/stock-value?page=2&limit=2'));
    expect(res.body.data.items.map((i: any) => i.id)).toEqual([13]);
    expect(res.body.data).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(res.body.data.summary.productCount).toBe(3);
  });

  it('bad query: 400 INVALID_QUERY', async () => {
    ctx = merchant;
    for (const q of ['limit=500', 'page=0', 'productId=abc']) {
      const res: any = await GET(req(`/api/analytics/stock-value?${q}`));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_QUERY');
    }
  });

  it('scope not found ({}): empty answer, never every shop', async () => {
    ctx = merchant;
    mockDb.merchants.findById.mockResolvedValue(null);
    const res: any = await GET(req('/api/analytics/stock-value'));
    expect(res.status).toBe(200);
    expect(res.body.data.summary).toEqual({ productCount: 0, unitCount: 0, costTotal: 0, missingCostCount: 0, rentEarned: 0 });
    expect(mockPrisma.outletStock.findMany).not.toHaveBeenCalled();
  });
});
