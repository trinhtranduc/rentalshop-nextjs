/** #1823 Chuyển kho dialog rules (apps/client/app/products/list/transfer-model.ts), same numbers as the spec examples */
import {
  MAX_TRANSFER_PRODUCTS,
  buildItems,
  canOpenTransfer,
  canSubmit,
  clearAboveTransferable,
  fillAllText,
  initialBranches,
  lineState,
  openBranches,
  pickBranch,
  stockAt,
  toTransferProduct,
  transferableAt,
  transferTotals,
} from '../apps/client/app/products/list/transfer-model';

const A = 1;
const B = 3;
const ao = toTransferProduct({
  id: 10,
  name: ' Áo dài đỏ ',
  outletStock: [
    { stock: 10, renting: 3, outlet: { id: A } },
    { stock: '2', renting: 0, outletId: B },
  ],
});
const vest = toTransferProduct({ id: 11, name: 'Vest đen', outletStock: [{ stock: 4, renting: 0, outlet: { id: A } }] });
const products = [ao, vest];

describe('toTransferProduct / transferableAt', () => {
  it('reads the branch id from the list shape and the detail shape; trims the name', () => {
    expect(ao).toEqual({ id: 10, name: 'Áo dài đỏ', rows: [{ outletId: A, stock: 10, renting: 3 }, { outletId: B, stock: 2, renting: 0 }] });
  });
  it('stock - renting, 0 without a row, never below 0', () => {
    expect(transferableAt(ao, A)).toBe(7);
    expect(transferableAt(vest, B)).toBe(0);
    expect(transferableAt(toTransferProduct({ id: 1, outletStock: [{ stock: 1, renting: 4, outlet: { id: A } }] }), A)).toBe(0);
    expect(transferableAt(ao, null)).toBe(0);
  });
  it('drops a row with no branch id and survives no outletStock', () => {
    expect(toTransferProduct({ id: 5, outletStock: [{ stock: 3 }] }).rows).toEqual([]);
    expect(toTransferProduct({ id: 5, outletStock: null }).rows).toEqual([]);
  });
});

describe('who sees Sửa', () => {
  const two = [{ isActive: true }, { isActive: true }];
  it('owner and ADMIN with two open branches', () => {
    expect(canOpenTransfer('MERCHANT', two)).toBe(true);
    expect(canOpenTransfer('ADMIN', two)).toBe(true);
  });
  it('branch roles never; one open branch (a closed one does not count) never', () => {
    for (const r of ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY', 'OPS', undefined]) expect(canOpenTransfer(r, two)).toBe(false);
    expect(canOpenTransfer('MERCHANT', [{ isActive: true }, { isActive: false }])).toBe(false);
    expect(canOpenTransfer('MERCHANT', [])).toBe(false);
  });
  it('openBranches keeps open branches with a name', () => {
    expect(openBranches([{ id: 1, name: 'Quận 1' }, { id: 2, name: 'x', isActive: false }, { id: 3 }])).toEqual([
      { id: 1, name: 'Quận 1' },
      { id: 3, name: '#3' },
    ]);
  });
});

describe('lines', () => {
  it('empty / ok / invalid', () => {
    expect(lineState(undefined, 7)).toBe('empty');
    expect(lineState('  ', 7)).toBe('empty');
    expect(lineState('5', 7)).toBe('ok');
    expect(lineState('7', 7)).toBe('ok');
    expect(lineState('8', 7)).toBe('invalid');
    expect(lineState('0', 7)).toBe('invalid');
    expect(lineState('1.5', 7)).toBe('invalid');
    expect(lineState('-1', 7)).toBe('invalid');
    expect(lineState('2', 0)).toBe('invalid');
  });
  it('buildItems keeps only ok lines; totals "N sản phẩm, M cái" (example 3)', () => {
    const items = buildItems(products, A, { 10: '2', 11: '4' });
    expect(items).toEqual([{ productId: 10, quantity: 2 }, { productId: 11, quantity: 4 }]);
    expect(transferTotals(items)).toEqual({ products: 2, units: 6 });
    expect(buildItems(products, A, { 10: '', 11: '9' })).toEqual([]);
  });
});

describe('canSubmit', () => {
  it('needs two different branches and at least one ok line, none invalid', () => {
    expect(canSubmit(products, A, B, { 10: '5' })).toBe(true);
    expect(canSubmit(products, A, B, {})).toBe(false);
    expect(canSubmit(products, A, B, { 10: '8' })).toBe(false); // example 2
    expect(canSubmit(products, A, B, { 10: '2', 11: '5' })).toBe(false); // example 4: one bad line blocks all
    expect(canSubmit(products, A, A, { 10: '1' })).toBe(false); // example 6
    expect(canSubmit(products, null, B, { 10: '1' })).toBe(false);
    expect(canSubmit(products, A, null, { 10: '1' })).toBe(false);
  });
  it('more than 200 ok lines is off', () => {
    const many = Array.from({ length: MAX_TRANSFER_PRODUCTS + 1 }, (_, i) => toTransferProduct({ id: i + 1, outletStock: [{ stock: 1, renting: 0, outlet: { id: A } }] }));
    const qty = Object.fromEntries(many.map((p) => [p.id, '1']));
    expect(canSubmit(many, A, B, qty)).toBe(false);
  });
});

describe('changing the branches', () => {
  it('new sender: numbers above the new "Chuyển được" are cleared, the rest stays', () => {
    // from A (ao 7, vest 4) to B (ao 2, vest 0)
    expect(clearAboveTransferable(products, B, { 10: '2', 11: '1' })).toEqual({ 10: '2' });
    expect(clearAboveTransferable(products, A, { 10: '5', 11: 'x' })).toEqual({ 10: '5' });
  });
  it('picking the other box branch empties the other box', () => {
    expect(pickBranch('from', B, { fromId: A, toId: B })).toEqual({ fromId: B, toId: null });
    expect(pickBranch('to', A, { fromId: A, toId: null })).toEqual({ fromId: null, toId: A });
    expect(pickBranch('to', B, { fromId: A, toId: null })).toEqual({ fromId: A, toId: B });
  });
  it('initialBranches: the branch the list shows is the sender', () => {
    const b = [{ id: A, name: 'Q1' }, { id: B, name: 'TĐ' }];
    expect(initialBranches(b, B)).toEqual({ fromId: B, toId: null });
    expect(initialBranches(b, undefined)).toEqual({ fromId: null, toId: null });
    expect(initialBranches(b, 99)).toEqual({ fromId: null, toId: null });
  });
});

describe('stock line and "Chuyển hết"', () => {
  it('stockAt: stock and renting at the branch, no row = 0 / 0', () => {
    // ao dai: A stock 10 renting 3 (7 transferable)
    expect(stockAt(products[0], A)).toEqual({ stock: 10, renting: 3 });
    expect(stockAt(products[1], B)).toEqual({ stock: 0, renting: 0 });
    expect(stockAt(products[0], null)).toEqual({ stock: 0, renting: 0 });
  });
  it('fillAllText: everything the branch can send; nothing to send = empty', () => {
    expect(fillAllText(products[0], A)).toBe('7');
    expect(fillAllText(products[1], B)).toBe('');
    expect(fillAllText(products[0], null)).toBe('');
    expect(canSubmit(products, A, B, { 10: fillAllText(products[0], A) })).toBe(true);
  });
});
