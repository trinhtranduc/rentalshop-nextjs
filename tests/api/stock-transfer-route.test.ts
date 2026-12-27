/**
 * #1823 POST /api/products/stock-transfer (spec .agent/changes/1823-stock-transfer, ví dụ 1-6).
 * Shop 2: chi nhánh A (1, "Quận 1") và B (3, "Thủ Đức"); outlet 50 thuộc shop khác. Áo dài đỏ (10): A stock 10 renting 3, B stock 2.
 * Vest đen (11): A stock 4, B chưa có dòng. The fake store applies the same guarded update the route sends.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
}));

type Row = { productId: number; outletId: number; stock: number; renting: number; available: number; isListed: boolean };
let store: Row[];
let audits: any[];

const outlets = [
  { id: 1, name: 'Quận 1', merchantId: 2, isActive: true },
  { id: 3, name: 'Thủ Đức', merchantId: 2, isActive: true },
  { id: 4, name: 'Đã đóng', merchantId: 2, isActive: false },
  { id: 50, name: 'Shop khác', merchantId: 9, isActive: true },
];
const products = [
  { id: 10, name: 'Áo dài đỏ', merchantId: 2, deletedAt: null },
  { id: 11, name: 'Vest đen', merchantId: 2, deletedAt: null },
  { id: 12, name: 'Đã xoá', merchantId: 2, deletedAt: new Date() },
  { id: 20, name: 'Của shop khác', merchantId: 9, deletedAt: null },
];

const find = (productId: number, outletId: number) => store.find((r) => r.productId === productId && r.outletId === outletId);
const clone = (rows: Row[]) => rows.map((r) => ({ ...r }));

function makeTx(target: Row[]) {
  const f = (productId: number, outletId: number) => target.find((r) => r.productId === productId && r.outletId === outletId);
  return {
    // UPDATE ... WHERE stock - renting >= q: values arrive in the order of the template
    $queryRaw: jest.fn(async (_strings: any, ...v: number[]) => {
      const [q1, , productId, outletId, q3] = v;
      const row = f(productId, outletId);
      if (!row || row.stock - row.renting < q3) return [];
      row.stock -= q1;
      row.available = Math.max(0, row.stock - row.renting);
      return [{ stock: row.stock, renting: row.renting, available: row.available }];
    }),
    outletStock: {
      upsert: jest.fn(async ({ where, update, create, select }: any) => {
        const { productId, outletId } = where.productId_outletId;
        let row = f(productId, outletId);
        if (row) {
          row.stock += update.stock.increment;
          if (update.isListed) row.isListed = true;
        } else {
          row = { productId, outletId, stock: create.stock, renting: create.renting, available: create.available, isListed: create.isListed };
          target.push(row);
        }
        return select ? { stock: row.stock, renting: row.renting, available: row.available } : row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const { productId, outletId } = where.productId_outletId;
        Object.assign(f(productId, outletId)!, data);
        return {};
      }),
    },
    auditLog: { createMany: jest.fn(async ({ data }: any) => { audits.push(...data); return { count: data.length }; }) },
  };
}

const mockPrisma: any = {
  outlet: {
    findMany: jest.fn(async ({ where }: any) =>
      outlets.filter((o) => where.id.in.includes(o.id) && o.isActive === where.isActive && (where.merchantId == null || o.merchantId === where.merchantId))
    ),
  },
  product: {
    findMany: jest.fn(async ({ where }: any) =>
      products.filter((p) => where.id.in.includes(p.id) && p.merchantId === where.merchantId && p.deletedAt === null).map((p) => ({ id: p.id, name: p.name }))
    ),
  },
  outletStock: {
    findMany: jest.fn(async ({ where }: any) => store.filter((r) => where.productId.in.includes(r.productId) && where.outletId.in.includes(r.outletId))),
    findFirst: jest.fn(async ({ where }: any) => find(where.productId, where.outletId) ?? null),
  },
  $transaction: jest.fn(async (fn: any) => {
    const working = clone(store);
    const stagedAudits = audits;
    audits = [];
    try {
      const out = await fn(makeTx(working));
      store = working; // commit
      audits = [...stagedAudits, ...audits];
      return out;
    } catch (e) {
      audits = stagedAudits; // rollback: store untouched
      throw e;
    }
  }),
};
jest.mock('@rentalshop/database', () => ({ prisma: mockPrisma }));

jest.mock('@rentalshop/utils', () => ({
  handleApiError: (e: any) => ({ response: { success: false, code: 'INTERNAL_SERVER_ERROR', message: 'x' }, statusCode: 500 }),
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code, message: code, error: code }),
    success: (code: string, data: any) => ({ success: true, code, data }),
    validationError: (e: any) => ({ success: false, code: 'VALIDATION_ERROR', error: e }),
  },
}));

import { POST } from '../../apps/api/app/api/products/stock-transfer/route';

const merchant = { user: { id: 3, role: 'MERCHANT', email: 'm@x' }, userScope: { merchantId: 2 } };
const admin = { user: { id: 1, role: 'ADMIN', email: 'a@x' }, userScope: {} };
const outletAdmin = { user: { id: 8, role: 'OUTLET_ADMIN', email: 'o@x' }, userScope: { merchantId: 2, outletId: 1 } };
const inventory = { user: { id: 9, role: 'OUTLET_INVENTORY', email: 'k@x' }, userScope: { merchantId: 2, outletId: 1 } };
const staff = { user: { id: 7, role: 'OUTLET_STAFF', email: 's@x' }, userScope: { merchantId: 2, outletId: 1 } };

const req = (body: any): any => ({ json: async () => body, headers: { get: () => null } });
const send = (body: any): any => POST(req(body));
const A = 1;
const B = 3;

beforeEach(() => {
  jest.clearAllMocks();
  ctx = merchant;
  audits = [];
  store = [
    { productId: 10, outletId: A, stock: 10, renting: 3, available: 7, isListed: true },
    { productId: 10, outletId: B, stock: 2, renting: 0, available: 2, isListed: false },
    { productId: 11, outletId: A, stock: 4, renting: 0, available: 4, isListed: true },
  ];
});

describe('examples', () => {
  it('1: Áo dài đỏ 5 → A stock 5 renting 3 available 2; B stock 7 available 7 and shown; one audit row', async () => {
    const res = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 5 }] });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ transferred: 1, items: [{ productId: 10, from: { stock: 5, available: 2 }, to: { stock: 7, available: 7 } }] });
    expect(find(10, A)).toMatchObject({ stock: 5, renting: 3, available: 2 });
    expect(find(10, B)).toMatchObject({ stock: 7, renting: 0, available: 7, isListed: true });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityType: 'Product', entityId: '10', action: 'STOCK_TRANSFER', userId: 3, merchantId: 2 });
    expect(JSON.parse(audits[0].details).transfer).toMatchObject({
      fromOutletName: 'Quận 1',
      toOutletName: 'Thủ Đức',
      quantity: 5,
      from: { before: 10, after: 5 },
      to: { before: 2, after: 7 },
    });
  });

  it('2: 8 of 7 transferable → 400 STOCK_TRANSFER_INSUFFICIENT with name and transferable; nothing changes', async () => {
    const res = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 8 }] });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('STOCK_TRANSFER_INSUFFICIENT');
    expect(res.body.data).toEqual({ productId: 10, name: 'Áo dài đỏ', transferable: 7, messageParams: { name: 'Áo dài đỏ', count: 7 } });
    expect(find(10, A)!.stock).toBe(10);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('3: two products in one call; B gets a new Vest đen row, stock 4 available 4, shown', async () => {
    const res = await send({
      fromOutletId: A,
      toOutletId: B,
      items: [
        { productId: 11, quantity: 4 },
        { productId: 10, quantity: 2 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.transferred).toBe(2);
    expect(find(11, B)).toMatchObject({ stock: 4, available: 4, renting: 0, isListed: true });
    expect(find(10, A)).toMatchObject({ stock: 8, available: 5 });
    expect(find(10, B)).toMatchObject({ stock: 4, available: 4 });
    expect(audits).toHaveLength(2);
  });

  it('4: Vest đen 5 (only 4): the whole call is refused, Áo dài đỏ is not changed either', async () => {
    const res = await send({
      fromOutletId: A,
      toOutletId: B,
      items: [
        { productId: 10, quantity: 2 },
        { productId: 11, quantity: 5 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.data).toMatchObject({ name: 'Vest đen', transferable: 4 });
    expect(find(10, A)!.stock).toBe(10);
    expect(find(10, B)!.stock).toBe(2);
    expect(audits).toHaveLength(0);
  });

  it('5: Vest đen 4 leaves A at stock 0, the row stays and is still shown', async () => {
    const res = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 11, quantity: 4 }] });
    expect(res.status).toBe(200);
    expect(find(11, A)).toMatchObject({ stock: 0, available: 0, isListed: true });
  });

  it('6: A → A is refused with STOCK_TRANSFER_SAME_OUTLET', async () => {
    const res = await send({ fromOutletId: A, toOutletId: A, items: [{ productId: 10, quantity: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('STOCK_TRANSFER_SAME_OUTLET');
  });
});

describe('who, which shop', () => {
  it.each([outletAdmin, inventory, staff])('branch role %# gets 403 and nothing is read or written', async (who) => {
    ctx = who;
    const res = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 1 }] });
    expect(res.status).toBe(403);
    expect(mockPrisma.outlet.findMany).not.toHaveBeenCalled();
    expect(find(10, A)!.stock).toBe(10);
  });

  it('ADMIN can transfer in any shop', async () => {
    ctx = admin;
    const res = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 1 }] });
    expect(res.status).toBe(200);
  });

  it('a branch of another shop, or a closed branch, is 404 OUTLET_NOT_FOUND', async () => {
    expect((await send({ fromOutletId: A, toOutletId: 50, items: [{ productId: 10, quantity: 1 }] })).body.code).toBe('OUTLET_NOT_FOUND');
    expect((await send({ fromOutletId: A, toOutletId: 4, items: [{ productId: 10, quantity: 1 }] })).status).toBe(404);
  });

  it('ADMIN with branches of two different shops is 404 too', async () => {
    ctx = admin;
    expect((await send({ fromOutletId: A, toOutletId: 50, items: [{ productId: 10, quantity: 1 }] })).status).toBe(404);
  });

  it('a product of another shop or a deleted one is 404 PRODUCT_NOT_FOUND', async () => {
    expect((await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 20, quantity: 1 }] })).body.code).toBe('PRODUCT_NOT_FOUND');
    expect((await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 12, quantity: 1 }] })).status).toBe(404);
  });
});

describe('input', () => {
  const bad: Array<[string, any]> = [
    ['no body', null],
    ['empty items', { fromOutletId: A, toOutletId: B, items: [] }],
    ['quantity 0', { fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 0 }] }],
    ['quantity 1.5', { fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 1.5 }] }],
    ['string id', { fromOutletId: 'x', toOutletId: B, items: [{ productId: 10, quantity: 1 }] }],
    ['201 items', { fromOutletId: A, toOutletId: B, items: Array.from({ length: 201 }, (_, i) => ({ productId: 100 + i, quantity: 1 })) }],
  ];
  it.each(bad)('%s → 400 STOCK_TRANSFER_INVALID', async (_n, body) => {
    const res = await send(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('STOCK_TRANSFER_INVALID');
  });

  it('the same product twice → STOCK_TRANSFER_INVALID', async () => {
    const res = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 1 }, { productId: 10, quantity: 1 }] });
    expect(res.body.code).toBe('STOCK_TRANSFER_INVALID');
  });
});

describe('simultaneous calls', () => {
  it('stock taken between the read and the write: the guarded update finds no row, rolls everything back, answers the current transferable', async () => {
    // another request rents 5 more of Áo dài đỏ at A after we read (transferable 7 → 2)
    mockPrisma.$transaction.mockImplementationOnce(async (fn: any) => {
      const working = clone(store);
      const tx = makeTx(working);
      working.find((r) => r.productId === 10 && r.outletId === A)!.renting = 8; // concurrent change seen by the guarded update
      store.find((r) => r.productId === 10 && r.outletId === A)!.renting = 8; // and committed
      return fn(tx);
    });
    const res = await send({
      fromOutletId: A,
      toOutletId: B,
      items: [{ productId: 10, quantity: 5 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('STOCK_TRANSFER_INSUFFICIENT');
    expect(res.body.data).toMatchObject({ productId: 10, transferable: 2 });
    expect(find(10, B)!.stock).toBe(2);
  });

  it('two calls of 5 on 7 transferable: the second is refused, stock never goes below the units on rent', async () => {
    const first = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 5 }] });
    const second = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 5 }] });
    expect(first.status).toBe(200);
    expect(second.status).toBe(400);
    expect(find(10, A)!.stock).toBe(5);
    expect(find(10, B)!.stock).toBe(7);
  });
});

describe('errors', () => {
  it('a database failure answers the catalog sentence, not the exception text', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockPrisma.outlet.findMany.mockRejectedValueOnce(new Error('select * from "Outlet" failed at /srv/secret'));
    const res = await send({ fromOutletId: A, toOutletId: B, items: [{ productId: 10, quantity: 1 }] });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
    spy.mockRestore();
  });
});
