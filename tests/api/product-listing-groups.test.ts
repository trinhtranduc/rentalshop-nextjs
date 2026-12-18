/**
 * #1305 rule 29: "Hiện ở chi nhánh" is the same on every variant (loại) of a main product, so PUT /api/products/listing
 * on one variant ticks or unticks all of them. A plain product is written as before.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
}));

type Row = { productId: number; outletId: number; isListed: boolean };
const outlets: Record<number, { id: number; name: string; merchantId: number; isActive: boolean }> = {
  1: { id: 1, name: 'Main', merchantId: 2, isActive: true },
  3: { id: 3, name: 'Second', merchantId: 2, isActive: true },
};
// 21, 22, 23 are the variants S, M, L of one main product (group 5); 31 is a plain product; 41 is another shop's.
const products: Array<{ id: number; name: string; merchantId: number; groupId: number | null }> = [
  { id: 21, name: 'Áo dài · S', merchantId: 2, groupId: 5 },
  { id: 22, name: 'Áo dài · M', merchantId: 2, groupId: 5 },
  { id: 23, name: 'Áo dài · L', merchantId: 2, groupId: 5 },
  { id: 31, name: 'Vest', merchantId: 2, groupId: null },
  { id: 41, name: 'Khác shop', merchantId: 9, groupId: null },
];
let rows: Row[] = [];

const mockPrisma: any = {
  outlet: { findFirst: jest.fn(async ({ where }: any) => (outlets[where.id]?.isActive ? outlets[where.id] : null)) },
  product: {
    findMany: jest.fn(async ({ where }: any) => {
      if (where.OR) {
        const ids: number[] = where.OR[0].id.in;
        const groups: number[] = where.OR[1].groupId.in;
        return products.filter((p) => p.merchantId === where.merchantId && (ids.includes(p.id) || (p.groupId !== null && groups.includes(p.groupId))));
      }
      return products.filter((p) => (where.id.in as number[]).includes(p.id) && p.merchantId === where.merchantId);
    }),
  },
  outletStock: {
    findMany: jest.fn(async ({ where }: any) =>
      rows.filter(
        (r) =>
          (typeof where.outletId === 'object' ? r.outletId !== where.outletId.not : r.outletId === where.outletId) &&
          (where.productId.in as number[]).includes(r.productId) &&
          (where.isListed === undefined || r.isListed === where.isListed) &&
          (where.outlet?.isActive === undefined || outlets[r.outletId]?.isActive === where.outlet.isActive)
      )
    ),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const r of rows) {
        if (r.outletId === where.outletId && (where.productId.in as number[]).includes(r.productId)) {
          r.isListed = data.isListed;
          count += 1;
        }
      }
      return { count };
    }),
    createMany: jest.fn(async ({ data }: any) => {
      for (const d of data) rows.push({ ...d });
      return { count: data.length };
    }),
  },
  $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
};
jest.mock('@rentalshop/database', () => ({ db: {}, prisma: mockPrisma }));
jest.mock('@rentalshop/utils', () => ({
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code, message: code, error: code }),
    success: (code: string, data: any) => ({ success: true, code, data }),
    validationError: (e: any) => ({ success: false, code: 'VALIDATION_ERROR', error: e }),
  },
}));
jest.mock('@rentalshop/utils/server', () => ({
  createAuditHelper: () => ({ logUpdate: () => Promise.resolve() }),
}));

import { PUT } from '../../apps/api/app/api/products/listing/route';

const put = (body: any): Promise<any> =>
  PUT({ url: 'http://localhost/api/products/listing', headers: { get: () => null }, json: async () => body } as any) as Promise<any>;
const listed = (productId: number, outletId: number) => rows.find((r) => r.productId === productId && r.outletId === outletId)?.isListed;

beforeEach(() => {
  jest.clearAllMocks();
  ctx = { user: { id: 3, role: 'MERCHANT', email: 'm@x' }, userScope: { merchantId: 2 } };
  rows = [21, 22, 23, 31].flatMap((productId) => [
    { productId, outletId: 1, isListed: true },
    { productId, outletId: 3, isListed: false },
  ]);
});

describe('PUT /api/products/listing on variants (#1305)', () => {
  it('ticking one variant at a branch lists every variant of the main product there', async () => {
    const res = await put({ outletId: 3, productIds: [22], isListed: true });
    expect(res.status).toBe(200);
    expect([21, 22, 23].map((id) => listed(id, 3))).toEqual([true, true, true]);
    expect(listed(31, 3)).toBe(false);
  });

  it('unticking one variant unlists them all at that branch, while another branch still shows them', async () => {
    rows.forEach((r) => { r.isListed = true; });
    const res = await put({ outletId: 3, productIds: [21], isListed: false });
    expect(res.status).toBe(200);
    expect([21, 22, 23].map((id) => listed(id, 3))).toEqual([false, false, false]);
    expect([21, 22, 23].map((id) => listed(id, 1))).toEqual([true, true, true]);
  });

  it('a plain product is written alone', async () => {
    await put({ outletId: 3, productIds: [31], isListed: true });
    expect(listed(31, 3)).toBe(true);
    expect([21, 22, 23].map((id) => listed(id, 3))).toEqual([false, false, false]);
  });

  it('a product of another shop is still refused', async () => {
    const res = await put({ outletId: 3, productIds: [21, 41], isListed: true });
    expect(res.status).toBe(404);
    expect(listed(21, 3)).toBe(false);
  });
});
