/**
 * #1305 A PUT on one variant (updateProduct) from an app that knows nothing of variants (spec rules 4, 13, 32):
 * - the name stays "<group> · <variant>";
 * - deposit, images, category, description go to every variant of the group;
 * - a different price makes the variant "own price"; the same price changes nothing;
 * - "Giá riêng" switched off takes the group price back.
 * Runs the real db.products.update (the one PUT /api/products/{id} calls) on an in-memory store.
 */
type Opt = { type: string; price: number; isDefault: boolean; isActive: boolean; sortOrder: number; productId?: number };
type P = {
  id: number; merchantId: number; name: string; barcode: string | null; description: string | null; deposit: number;
  images: any; categoryId: number; rentPrice: number; salePrice: number | null; costPrice: number | null;
  pricingType: string | null; durationConfig: string | null; groupId: number | null; variantName: string | null;
  ownPrice: boolean; variantSort: number; deletedAt: Date | null; options: Opt[];
};

let products: P[] = [];

const view = (p: P) => ({ ...p, pricingOptions: p.options.map((o) => ({ ...o })), merchant: { id: 1, name: 'm' }, category: { id: p.categoryId, name: 'c' } });
const matches = (p: P, w: any) =>
  (w.id === undefined || (typeof w.id === 'number' ? p.id === w.id : w.id.not === undefined || p.id !== w.id.not)) &&
  (w.groupId === undefined || p.groupId === w.groupId) &&
  (w.ownPrice === undefined || p.ownPrice === w.ownPrice) &&
  (w.deletedAt === undefined || (w.deletedAt === null ? p.deletedAt === null : true));

const tx: any = {
  product: {
    findUnique: jest.fn(async ({ where }: any) => {
      const p = products.find((x) => x.id === where.id);
      return p ? view(p) : null;
    }),
    findFirst: jest.fn(async ({ where }: any) => {
      const p = products.find((x) => matches(x, where));
      return p ? view(p) : null;
    }),
    findMany: jest.fn(async ({ where }: any) => products.filter((x) => matches(x, where)).map(view)),
    update: jest.fn(async ({ where, data }: any) => {
      const p = products.find((x) => x.id === where.id)!;
      const { pricingOptions, ...rest } = data;
      Object.assign(p, rest);
      // nested legacy price sync: updateMany on the default option
      if (pricingOptions?.updateMany) for (const o of p.options) if (o.isDefault) o.price = pricingOptions.updateMany.data.price;
      return view(p);
    }),
  },
  productPricingOption: {
    count: jest.fn(async () => 0),
    findMany: jest.fn(async () => []),
    deleteMany: jest.fn(async ({ where }: any) => {
      products.find((x) => x.id === where.productId)!.options = [];
      return { count: 0 };
    }),
    createMany: jest.fn(async ({ data }: any) => {
      for (const row of data) products.find((x) => x.id === row.productId)!.options.push({ ...row });
      return { count: data.length };
    }),
  },
};
const mockPrisma: any = { ...tx, category: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id })) }, $transaction: jest.fn(async (fn: any) => fn(tx)) };
jest.mock('../../../packages/database/src/client', () => ({ prisma: mockPrisma }));
jest.mock('@rentalshop/utils', () => ({
  removeVietnameseDiacritics: (s: string) => s,
  normalizeStartDate: (d: any) => d,
  normalizeEndDate: (d: any) => d,
  formatFullName: (a: string, b: string) => [a, b].filter(Boolean).join(' '),
  parseProductImages: (v: any) => (Array.isArray(v) ? v : []),
  REVENUE_PLAN_SELECT: {},
}));

import { simplifiedProducts } from '../../../packages/database/src/product';

const updateProduct = (id: number, data: any) => simplifiedProducts.update(id, { ...data });

const variant = (id: number, name: string, over: Partial<P> = {}): P => ({
  id, merchantId: 1, name: `Áo dài · ${name}`, barcode: `b${id}`, description: 'Lụa', deposit: 500000, images: ['a.jpg'],
  categoryId: 7, rentPrice: 300000, salePrice: 900000, costPrice: 400000, pricingType: 'FIXED', durationConfig: null,
  groupId: 1, variantName: name, ownPrice: false, variantSort: id, deletedAt: null,
  options: [{ type: 'FIXED', price: 300000, isDefault: true, isActive: true, sortOrder: 0 }], ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  products = [variant(1, 'S'), variant(2, 'M'), variant(3, 'XL', { ownPrice: true, rentPrice: 350000, options: [{ type: 'FIXED', price: 350000, isDefault: true, isActive: true, sortOrder: 0 }] })];
});

describe('db.products.update on a variant (#1305)', () => {
  it('ignores a new name', async () => {
    await updateProduct(1, { name: 'Tên khác hẳn' });
    expect(products[0].name).toBe('Áo dài · S');
  });

  it('deposit, images, category and description reach every variant', async () => {
    await updateProduct(1, { deposit: 800000, images: ['b.jpg'], categoryId: 9, description: 'Mới' });
    for (const p of products) expect(p).toMatchObject({ deposit: 800000, images: ['b.jpg'], categoryId: 9, description: 'Mới' });
  });

  it('a different price makes the variant "own price" and moves nobody else', async () => {
    await updateProduct(1, { rentPrice: 320000 });
    expect(products[0]).toMatchObject({ ownPrice: true, rentPrice: 320000 });
    expect(products[1].rentPrice).toBe(300000);
    expect(products[2].rentPrice).toBe(350000);
  });

  it('the same price sent back (an old app saves the whole form) changes no price flag', async () => {
    await updateProduct(2, { rentPrice: 300000, salePrice: 900000, deposit: 600000 });
    expect(products[1].ownPrice).toBe(false);
    expect(products.map((p) => p.deposit)).toEqual([600000, 600000, 600000]);
  });

  it('own price switched off takes the group price back, with its options', async () => {
    await updateProduct(3, { ownPrice: false });
    expect(products[2]).toMatchObject({ ownPrice: false, rentPrice: 300000 });
    expect(products[2].options.map((o) => o.price)).toEqual([300000]);
  });

  it('stock and barcode stay the variant\'s own', async () => {
    await updateProduct(2, { barcode: 'new-code', totalStock: 7 });
    expect(products[1]).toMatchObject({ barcode: 'new-code' });
    expect(products[0].barcode).toBe('b1');
  });

  it('a plain product is saved as before: name changes, nothing is pushed to others', async () => {
    products.push({ ...variant(9, 'x'), groupId: null, variantName: null, name: 'Vest' });
    await updateProduct(9, { name: 'Vest mới', deposit: 1, rentPrice: 5 });
    expect(products[3]).toMatchObject({ name: 'Vest mới', deposit: 1, rentPrice: 5, ownPrice: false });
    expect(products[0].deposit).toBe(500000);
  });
});
