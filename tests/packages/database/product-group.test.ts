/**
 * #1305 Child products (loại). A variant is a Product row with groupId, so stock, availability, orders and barcodes
 * keep working per productId. These tests run the real product-group functions on an in-memory store and read
 * what they write (rules 3, 4, 5, 6, 10, 13, 32 of the spec).
 */
type Opt = { type: string; price: number; isDefault: boolean; isActive: boolean; sortOrder: number };
type P = {
  id: number;
  merchantId: number;
  name: string;
  barcode: string | null;
  description: string | null;
  deposit: number;
  images: any;
  categoryId: number;
  rentPrice: number;
  salePrice: number | null;
  costPrice: number | null;
  pricingType: string | null;
  durationConfig: string | null;
  groupId: number | null;
  variantName: string | null;
  ownPrice: boolean;
  variantSort: number;
  deletedAt: Date | null;
  options: Opt[];
};
type G = { id: number; merchantId: number; name: string; deletedAt: Date | null };
type S = { productId: number; outletId: number; stock: number; available: number; renting: number; isListed: boolean };

let products: P[] = [];
let groups: G[] = [];
let stocks: S[] = [];
let nextProduct = 1;
let nextGroup = 1;

const matches = (p: P, w: any): boolean =>
  (w.id === undefined || (typeof w.id === 'number' ? p.id === w.id : w.id.not === undefined || p.id !== w.id.not)) &&
  (w.groupId === undefined || p.groupId === w.groupId) &&
  (w.merchantId === undefined || p.merchantId === w.merchantId) &&
  (w.barcode === undefined || p.barcode === w.barcode) &&
  (w.deletedAt === undefined || (w.deletedAt === null ? p.deletedAt === null : true));

const withOptions = (p: P) => ({ ...p, pricingOptions: p.options.map((o) => ({ ...o })) });

const tx: any = {
  productGroup: {
    create: jest.fn(async ({ data }: any) => {
      const g = { id: nextGroup++, deletedAt: null, ...data };
      groups.push(g);
      return g;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const g = groups.find((x) => x.id === where.id)!;
      Object.assign(g, data);
      return g;
    }),
    findUnique: jest.fn(async ({ where }: any) => groups.find((x) => x.id === where.id) || null),
  },
  product: {
    create: jest.fn(async ({ data }: any) => {
      const p: P = {
        id: nextProduct++, barcode: null, description: null, deposit: 0, images: [], salePrice: null, costPrice: null,
        pricingType: null, durationConfig: null, groupId: null, variantName: null, ownPrice: false, variantSort: 0,
        deletedAt: null, options: [], ...data,
      };
      products.push(p);
      return withOptions(p);
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const p = products.find((x) => x.id === where.id)!;
      Object.assign(p, data);
      return withOptions(p);
    }),
    findUnique: jest.fn(async ({ where }: any) => {
      const p = products.find((x) => x.id === where.id);
      return p ? withOptions(p) : null;
    }),
    findFirst: jest.fn(async ({ where }: any) => {
      const p = products.find((x) => matches(x, where));
      return p ? withOptions(p) : null;
    }),
    findMany: jest.fn(async ({ where }: any) =>
      products.filter((x) => matches(x, where)).sort((a, b) => a.variantSort - b.variantSort).map(withOptions)
    ),
  },
  productPricingOption: {
    deleteMany: jest.fn(async ({ where }: any) => {
      const p = products.find((x) => x.id === where.productId);
      if (p) p.options = [];
      return { count: 0 };
    }),
    createMany: jest.fn(async ({ data }: any) => {
      for (const row of data) products.find((x) => x.id === row.productId)!.options.push({ ...row });
      return { count: data.length };
    }),
  },
  outletStock: {
    createMany: jest.fn(async ({ data }: any) => {
      stocks.push(...data);
      return { count: data.length };
    }),
  },
};
const mockPrisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
jest.mock('../../../packages/database/src/client', () => ({ prisma: mockPrisma }));

import {
  checkVariantNames,
  variantFullName,
  propagateGroupShared,
  applyVariantUpdateRules,
  createGroupWithVariants,
  convertProductToGroup,
  addVariants,
  renameGroup,
  updateGroupShared,
} from '../../../packages/database/src/product-group';

const seedPlain = (over: Partial<P> = {}): P => {
  const p: P = {
    id: nextProduct++, merchantId: 1, name: 'Áo dài cưới đỏ', barcode: '111', description: 'Lụa', deposit: 500000,
    images: ['a.jpg'], categoryId: 7, rentPrice: 300000, salePrice: 900000, costPrice: 400000, pricingType: 'FIXED',
    durationConfig: null, groupId: null, variantName: null, ownPrice: false, variantSort: 0, deletedAt: null,
    options: [{ type: 'FIXED', price: 300000, isDefault: true, isActive: true, sortOrder: 0 }], ...over,
  };
  products.push(p);
  return p;
};

beforeEach(() => {
  products = [];
  groups = [];
  stocks = [];
  nextProduct = 1;
  nextGroup = 1;
  jest.clearAllMocks();
});

describe('names (rules 3, 6)', () => {
  it('full name is "<group> · <variant>"', () => {
    expect(variantFullName('Áo dài cưới đỏ', 'S')).toBe('Áo dài cưới đỏ · S');
  });

  it('accepts distinct names', () => {
    expect(checkVariantNames(['S', 'M', 'L'])).toBeNull();
  });

  it('rejects a blank name, also spaces only', () => {
    expect(checkVariantNames(['S', '   '])).toBe('PRODUCT_VARIANT_NAME_REQUIRED');
    expect(checkVariantNames([''])).toBe('PRODUCT_VARIANT_NAME_REQUIRED');
  });

  it('rejects a name longer than 40', () => {
    expect(checkVariantNames(['x'.repeat(41)])).toBe('PRODUCT_VARIANT_NAME_REQUIRED');
    expect(checkVariantNames(['x'.repeat(40)])).toBeNull();
  });

  it('rejects a duplicate, case and spaces ignored, also against the names already there', () => {
    expect(checkVariantNames(['S', ' s '])).toBe('PRODUCT_VARIANT_NAME_DUPLICATE');
    expect(checkVariantNames(['M'], ['S', 'm'])).toBe('PRODUCT_VARIANT_NAME_DUPLICATE');
  });

  it('rejects more than 50 variants in total', () => {
    const names = Array.from({ length: 51 }, (_, i) => `v${i}`);
    expect(checkVariantNames(names)).toBe('PRODUCT_VARIANT_LIMIT');
    expect(checkVariantNames(['new'], Array.from({ length: 50 }, (_, i) => `v${i}`))).toBe('PRODUCT_VARIANT_LIMIT');
  });
});

describe('createGroupWithVariants (rules 2, 3, 7)', () => {
  const base = {
    merchantId: 1, name: 'Áo dài cưới đỏ', categoryId: 7, description: 'Lụa', deposit: 500000, images: ['a.jpg'],
    rentPrice: 300000, salePrice: 900000, costPrice: 400000, pricingType: 'FIXED' as const,
    pricingOptions: [{ type: 'FIXED', price: 300000, isDefault: true, isActive: true, sortOrder: 0 }],
  };

  it('creates a group and one full Product per variant with its own stock rows', async () => {
    const res = await createGroupWithVariants({
      ...base,
      variants: [
        { variantName: 'S', outletStock: [{ outletId: 10, stock: 2, isListed: true }] },
        { variantName: 'M', outletStock: [{ outletId: 10, stock: 3, isListed: true }] },
      ],
    });
    expect(groups).toHaveLength(1);
    expect(products.map((p) => p.name)).toEqual(['Áo dài cưới đỏ · S', 'Áo dài cưới đỏ · M']);
    expect(products.map((p) => p.variantName)).toEqual(['S', 'M']);
    expect(products.map((p) => p.variantSort)).toEqual([0, 1]);
    expect(products.every((p) => p.groupId === groups[0].id && p.deposit === 500000 && p.rentPrice === 300000)).toBe(true);
    expect(products.every((p) => p.options.length === 1)).toBe(true);
    expect(stocks.map((s) => [s.productId, s.stock, s.available])).toEqual([[1, 2, 2], [2, 3, 3]]);
    expect(res.variants).toHaveLength(2);
  });

  it('gives each variant a barcode of its own', async () => {
    await createGroupWithVariants({ ...base, variants: [{ variantName: 'S', outletStock: [] }, { variantName: 'M', outletStock: [] }] });
    const codes = products.map((p) => p.barcode);
    expect(codes.every((c) => typeof c === 'string' && c.length >= 8)).toBe(true);
    expect(new Set(codes).size).toBe(2);
  });

  it('keeps the barcode a client sent', async () => {
    await createGroupWithVariants({ ...base, variants: [{ variantName: 'S', barcode: '8934', outletStock: [] }] });
    expect(products[0].barcode).toBe('8934');
  });

  it('a variant with its own price keeps it, the others take the group price', async () => {
    await createGroupWithVariants({
      ...base,
      variants: [
        { variantName: 'S', outletStock: [] },
        { variantName: 'XL', ownPrice: true, rentPrice: 350000, outletStock: [] },
      ],
    });
    expect(products[0]).toMatchObject({ ownPrice: false, rentPrice: 300000 });
    expect(products[1]).toMatchObject({ ownPrice: true, rentPrice: 350000 });
  });

  it('writes nothing when a name is invalid', async () => {
    await expect(
      createGroupWithVariants({ ...base, variants: [{ variantName: 'S', outletStock: [] }, { variantName: 's', outletStock: [] }] })
    ).rejects.toThrow('PRODUCT_VARIANT_NAME_DUPLICATE');
    expect(groups).toHaveLength(0);
    expect(products).toHaveLength(0);
  });
});

describe('convertProductToGroup (rules 10, 11)', () => {
  it('the product becomes the first variant and keeps its id, stock, barcode', async () => {
    const p = seedPlain();
    const res = await convertProductToGroup(p.id, {
      variantName: 'S',
      newVariants: [{ variantName: 'M', outletStock: [{ outletId: 10, stock: 4, isListed: true }] }],
    });
    expect(products[0]).toMatchObject({ id: p.id, name: 'Áo dài cưới đỏ · S', variantName: 'S', variantSort: 0, barcode: '111' });
    expect(products[0].groupId).toBe(groups[0].id);
    expect(groups[0].name).toBe('Áo dài cưới đỏ');
    expect(products[1]).toMatchObject({ name: 'Áo dài cưới đỏ · M', variantName: 'M', variantSort: 1, deposit: 500000, rentPrice: 300000 });
    expect(products[1].barcode).not.toBe('111');
    expect(products[1].options).toHaveLength(1);
    expect(res.group.id).toBe(groups[0].id);
  });

  it('refuses a product that is already a variant', async () => {
    const p = seedPlain({ groupId: 5, variantName: 'S' });
    await expect(convertProductToGroup(p.id, { variantName: 'S', newVariants: [] })).rejects.toThrow('PRODUCT_ALREADY_VARIANT');
  });

  it('refuses a name that repeats the first variant name', async () => {
    const p = seedPlain();
    await expect(
      convertProductToGroup(p.id, { variantName: 'S', newVariants: [{ variantName: 'S', outletStock: [] }] })
    ).rejects.toThrow('PRODUCT_VARIANT_NAME_DUPLICATE');
    expect(groups).toHaveLength(0);
    expect(products[0].groupId).toBeNull();
  });
});

describe('addVariants (rule 10 for a group that exists)', () => {
  it('copies the shared part and the group price, sorts after the last variant', async () => {
    await createGroupWithVariants({
      merchantId: 1, name: 'Vest', categoryId: 7, description: 'd', deposit: 200000, images: [], rentPrice: 100000,
      pricingType: 'FIXED', variants: [{ variantName: 'S', outletStock: [] }],
    });
    await addVariants(groups[0].id, [{ variantName: 'L', outletStock: [{ outletId: 10, stock: 1, isListed: true }] }]);
    expect(products[1]).toMatchObject({ name: 'Vest · L', variantSort: 1, deposit: 200000, rentPrice: 100000, groupId: groups[0].id });
  });

  it('refuses a name already in the group', async () => {
    await createGroupWithVariants({
      merchantId: 1, name: 'Vest', categoryId: 7, deposit: 0, images: [], rentPrice: 1, pricingType: 'FIXED',
      variants: [{ variantName: 'S', outletStock: [] }],
    });
    await expect(addVariants(groups[0].id, [{ variantName: ' s', outletStock: [] }])).rejects.toThrow('PRODUCT_VARIANT_NAME_DUPLICATE');
  });
});

describe('shared part never drifts (rules 4, 5, 32)', () => {
  const group = async () => {
    await createGroupWithVariants({
      merchantId: 1, name: 'Áo dài', categoryId: 7, description: 'Lụa', deposit: 500000, images: ['a.jpg'], rentPrice: 300000,
      salePrice: 900000, pricingType: 'FIXED',
      pricingOptions: [{ type: 'FIXED', price: 300000, isDefault: true, isActive: true, sortOrder: 0 }],
      variants: [
        { variantName: 'S', outletStock: [] },
        { variantName: 'M', outletStock: [] },
        { variantName: 'XL', ownPrice: true, rentPrice: 350000, outletStock: [] },
      ],
    });
  };

  it('propagateGroupShared copies deposit, images, category, description to every variant', async () => {
    await group();
    Object.assign(products[0], { deposit: 800000, images: ['b.jpg'], categoryId: 9, description: 'Mới' });
    await propagateGroupShared(tx, products[0].id);
    for (const p of products) expect(p).toMatchObject({ deposit: 800000, images: ['b.jpg'], categoryId: 9, description: 'Mới' });
  });

  it('does not touch the price of a variant with its own price', async () => {
    await group();
    Object.assign(products[0], { rentPrice: 320000 });
    await propagateGroupShared(tx, products[0].id, { price: true });
    expect(products[1].rentPrice).toBe(320000);
    expect(products[2].rentPrice).toBe(350000);
  });

  it('a variant with its own price does not push its price out', async () => {
    await group();
    Object.assign(products[2], { rentPrice: 999000 });
    await propagateGroupShared(tx, products[2].id, { price: true });
    expect(products[0].rentPrice).toBe(300000);
    expect(products[1].rentPrice).toBe(300000);
  });

  it('copies the pricing options with the price', async () => {
    await group();
    products[0].options = [{ type: 'DAILY', price: 120000, isDefault: true, isActive: true, sortOrder: 0 }];
    Object.assign(products[0], { rentPrice: 120000, pricingType: 'DAILY' });
    await propagateGroupShared(tx, products[0].id, { price: true });
    expect(products[1].options.map((o) => [o.type, o.price])).toEqual([['DAILY', 120000]]);
    expect(products[2].options.map((o) => o.price)).toEqual([350000]);
  });

  it('updateGroupShared writes the shared part to all variants and the price to those without their own', async () => {
    await group();
    await updateGroupShared(groups[0].id, { deposit: 700000, rentPrice: 310000, pricingType: 'FIXED' });
    expect(products.map((p) => p.deposit)).toEqual([700000, 700000, 700000]);
    expect(products.map((p) => p.rentPrice)).toEqual([310000, 310000, 350000]);
  });

  it('a plain product (no group) is not touched', async () => {
    const lone = seedPlain();
    await propagateGroupShared(tx, lone.id);
    expect(tx.product.update).not.toHaveBeenCalled();
  });
});

describe('renameGroup (rule 3)', () => {
  it('renames the group and every variant', async () => {
    await createGroupWithVariants({
      merchantId: 1, name: 'Áo dài', categoryId: 7, deposit: 0, images: [], rentPrice: 1, pricingType: 'FIXED',
      variants: [{ variantName: 'S', outletStock: [] }, { variantName: 'M', outletStock: [] }],
    });
    await renameGroup(groups[0].id, 'Áo dài đỏ');
    expect(groups[0].name).toBe('Áo dài đỏ');
    expect(products.map((p) => p.name)).toEqual(['Áo dài đỏ · S', 'Áo dài đỏ · M']);
  });
});

describe('applyVariantUpdateRules (rule 13, a PUT on one variant from an app that knows nothing of variants)', () => {
  const stored = { groupId: 3, ownPrice: false, rentPrice: 300000, salePrice: 900000, costPrice: 400000, pricingType: 'FIXED', durationConfig: null };

  it('ignores a new name', () => {
    expect(applyVariantUpdateRules(stored, { name: 'Tên khác', deposit: 1 }).name).toBeUndefined();
  });

  it('a price different from the stored one turns the variant into "own price" with the price sent', () => {
    const out = applyVariantUpdateRules(stored, { rentPrice: 350000 });
    expect(out).toMatchObject({ ownPrice: true, rentPrice: 350000 });
  });

  it('the same price changes nothing', () => {
    const out = applyVariantUpdateRules(stored, { rentPrice: 300000, deposit: 600000 });
    expect(out.ownPrice).toBeUndefined();
    expect(out.deposit).toBe(600000);
  });

  it('a plain product is untouched', () => {
    const out = applyVariantUpdateRules({ ...stored, groupId: null }, { name: 'Mới', rentPrice: 1 });
    expect(out).toMatchObject({ name: 'Mới', rentPrice: 1 });
    expect(out.ownPrice).toBeUndefined();
  });

  it('an explicit ownPrice false is kept as sent (the caller then takes the group price)', () => {
    const out = applyVariantUpdateRules({ ...stored, ownPrice: true }, { ownPrice: false });
    expect(out.ownPrice).toBe(false);
  });
});
