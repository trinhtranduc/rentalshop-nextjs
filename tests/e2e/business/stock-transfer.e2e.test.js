/**
 * BF-XFER — Chuyển kho nhiều sản phẩm giữa hai chi nhánh (#1823, spec .agent/changes/1823-stock-transfer).
 *
 * POST /api/products/stock-transfer { fromOutletId, toOutletId, items: [{ productId, quantity }] }
 *  - only the owner (MERCHANT) and ADMIN; branch roles 403;
 *  - a branch sends at most stock - renting; one line refused = nothing changes (one transaction);
 *  - two calls at the same moment never take stock below the units on rent;
 *  - the receiving branch gets the row when it has none, and shows the product; renting never changes;
 *  - one AuditLog row per product, shown by GET /api/products/{id}/changes as PRODUCT_STOCK + `transfer`.
 * Own merchant, plan, branches and users (helpers/subscription.js). Every case checks the answer and the rows.
 * Run: scripts/e2e/business-e2e.sh -- stock-transfer   (needs E2E_API_URL + a local E2E_DATABASE_URL).
 */
const { describeE2E, uniqueName } = require('../helpers/api');
const S = require('../helpers/subscription');

const describeX = S.hasDb ? describeE2E : describe.skip;
const OPEN = { outlets: -1, users: -1, products: -1, customers: -1, orders: -1 };
const brief = (r) => ({ status: r.status, code: r.body?.code });

let ipSeq = 0;
async function login(creds) {
  const s = await S.login(creds);
  ipSeq += 1;
  return s.asPlatform({ ...S.MOBILE_HEADERS, 'x-forwarded-for': `10.245.${process.pid % 250}.${ipSeq % 250}` });
}

/** { [outletId]: 'stock/available/renting/isListed' } of every OutletStock row of a product. */
function stockOf(productId) {
  const raw = S.sql(
    `SELECT coalesce(string_agg("outletId" || '=' || stock || '/' || available || '/' || renting || '/' || "isListed", ',' ORDER BY "outletId"), '')
       FROM "OutletStock" WHERE "productId" = ${productId}`
  );
  const out = {};
  for (const part of raw.split(',').filter(Boolean)) {
    const [k, v] = part.split('=');
    out[k] = v.replace(/true$/, 't').replace(/false$/, 'f');
  }
  return out;
}
const auditCount = (productId) =>
  Number(S.sql(`SELECT count(*) FROM "AuditLog" WHERE "entityType" = 'Product' AND "entityId" = '${productId}' AND action = 'STOCK_TRANSFER'`));
const totalStock = (productId) => Number(S.sql(`SELECT "totalStock" FROM "Product" WHERE id = ${productId}`));

/** Sets the row (creating it): stock, renting, available = stock - renting, listed. */
function setRow(productId, outletId, stock, renting, listed = true) {
  S.sql(`DELETE FROM "OutletStock" WHERE "productId" = ${productId} AND "outletId" = ${outletId}`);
  S.sql(
    `INSERT INTO "OutletStock"("productId", "outletId", stock, renting, available, "isListed", "updatedAt")
     VALUES (${productId}, ${outletId}, ${stock}, ${renting}, ${Math.max(0, stock - renting)}, ${listed}, now())`
  );
}

async function makeProduct(session, name, a, b) {
  const r = await session.postForm('/api/products', {
    name,
    rentPrice: 100000,
    deposit: 0,
    totalStock: 0,
    outletStock: [{ outletId: a, stock: 1 }],
    pricingOptions: [{ type: 'FIXED', price: 100000, isDefault: true }]
  });
  if (!r.ok) throw new Error(`create product failed: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  const id = (r.body.data.product || r.body.data).id;
  return id;
}

describeX('BF-XFER stock transfer between branches (#1823)', () => {
  let w;
  let A; // default outlet
  let B; // second outlet
  let m; // MERCHANT
  let oa; // OUTLET_ADMIN of A
  let staff;
  let kho;
  let ao; // "Áo dài đỏ"
  let vest; // "Vest đen"
  const go = (session, body) => session.post('/api/products/stock-transfer', body);
  const body = (items, from = A, to = B) => ({ fromOutletId: from, toOutletId: to, items });

  /** Example numbers of the spec: Áo dài đỏ A 10 (3 on rent) / B 2; Vest đen A 4 / B no row. */
  function reset() {
    setRow(ao, A, 10, 3);
    setRow(ao, B, 2, 0, false);
    setRow(vest, A, 4, 0);
    S.sql(`DELETE FROM "OutletStock" WHERE "productId" = ${vest} AND "outletId" = ${B}`);
    S.sql(`UPDATE "Product" SET "totalStock" = 12 WHERE id = ${ao}`);
    S.sql(`UPDATE "Product" SET "totalStock" = 4 WHERE id = ${vest}`);
    S.sql(`DELETE FROM "AuditLog" WHERE "entityType" = 'Product' AND action = 'STOCK_TRANSFER' AND "entityId" IN ('${ao}', '${vest}')`);
  }

  beforeAll(async () => {
    w = S.createWorld('xfer', { limits: OPEN });
    A = w.outletId;
    m = await login(w.merchant);
    const created = await m.post('/api/outlets', { name: `CN Thu Duc ${w.id}`, address: 'TP HCM' });
    if (!created.ok) throw new Error(`create outlet failed: ${created.status}`);
    B = created.body.data.id;
    const oaCreds = { email: `xfer.${w.id}.oa@e2e.test`, password: S.PASSWORD };
    S.createUser(w.merchantId, A, 'OUTLET_ADMIN', oaCreds.email, 'OA');
    oa = await login(oaCreds);
    staff = await login(w.staff);
    kho = await login(w.kho);
    ao = await makeProduct(m, uniqueName('Ao dai do'), A, B);
    vest = await makeProduct(m, uniqueName('Vest den'), A, B);
  });

  beforeEach(reset);

  test('BF-XFER-01 Áo dài đỏ 5: A 5/2/3, B 7/7/0 and shown; total stock unchanged; one audit row', async () => {
    const r = await go(m, body([{ productId: ao, quantity: 5 }]));
    expect(brief(r)).toEqual({ status: 200, code: 'PRODUCT_UPDATED_SUCCESS' });
    expect(r.body.data).toEqual({ transferred: 1, items: [{ productId: ao, from: { stock: 5, available: 2 }, to: { stock: 7, available: 7 } }] });
    expect(stockOf(ao)).toEqual({ [A]: '5/2/3/t', [B]: '7/7/0/t' });
    expect(totalStock(ao)).toBe(12);
    expect(auditCount(ao)).toBe(1);
  });

  test('BF-XFER-02 Áo dài đỏ 8 of 7 transferable: 400 STOCK_TRANSFER_INSUFFICIENT with name and number, nothing changes', async () => {
    const r = await go(m, body([{ productId: ao, quantity: 8 }]));
    expect(brief(r)).toEqual({ status: 400, code: 'STOCK_TRANSFER_INSUFFICIENT' });
    expect(r.body.data).toMatchObject({ productId: ao, transferable: 7, messageParams: { count: 7 } });
    expect(r.body.data.name).toMatch(/Ao dai do/);
    expect(stockOf(ao)).toEqual({ [A]: '10/7/3/t', [B]: '2/2/0/f' });
    expect(auditCount(ao)).toBe(0);
  });

  test('BF-XFER-03 two products in one call: B gets the missing Vest đen row (4/4/0, shown), A keeps its row at 0', async () => {
    const r = await go(m, body([{ productId: ao, quantity: 2 }, { productId: vest, quantity: 4 }]));
    expect(brief(r)).toEqual({ status: 200, code: 'PRODUCT_UPDATED_SUCCESS' });
    expect(r.body.data.transferred).toBe(2);
    expect(stockOf(vest)).toEqual({ [A]: '0/0/0/t', [B]: '4/4/0/t' });
    expect(stockOf(ao)).toEqual({ [A]: '8/5/3/t', [B]: '4/4/0/t' });
    expect(auditCount(ao) + auditCount(vest)).toBe(2);
  });

  test('BF-XFER-04 one line over the limit refuses the whole call: Áo dài đỏ is not changed either', async () => {
    const r = await go(m, body([{ productId: ao, quantity: 2 }, { productId: vest, quantity: 5 }]));
    expect(brief(r)).toEqual({ status: 400, code: 'STOCK_TRANSFER_INSUFFICIENT' });
    expect(r.body.data).toMatchObject({ productId: vest, transferable: 4 });
    expect(stockOf(ao)).toEqual({ [A]: '10/7/3/t', [B]: '2/2/0/f' });
    expect(stockOf(vest)).toEqual({ [A]: '4/4/0/t' });
    expect(auditCount(ao) + auditCount(vest)).toBe(0);
  });

  test('BF-XFER-05 OUTLET_ADMIN, OUTLET_STAFF and kho are refused (403); the rows stay', async () => {
    for (const who of [oa, staff, kho]) {
      const r = await go(who, body([{ productId: ao, quantity: 1 }]));
      expect(r.status).toBe(403);
    }
    expect(stockOf(ao)).toEqual({ [A]: '10/7/3/t', [B]: '2/2/0/f' });
    expect(auditCount(ao)).toBe(0);
  });

  test('BF-XFER-06 the same branch twice: 400 STOCK_TRANSFER_SAME_OUTLET; bad bodies 400 STOCK_TRANSFER_INVALID', async () => {
    expect(brief(await go(m, body([{ productId: ao, quantity: 1 }], A, A)))).toEqual({ status: 400, code: 'STOCK_TRANSFER_SAME_OUTLET' });
    expect(brief(await go(m, body([])))).toEqual({ status: 400, code: 'STOCK_TRANSFER_INVALID' });
    expect(brief(await go(m, body([{ productId: ao, quantity: 0 }])))).toEqual({ status: 400, code: 'STOCK_TRANSFER_INVALID' });
    expect(brief(await go(m, body([{ productId: ao, quantity: 1 }, { productId: ao, quantity: 1 }])))).toEqual({ status: 400, code: 'STOCK_TRANSFER_INVALID' });
    expect(stockOf(ao)).toEqual({ [A]: '10/7/3/t', [B]: '2/2/0/f' });
  });

  test('BF-XFER-07 a branch of another shop is 404 OUTLET_NOT_FOUND; a product of another shop is 404 PRODUCT_NOT_FOUND', async () => {
    const other = S.createWorld('xfer-other', { limits: OPEN });
    const om = await login(other.merchant);
    const foreign = await makeProduct(om, uniqueName('SP shop khac'), other.outletId, other.outletId);
    expect(brief(await go(m, body([{ productId: ao, quantity: 1 }], A, other.outletId)))).toEqual({ status: 404, code: 'OUTLET_NOT_FOUND' });
    expect(brief(await go(m, body([{ productId: foreign, quantity: 1 }])))).toEqual({ status: 404, code: 'PRODUCT_NOT_FOUND' });
    expect(stockOf(ao)).toEqual({ [A]: '10/7/3/t', [B]: '2/2/0/f' });
  });

  test('BF-XFER-08 two calls at the same moment (5 + 5 of 7): one wins, one is refused, stock never below the units on rent', async () => {
    const [x, y] = await Promise.all([go(m, body([{ productId: ao, quantity: 5 }])), go(m, body([{ productId: ao, quantity: 5 }]))]);
    expect([x.status, y.status].sort()).toEqual([200, 400]);
    expect(stockOf(ao)).toEqual({ [A]: '5/2/3/t', [B]: '7/7/0/t' });
    expect(auditCount(ao)).toBe(1);
  });

  test('BF-XFER-09 the history of the product shows "Chuyển kho": PRODUCT_STOCK, both branches, and the transfer', async () => {
    await go(m, body([{ productId: ao, quantity: 5 }]));
    const r = await m.get(`/api/products/${ao}/changes`);
    expect(r.status).toBe(200);
    const entry = r.body.data.entries.find((e) => e.transfer);
    expect(entry).toMatchObject({ kind: 'PRODUCT_STOCK', transfer: { quantity: 5 } });
    expect(entry.transfer.from).toMatch(/E2E outlet/);
    expect(entry.transfer.to).toMatch(/CN Thu Duc/);
    expect(entry.changes.map((c) => [c.from, c.to])).toEqual([[10, 5], [2, 7]]);
    expect(entry.actor).toMatchObject({ role: 'MERCHANT' });
  });

  test('BF-XFER-10 the stock page and the product detail show the new numbers per branch', async () => {
    await go(m, body([{ productId: ao, quantity: 5 }]));
    const p = await m.get(`/api/products/${ao}`);
    const rows = Object.fromEntries(p.body.data.outletStock.map((o) => [o.outlet.id, [o.stock, o.renting, o.available]]));
    expect(rows).toEqual({ [A]: [5, 3, 2], [B]: [7, 0, 7] });
  });
});
