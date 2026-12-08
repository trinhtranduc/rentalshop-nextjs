/**
 * #562 shop web Hoá đơn: the lines the slip prints. An item shows its quantity and line total only (#1738), money is
 * VND ("2.600.000đ"), days are Vietnam civil days and times Vietnam time — under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it } from '@jest/globals';

import {
  buildReceipt,
  formatVnd,
  formatVnDateTime,
  formatVnDay,
  resolvePrintNote,
  billReturnBlock,
  type ReceiptItemInput,
  type ReceiptOrderInput,
} from '../apps/client/app/orders/receipt/receipt-model';

// The items of order 694224 with the pricing fields the API sends; the bill reads none of them (#1738)
const rentItems = [
  { quantity: 1, unitPrice: 100000, totalPrice: 2600000, rentalDays: 26, pricingType: 'DAILY', productName: null, product: { name: 'Máy xay' } },
  { quantity: 2, unitPrice: 150000, totalPrice: 300000, rentalDays: 1, pricingType: 'FIXED', productName: 'Áo dài đỏ', notes: 'size M' },
];

// Order 694224 as GET /api/orders/by-number returns it (pickup 17/10, return 11/11 VN days)
const rent: ReceiptOrderInput = {
  orderNumber: '694224',
  orderType: 'RENT',
  createdAt: '2026-10-06T16:02:18.867Z', // 23:02 on 06/10 in Vietnam
  pickupPlanAt: '2026-10-16T17:00:00.000Z',
  returnPlanAt: '2026-11-10T17:00:00.000Z',
  customer: { firstName: 'Agent2', lastName: 'Thử Nghiệm', phone: '0999226856' },
  outlet: { name: 'Rental Shop Demo - Main Branch', printNote: null },
  orderItems: rentItems,
  totalAmount: 2610000,
  discountType: 'percentage',
  discountValue: 10,
  discountAmount: 290000,
  depositAmount: 500000,
  securityDeposit: 2000000,
  collateralType: 'ID_CARD',
  collateralDetails: '0123456789',
  notes: '  Giao trước 9h ',
};

describe('formatVnd', () => {
  it('prints dot thousands and đ', () => {
    expect(formatVnd(2600000)).toBe('2.600.000đ');
    expect(formatVnd(100000)).toBe('100.000đ');
    expect(formatVnd(103)).toBe('103đ');
    expect(formatVnd(0)).toBe('0đ');
    expect(formatVnd(null)).toBe('0đ');
    expect(formatVnd(1234.6)).toBe('1.235đ');
    expect(formatVnd(-50000)).toBe('-50.000đ');
  });
});

describe('Vietnam day and time', () => {
  it('pickup / return are the Vietnam civil day of the stored UTC start', () => {
    expect(formatVnDay('2026-10-16T17:00:00.000Z')).toBe('17/10/2026');
    expect(formatVnDay('2026-11-10T17:00:00.000Z')).toBe('11/11/2026');
  });
  it('created time is Vietnam time, rolling the day over', () => {
    expect(formatVnDateTime('2026-10-06T16:02:18.867Z')).toBe('06/10/2026 23:02');
    expect(formatVnDateTime('2026-10-06T17:30:00.000Z')).toBe('07/10/2026 00:30');
  });
  it('empty or invalid → empty text', () => {
    expect(formatVnDay(null)).toBe('');
    expect(formatVnDateTime('nope')).toBe('');
  });
});

describe('item lines (#1738)', () => {
  // extra fields as the API sends them (pricingType, rentalDays…) are allowed and ignored
  const line = (item: ReceiptItemInput & Record<string, unknown>, orderType = 'RENT') =>
    buildReceipt({ orderType, orderNumber: '1', totalAmount: 0, orderItems: [item] }, {}).items[0];

  it('a daily line: x1 and the whole total, no unit price or days (was "1 × 100.000đ/ngày × 26 ngày = …")', () => {
    expect(line(rentItems[0])).toEqual({ index: 1, name: 'Máy xay', note: '', qty: 'x1', total: '2.600.000đ' });
  });
  it('per rental, per hour and sale lines look the same', () => {
    expect(line({ quantity: 2, unitPrice: 75000, totalPrice: 150000, pricingType: 'FIXED', productName: 'Vương miện' })).toMatchObject({ qty: 'x2', total: '150.000đ' });
    expect(line({ quantity: 1, unitPrice: 20000, totalPrice: 60000, pricingType: 'HOURLY', productName: 'Loa' })).toMatchObject({ qty: 'x1', total: '60.000đ' });
    expect(line({ quantity: 3, unitPrice: 10000, totalPrice: 30000, pricingType: 'DAILY', productName: 'Ly' }, 'SALE')).toMatchObject({ qty: 'x3', total: '30.000đ' });
  });
  it('an old line without a total is quantity × unit price; a missing quantity counts 1', () => {
    expect(line({ quantity: 2, unitPrice: 50000, productName: 'Ghế' })).toMatchObject({ qty: 'x2', total: '100.000đ' });
    expect(line({ unitPrice: 50000, productName: 'Ghế' })).toMatchObject({ qty: 'x1', total: '50.000đ' });
  });
});

describe('buildReceipt', () => {
  const r = buildReceipt(rent, { merchant: { name: 'Shop', phone: '0900000000', address: '1 Lê Lợi' } });

  it('header: outlet name, then merchant phone / address when the outlet has none', () => {
    expect(r.shop).toEqual({ name: 'Rental Shop Demo - Main Branch', phone: '0900000000', address: '1 Lê Lợi' });
    expect(r.orderNumber).toBe('694224');
    expect(r.customer).toEqual({ name: 'Agent2 Thử Nghiệm', phone: '0999226856' });
  });

  it('RENT rows in iOS order: cọc, thế chân, giấy tờ, ngày thuê, ngày trả, ngày tạo', () => {
    expect(r.rows).toEqual([
      { key: 'deposit', value: '500.000đ' },
      { key: 'securityDeposit', value: '2.000.000đ' },
      { key: 'collateral', value: '0123456789', collateralType: 'ID_CARD' },
      { key: 'rentDate', value: '17/10/2026' },
      { key: 'returnDate', value: '11/11/2026' },
      { key: 'createdAt', value: '06/10/2026 23:02' },
    ]);
  });

  it('no deposit → value null ("Không cọc"); the surcharge is in the return block (#1633); "Other" collateral without details hidden', () => {
    const x = buildReceipt({ ...rent, depositAmount: 0, securityDeposit: 0, collateralType: 'Other', collateralDetails: '', damageFee: 70000 }, {});
    expect(x.returnBlock).toEqual({ kind: 'return', rows: [{ key: 'surcharge', value: '70.000đ' }], result: { key: 'collect', value: '70.000đ' } });
    expect(x.rows.map((row) => [row.key, row.value])).toEqual([
      ['deposit', null],
      ['rentDate', '17/10/2026'],
      ['returnDate', '11/11/2026'],
      ['createdAt', '06/10/2026 23:02'],
    ]);
  });

  it('items, order note, totals with a percentage discount', () => {
    expect(r.items).toEqual([
      { index: 1, name: 'Máy xay', note: '', qty: 'x1', total: '2.600.000đ' },
      { index: 2, name: 'Áo dài đỏ', note: 'size M', qty: 'x2', total: '300.000đ' },
    ]);
    expect(r.note).toBe('Giao trước 9h');
    expect(r.subtotal).toBe('2.900.000đ');
    expect(r.discount).toBe('290.000đ');
    expect(r.discountPercent).toBe(10);
    expect(r.total).toBe('2.610.000đ');
    expect(r.loyaltyDiscount).toBeNull();
  });

  it('amount discount has no percent; loyalty discount shown; no items → subtotal = total + discounts (#352)', () => {
    const x = buildReceipt({ ...rent, orderItems: [], discountType: 'amount', discountValue: 50000, discountAmount: 50000, loyaltyDiscount: 10000, totalAmount: 940000 }, {});
    expect(x.discountPercent).toBeNull();
    expect(x.loyaltyDiscount).toBe('10.000đ');
    expect(x.subtotal).toBe('1.000.000đ');
    expect(x.total).toBe('940.000đ');
  });

  it('SALE: only Ngày tạo, no print note, quantity and total on lines', () => {
    const x = buildReceipt({ ...rent, orderType: 'SALE', outlet: { name: 'A', printNote: 'Mang CMND' } }, {});
    expect(x.isRent).toBe(false);
    expect(x.rows).toEqual([{ key: 'createdAt', value: '06/10/2026 23:02' }]);
    expect(x.printNote).toBeNull();
    expect(x.items[0]).toMatchObject({ qty: 'x1', total: '2.600.000đ' });
  });

  it('just-created order: flattened customer, outletName, outlet details loaded by the dialog', () => {
    const created: ReceiptOrderInput = {
      orderNumber: '123456',
      orderType: 'RENT',
      customerName: 'Lan',
      customerPhone: '0911',
      outletName: 'Chi nhánh 1',
      createdAt: '2026-10-06T02:00:00.000Z',
      totalAmount: 0,
    };
    const x = buildReceipt(created, { outlet: { name: 'Chi nhánh 1', printNote: 'Mang CCCD' }, outletDetails: { phone: '028 1234', address: '12 Hai Bà Trưng' } });
    expect(x.shop).toEqual({ name: 'Chi nhánh 1', phone: '028 1234', address: '12 Hai Bà Trưng' });
    expect(x.customer).toEqual({ name: 'Lan', phone: '0911' });
    expect(x.printNote).toBe('Mang CCCD');
    expect(x.rows.map((row) => row.key)).toEqual(['deposit', 'createdAt']);
  });

  it('walk-in customer → empty name', () => {
    expect(buildReceipt({ ...rent, customer: null, customerName: null }, {}).customer.name).toBe('');
  });
});

describe('resolvePrintNote (#347)', () => {
  it('order outlet wins, then the outlet prop; blank → none; SALE → none', () => {
    expect(resolvePrintNote({ orderType: 'RENT', outlet: { printNote: '*** Mang CMND' } }, { printNote: 'other' })).toBe('*** Mang CMND');
    expect(resolvePrintNote({ orderType: 'RENT' }, { printNote: 'Dòng 1\nDòng 2' })).toBe('Dòng 1\nDòng 2');
    expect(resolvePrintNote({ orderType: 'RENT', outlet: { printNote: '   ' } }, null)).toBeNull();
    expect(resolvePrintNote({ orderType: 'SALE', outlet: { printNote: 'x' } })).toBeNull();
  });
});

// #1252 Thu cọc theo giai đoạn on the slip
describe('staged deposit block (#1252)', () => {
  const stage = (over: Record<string, unknown>) => ({ key: 'i1', label: 'Giữ chỗ', percent: 30, amount: 300000, remaining: 0, paidAmount: 0, dueDateKey: '2026-10-28', status: 'UPCOMING', collectedAt: null, ...over });
  const planned: ReceiptOrderInput = {
    ...rent,
    hasDepositPlan: true,
    installments: [
      // collected 17:30 UTC on 25/10 = 00:30 on 26/10 in Vietnam
      stage({ key: 'i1', paidAmount: 300000, status: 'PAID', collectedAt: '2026-10-25T17:30:00.000Z' }),
      stage({ key: 'i2', label: 'Chốt mẫu', percent: 40, amount: 400000, remaining: 400000, status: 'DUE_TODAY', dueDateKey: '2026-10-27' }),
      stage({ key: 'rest', label: 'rest', percent: 30, amount: 300000, remaining: 300000, dueDateKey: '2026-11-01' }),
      stage({ key: 'i9', label: 'Huỷ', status: 'VOID' }),
    ],
    installmentSummary: { collected: 300000, remaining: 700000 },
  };

  it('lists the stages with the Vietnam day, the totals, and drops a void stage', () => {
    const stages = buildReceipt(planned, {}).stages!;
    expect(stages.items.map((s) => [s.number, s.key, s.amount, s.status, s.day, s.paid, s.isRest])).toEqual([
      [1, 'i1', '300.000đ', 'PAID', '26/10', true, false],
      [2, 'i2', '400.000đ', 'DUE_TODAY', '27/10', false, false],
      [3, 'rest', '300.000đ', 'UPCOMING', '01/11', false, true],
    ]);
    expect([stages.collected, stages.remaining]).toEqual(['300.000đ', '700.000đ']);
  });

  it('adds up the totals when the summary is missing', () => {
    const stages = buildReceipt({ ...planned, installmentSummary: null }, {}).stages!;
    expect([stages.collected, stages.remaining]).toEqual(['300.000đ', '700.000đ']);
  });

  it('prints nothing for a one-time deposit, a sale, or an order without stages', () => {
    expect(buildReceipt(rent, {}).stages).toBeNull();
    expect(buildReceipt({ ...planned, hasDepositPlan: false }, {}).stages).toBeNull();
    expect(buildReceipt({ ...planned, installments: [] }, {}).stages).toBeNull();
    expect(buildReceipt({ ...planned, orderType: 'SALE' }, {}).stages).toBeNull();
  });
});

describe('Khi nhận trả / Đã huỷ block (#1633)', () => {
  // cases A–H of .agent/changes/1633-bill-return-fees/spec.md: total 500.000, deposit 200.000 unless said
  const base: ReceiptOrderInput = { orderType: 'RENT', status: 'RETURNED', totalAmount: 500000, depositAmount: 200000 };
  const lines = (o: Partial<ReceiptOrderInput>) => {
    const b = billReturnBlock({ ...base, ...o });
    return b && [b.kind, ...b.rows.map((r) => `${r.key} ${r.value}`), `${b.result.key} ${b.result.value}`];
  };

  it('A: no fee → no block', () => {
    expect(lines({})).toBeNull();
  });
  it('B: fees below the collateral → Trả khách 850.000', () => {
    expect(lines({ securityDeposit: 1000000, lateFee: 100000, damageFee: 50000 })).toEqual([
      'return', 'collateral 1.000.000đ', 'lateFee 100.000đ', 'surcharge 50.000đ', 'giveBack 850.000đ',
    ]);
  });
  it('C: no collateral → Thu thêm 150.000', () => {
    expect(lines({ damageFee: 150000 })).toEqual(['return', 'surcharge 150.000đ', 'collect 150.000đ']);
  });
  it('D: fees above the collateral → Thu thêm 200.000', () => {
    expect(lines({ securityDeposit: 100000, lateFee: 100000, damageFee: 200000 })).toEqual([
      'return', 'collateral 100.000đ', 'lateFee 100.000đ', 'surcharge 200.000đ', 'collect 200.000đ',
    ]);
  });
  it('E: deposit above the rent → Cọc dư 200.000, Trả khách 150.000', () => {
    expect(lines({ totalAmount: 300000, depositAmount: 500000, damageFee: 50000 })).toEqual([
      'return', 'excessDeposit 200.000đ', 'surcharge 50.000đ', 'giveBack 150.000đ',
    ]);
  });
  it('F: fees equal the collateral → Trả khách 0đ', () => {
    expect(lines({ securityDeposit: 300000, damageFee: 300000 })).toEqual(['return', 'collateral 300.000đ', 'surcharge 300.000đ', 'giveBack 0đ']);
  });
  it('G: collateral without a fee → no block', () => {
    expect(lines({ securityDeposit: 1000000 })).toBeNull();
  });
  it('H: cancelled, surcharge kept → Hoàn cho khách = collected − kept (#1491)', () => {
    expect(lines({ status: 'CANCELLED', depositAmount: 300000, cancelKeptAmount: 100000 })).toEqual([
      'cancel', 'kept 100.000đ', 'refund 200.000đ',
    ]);
    const plan = {
      hasDepositPlan: true,
      installments: [{ key: 'i1', label: 'Giữ chỗ', percent: 50, amount: 250000, status: 'PAID' }],
      installmentSummary: { collected: 250000, remaining: 0 },
    } as Partial<ReceiptOrderInput>;
    expect(lines({ status: 'CANCELLED', depositAmount: 0, cancelKeptAmount: 100000, ...plan })).toEqual(['cancel', 'kept 100.000đ', 'refund 150.000đ']);
    expect(lines({ status: 'CANCELLED', depositAmount: 300000, cancelKeptAmount: 0 })).toBeNull();
    expect(lines({ status: 'CANCELLED', damageFee: 50000 })).toBeNull();
  });
  it('a sale never has the block; buildReceipt carries it', () => {
    expect(lines({ orderType: 'SALE', damageFee: 50000 })).toBeNull();
    expect(buildReceipt({ ...rent, securityDeposit: 1000000, lateFee: 100000, damageFee: 50000, status: 'RETURNED' }, {}).returnBlock?.result)
      .toEqual({ key: 'giveBack', value: '850.000đ' });
    expect(buildReceipt(rent, {}).returnBlock).toBeNull();
  });
});
