/**
 * BF-VAR-01..11: child products (loại) on the real API and database (#1305).
 * A variant is a Product row with groupId: stock, availability and orders stay per variant, an old app sees each
 * variant as an ordinary product, and the shared part (deposit, images, category, description) never drifts.
 */
const { Session, describeE2E, rentBody, futureWindow, uniqueName, must } = require('../helpers/api');

describeE2E('BF-VAR child products', () => {
  let s;
  let outletId;

  beforeAll(async () => {
    s = await Session.login('merchant');
    outletId = await s.defaultOutletId();
  });

  const variant = (variantName, stock, extra = {}) => ({ variantName, outletStock: [{ outletId, stock }], ...extra });

  async function createGroup(over = {}) {
    const name = over.name || uniqueName('Ao dai');
    const body = {
      name,
      rentPrice: 300000,
      deposit: 500000,
      description: 'Lua',
      pricingOptions: [{ type: 'FIXED', price: 300000, isDefault: true }],
      variants: [variant('S', 2), variant('M', 3), variant('L', 1)],
      ...over,
    };
    const data = await must(s.postForm('/api/products', body), 'create group');
    return { name, data, group: data.group, variants: data.group.variants };
  }

  async function listAll(search) {
    const data = await must(s.get(`/api/products?search=${encodeURIComponent(search)}&limit=50`), 'list products');
    return data.products || data.items || data;
  }

  test('BF-VAR-01 a main product with 3 variants: 3 products, each named "<main> · <variant>", own stock and barcode', async () => {
    const { name, group, variants } = await createGroup();
    expect(group.name).toBe(name);
    expect(variants.map((v) => v.name)).toEqual([`${name} · S`, `${name} · M`, `${name} · L`]);
    expect(variants.map((v) => v.totalStock)).toEqual([2, 3, 1]);
    expect(new Set(variants.map((v) => v.barcode)).size).toBe(3);
    // an old app lists each variant as one ordinary product, with the three new keys
    const rows = (await listAll(name)).filter((p) => p.name.startsWith(name));
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.groupId).toBe(group.id);
      expect(row.variantName).toBeTruthy();
      expect(row.ownPrice).toBe(false);
      expect(row.rentPrice).toBe(300000);
      expect(row.deposit).toBe(500000);
    }
  });

  test('BF-VAR-02 a PUT on one variant from an old app: the name stays, the deposit reaches every variant', async () => {
    const { name, variants } = await createGroup();
    const saved = await must(s.updateProduct(variants[0].id, { name: 'Ten khac han', deposit: 800000 }), 'put variant');
    expect((saved.product || saved).name).toBe(`${name} · S`);
    for (const v of variants) expect((await s.getProduct(v.id)).deposit).toBe(800000);
  });

  test('BF-VAR-03 a different price on one variant makes it "own price"; the others keep the group price', async () => {
    const { variants } = await createGroup();
    await must(s.updateProduct(variants[1].id, { rentPrice: 350000, pricingOptions: [{ type: 'FIXED', price: 350000, isDefault: true }] }), 'put price');
    const m = await s.getProduct(variants[1].id);
    expect(m.ownPrice).toBe(true);
    expect(m.rentPrice).toBe(350000);
    expect((await s.getProduct(variants[0].id)).rentPrice).toBe(300000);
    expect((await s.getProduct(variants[0].id)).ownPrice).toBe(false);
    // switched off: the variant takes the group price back
    await must(s.updateProduct(variants[1].id, { ownPrice: false }), 'own price off');
    const back = await s.getProduct(variants[1].id);
    expect(back.ownPrice).toBe(false);
    expect(back.rentPrice).toBe(300000);
  });

  test('BF-VAR-04 an order holds one variant; the others stay free', async () => {
    const { variants } = await createGroup();
    const win = futureWindow(3);
    const customer = await s.createCustomer();
    await s.createOrder(rentBody({ customer, lines: [{ product: { ...variants[2], outletId } }], from: win.from, to: win.to }).body);
    const l = await s.availability(variants[2].id, win);
    const m = await s.availability(variants[1].id, win);
    expect(l.effectivelyAvailable ?? l.totalAvailableStock).toBe(0);
    expect(m.effectivelyAvailable ?? m.totalAvailableStock).toBe(3);
  });

  test('BF-VAR-05 adding variants to a plain product: it keeps its id, stock and barcode', async () => {
    const plain = await s.createProduct({ kind: 'FIXED', price: 200000, deposit: 100000, stock: 4 });
    const before = await s.getProduct(plain.id);
    const res = await must(s.post(`/api/products/${plain.id}/variants`, { variantName: 'S', variants: [variant('M', 2)] }), 'add variants');
    expect(res.variants).toHaveLength(1);
    const first = await s.getProduct(plain.id);
    expect(first.id).toBe(plain.id);
    expect(first.variantName).toBe('S');
    expect(first.barcode).toBe(before.barcode);
    expect(first.totalStock).toBe(4);
    expect(first.name).toBe(`${before.name} · S`);
    const second = await s.getProduct(res.variants[0].id);
    expect(second.deposit).toBe(100000);
    expect(second.rentPrice).toBe(200000);
    expect(second.groupId).toBe(first.groupId);
  });

  test('BF-VAR-06 a variant name that repeats is refused and nothing is created', async () => {
    const name = uniqueName('Vest');
    const r = await s.postForm('/api/products', { name, rentPrice: 1, variants: [variant('S', 1), variant(' s', 1)] });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PRODUCT_VARIANT_NAME_DUPLICATE');
    expect((await listAll(name)).filter((p) => p.name.startsWith(name))).toHaveLength(0);
    const blank = await s.postForm('/api/products', { name, rentPrice: 1, variants: [variant('  ', 1)] });
    expect(blank.body.code).toBe('PRODUCT_VARIANT_NAME_REQUIRED');
  });

  test('BF-VAR-07 delete: a variant on an open order stays; the last variant takes the main product', async () => {
    const { group, variants } = await createGroup({ variants: [variant('S', 2), variant('M', 2)] });
    const win = futureWindow(2);
    const customer = await s.createCustomer();
    await s.createOrder(rentBody({ customer, lines: [{ product: { ...variants[0], outletId } }], from: win.from, to: win.to }).body);
    const blocked = await s.delete(`/api/products/${variants[0].id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('PRODUCT_HAS_OPEN_ORDERS');
    // the main product cannot go while one variant is on an open order, and nothing is deleted
    const groupBlocked = await s.delete(`/api/product-groups/${group.id}`);
    expect(groupBlocked.status).toBe(409);
    expect((await s.get(`/api/products/${variants[1].id}`)).status).toBe(200);
    // the free variant goes; the main product stays while one variant is left
    await must(s.delete(`/api/products/${variants[1].id}`), 'delete variant M');
    expect((await s.get(`/api/product-groups/${group.id}`)).status).toBe(200);
  });

  test('BF-VAR-08 deleting a main product deletes every variant', async () => {
    const { group, variants } = await createGroup({ variants: [variant('S', 1), variant('M', 1)] });
    await must(s.delete(`/api/product-groups/${group.id}`), 'delete group');
    expect((await s.get(`/api/product-groups/${group.id}`)).status).toBe(404);
    for (const v of variants) expect((await s.get(`/api/products/${v.id}`)).status).toBe(404);
  });

  test('BF-VAR-09 renaming the main product renames every variant; a plain product is unchanged', async () => {
    const { name, group, variants } = await createGroup({ variants: [variant('S', 1), variant('M', 1)] });
    const renamed = `${name} moi`;
    await must(s.put(`/api/product-groups/${group.id}`, { name: renamed, deposit: 650000 }), 'rename group');
    expect((await s.getProduct(variants[0].id)).name).toBe(`${renamed} · S`);
    expect((await s.getProduct(variants[1].id)).deposit).toBe(650000);
    const plain = await s.createProduct({ kind: 'FIXED', stock: 1 });
    expect((await s.getProduct(plain.id)).groupId ?? null).toBeNull();
  });

  async function listGrouped(search, extra = '') {
    const data = await must(s.get(`/api/products?grouped=1&search=${encodeURIComponent(search)}&limit=50${extra}`), 'list grouped');
    return data;
  }

  test('BF-VAR-10 grouped=1: one row per main product (its first variant) with group.variants; a plain product is one row', async () => {
    const { name, group, variants } = await createGroup();
    const plainName = uniqueName(`${name} thuong`);
    await s.createProduct({ name: plainName, kind: 'FIXED', stock: 1 });
    const data = await listGrouped(name);
    const rows = data.products.filter((p) => p.name.startsWith(name));
    // 1 row for the group + 1 for the plain product (its name starts with the same words)
    const groupRow = rows.find((p) => p.groupId === group.id);
    expect(groupRow.id).toBe(variants[0].id);
    expect(rows.filter((p) => p.groupId === group.id)).toHaveLength(1);
    expect(groupRow.group.id).toBe(group.id);
    expect(groupRow.group.name).toBe(name);
    expect(groupRow.group.variants.map((v) => v.variantName)).toEqual(['S', 'M', 'L']);
    expect(groupRow.group.variants.map((v) => v.id)).toEqual(variants.map((v) => v.id));
    for (const v of groupRow.group.variants) {
      expect(typeof v.barcode).toBe('string');
      expect(v.ownPrice).toBe(false);
      expect(Array.isArray(v.outletStock)).toBe(true);
      expect(typeof v.available).toBe('number');
    }
    expect(rows.find((p) => p.name === plainName).group).toBeUndefined();
    // the same list without grouped=1 is unchanged: every variant is a row, no `group` key
    const old = (await listAll(name)).filter((p) => p.name.startsWith(name) && p.groupId === group.id);
    expect(old).toHaveLength(3);
    expect(old.every((p) => p.group === undefined)).toBe(true);
  });

  test('BF-VAR-11 grouped=1: a barcode of the last variant finds the main product row; pages count rows', async () => {
    const { name, group, variants } = await createGroup();
    const byBarcode = await listGrouped(variants[2].barcode);
    const row = byBarcode.products.find((p) => p.groupId === group.id);
    expect(row).toBeTruthy();
    expect(row.id).toBe(variants[0].id);
    expect(row.group.variants).toHaveLength(3);
    const first = await listGrouped(name, '&page=1');
    expect(first.total).toBe(first.products.length);
    const paged = await must(s.get(`/api/products?grouped=1&search=${encodeURIComponent(name)}&limit=1&page=1`), 'page 1');
    expect(paged.total).toBe(first.total);
    expect(paged.products).toHaveLength(1);
  });
});
