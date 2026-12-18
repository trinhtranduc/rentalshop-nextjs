/**
 * BF-AV-08..10: batch-availability counts an order once per product, however many rows it has (#1795).
 *
 * 16/12/2026 BOT-023: an order with two rows of the same product (1 + 1) was counted 2 × 2 = 4, so a 10-piece product
 * with 9 held on the busiest day showed "Hết" in the cart. Here: stock 4, one order of two rows (1 + 1), one order of
 * three rows (1 + 1 + 1) on other days, then the cart question for each window.
 */
const { Session, describeE2E, rentBody, futureWindow } = require('../helpers/api');

describeE2E('BF-AV-08 batch-availability, order with several rows of one product', () => {
  let s;
  let product;

  beforeAll(async () => {
    s = await Session.login('merchant');
    product = await s.createProduct({ kind: 'FIXED', price: 100000, stock: 4 });
  });

  async function orderOf(rows, win) {
    const customer = await s.createCustomer();
    return s.createOrder(rentBody({ customer, lines: Array.from({ length: rows }, () => ({ product })), from: win.from, to: win.to }).body);
  }

  test('BF-AV-08 two rows (1 + 1) hold 2 of 4: 2 free, conflicts lists 2 rows', async () => {
    const win = futureWindow(3);
    await orderOf(2, win);
    const batch = await s.batchAvailability([{ productId: product.id, quantity: 2 }], win);
    const result = batch.results[0];
    const outlet = result.availabilityByOutlet[0];
    expect(outlet.conflictingQuantity).toBe(2);
    expect(outlet.effectivelyAvailable).toBe(2);
    expect(result.isAvailable).toBe(true);
    expect(outlet.conflicts).toHaveLength(2);
  });

  test('BF-AV-09 three rows (1 + 1 + 1) hold 3 of 4: 1 free, 2 does not fit', async () => {
    const win = futureWindow(3);
    await orderOf(3, win);
    const one = await s.batchAvailability([{ productId: product.id, quantity: 1 }], win);
    expect(one.results[0].availabilityByOutlet[0].conflictingQuantity).toBe(3);
    expect(one.results[0].availabilityByOutlet[0].effectivelyAvailable).toBe(1);
    expect(one.results[0].isAvailable).toBe(true);
    const two = await s.batchAvailability([{ productId: product.id, quantity: 2 }], win);
    expect(two.results[0].isAvailable).toBe(false);
  });

  test('BF-AV-10 the single-product route says the same as the cart check', async () => {
    const win = futureWindow(2);
    await orderOf(2, win);
    const batch = await s.batchAvailability([{ productId: product.id, quantity: 1 }], win);
    const single = await s.availability(product.id, win);
    expect(batch.results[0].availabilityByOutlet[0].effectivelyAvailable).toBe(single.effectivelyAvailable ?? single.totalAvailableStock);
    expect(batch.results[0].availabilityByOutlet[0].effectivelyAvailable).toBe(2);
  });
});
