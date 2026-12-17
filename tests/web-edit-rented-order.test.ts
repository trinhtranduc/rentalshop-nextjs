/**
 * #1762 web: Sửa đơn of a rented order (RENT, PICKUPED), same behaviour and money numbers as iOS and Android.
 * The money rule `rentedEditMoney` is checked against the API's `computeOrderBalance` for every example M1-M12, X1
 * of `.agent/changes/1762-edit-rented-order/spec.md`; the day rules D1-D9 run under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';

// The @rentalshop/utils barrel pulls in React files; the model only needs the pure pricing modules
jest.mock('@rentalshop/utils', () => ({
  ...(jest.requireActual('../packages/utils/src/core/order-line-pricing') as object),
  ...(jest.requireActual('../packages/utils/src/core/rental-days') as object),
  ...(jest.requireActual('../packages/utils/src/core/block-pricing') as object),
  ...(jest.requireActual('../packages/utils/src/core/block-line-text') as object),
}));
import {
  buildPayload,
  canEditOrder,
  computeTotals,
  draftFromOrder,
  firstMissing,
  lineFromOrderItem,
  rentalDays,
  rentedAvailabilityStart,
  rentedEditLocks,
  rentedEditMoney,
  rentedReturnFloor,
  rentedReturnProblem,
  type OrderLike,
} from '../apps/client/app/orders/create/create-model';
import { returnMoney } from '../apps/client/app/orders/orders-model';
import { dayAllowed, dayMark, pickDay } from '../apps/client/app/components/date-range/range-model';
import { computeOrderBalance } from '../apps/api/lib/order-balance';
import { getLocalDateKey } from '../packages/utils/src/core/date';

const VN_DAY = (instant: string) => getLocalDateKey(new Date(instant));

const item = (productId: number, name: string, unitPrice: number, pricingType: 'DAILY' | 'FIXED', quantity = 1) => ({
  productId,
  productName: name,
  quantity,
  unitPrice,
  deposit: 0,
  pricingType,
});
const VAY_A = item(1, 'Váy A', 100_000, 'DAILY');
const VEST_B = item(2, 'Vest B', 150_000, 'FIXED');

// Base order R: Váy A 100.000/ngày, pickup T5 10/12/2026, return T7 12/12/2026 (3 days), T = P = 300.000, D = 100.000.
// Today T6 11/12/2026.
const TODAY = '2026-12-11';
const order = (extra: Partial<OrderLike> = {}): OrderLike => ({
  id: 9,
  orderNumber: '482913',
  orderType: 'RENT',
  status: 'PICKUPED',
  customerId: 7,
  outletId: 1,
  pickupPlanAt: '2026-12-09T17:00:00.000Z', // 10/12 00:00 VN
  returnPlanAt: '2026-12-11T17:00:00.000Z', // 12/12 00:00 VN
  discountType: 'amount',
  discountValue: 0,
  depositAmount: 100_000,
  securityDeposit: 0,
  totalAmount: 300_000,
  pickupTotalAmount: 300_000,
  lateFee: 0,
  damageFee: 0,
  payments: [],
  notes: '',
  orderItems: [VAY_A],
  ...extra,
});

/** The total the cart shows for the order's own lines over the given days and discount. */
const cartTotal = (lines: ReturnType<typeof lineFromOrderItem>[], pickup: string, ret: string, o: OrderLike, discountValue = 0) =>
  computeTotals({
    lines,
    orderType: 'RENT',
    days: rentalDays(pickup, ret),
    discountType: 'amount',
    discountValue,
    depositAmount: o.depositAmount ?? 0,
    securityDeposit: o.securityDeposit ?? 0,
  }).totalAmount;

/** What the server answers after the save: P as stored (behaviour 23 stores the loaded total when P was null). */
const server = (o: OrderLike, newTotal: number) =>
  computeOrderBalance({
    orderType: 'RENT',
    status: 'PICKUPED',
    totalAmount: newTotal,
    pickupTotalAmount: o.pickupTotalAmount ?? o.totalAmount,
    depositAmount: o.depositAmount,
    securityDeposit: o.securityDeposit,
    lateFee: o.lateFee,
    damageFee: o.damageFee,
    payments: o.payments as { amount?: number; status?: string; notes?: string }[],
  });

/** The save-step row must equal the server's amount after the save (behaviour 16). */
function expectSameAsServer(o: OrderLike, newTotal: number, expected: { kind: 'collect' | 'refund' | 'nothing'; amount: number }) {
  const m = rentedEditMoney(o, newTotal);
  expect({ kind: m.kind, amount: m.amount }).toEqual(expected);
  const s = server(o, newTotal);
  expect(m.collect).toBe(s.amountDue);
  expect(m.refund).toBe(s.refundDue);
  return m;
}

describe('rentedEditMoney: the return row of the save step (M1-M12, X1)', () => {
  const lines = (o: OrderLike) => (o.orderItems || []).map(lineFromOrderItem);

  it('M1 return to T2 14/12 (5 days): Thu thêm khi nhận trả 200.000', () => {
    const o = order();
    expect(cartTotal(lines(o), '2026-12-10', '2026-12-14', o)).toBe(500_000);
    expectSameAsServer(o, 500_000, { kind: 'collect', amount: 200_000 });
  });

  it('M2 M1 with thế chân 1.000.000: Trả khách khi nhận trả 800.000', () => {
    expectSameAsServer(order({ securityDeposit: 1_000_000 }), 500_000, { kind: 'refund', amount: 800_000 });
  });

  it('M3 return today 11/12 (2 days): Trả khách 100.000', () => {
    const o = order();
    expect(cartTotal(lines(o), '2026-12-10', '2026-12-11', o)).toBe(200_000);
    expectSameAsServer(o, 200_000, { kind: 'refund', amount: 100_000 });
  });

  it('M4 add Khăn C 30.000/ngày over 3 days: Thu thêm 90.000', () => {
    const o = order();
    const cart = [...lines(o), lineFromOrderItem(item(3, 'Khăn C', 30_000, 'DAILY'))];
    expect(cartTotal(cart, '2026-12-10', '2026-12-12', o)).toBe(390_000);
    expectSameAsServer(o, 390_000, { kind: 'collect', amount: 90_000 });
  });

  it('M5 Vest B FIXED 150.000 removed (T = P = 450.000): Trả khách 150.000', () => {
    const o = order({ orderItems: [VAY_A, VEST_B], totalAmount: 450_000, pickupTotalAmount: 450_000 });
    const [vay] = lines(o);
    expect(cartTotal([vay], '2026-12-10', '2026-12-12', o)).toBe(300_000);
    expectSameAsServer(o, 300_000, { kind: 'refund', amount: 150_000 });
  });

  it('M6 swap Váy A for Váy D 120.000/ngày: Thu thêm 60.000', () => {
    const o = order();
    expect(cartTotal([lineFromOrderItem(item(4, 'Váy D', 120_000, 'DAILY'))], '2026-12-10', '2026-12-12', o)).toBe(360_000);
    expectSameAsServer(o, 360_000, { kind: 'collect', amount: 60_000 });
  });

  it('M7 line price 100.000 → 80.000/ngày: Trả khách 60.000', () => {
    const o = order();
    expect(cartTotal([lineFromOrderItem({ ...VAY_A, unitPrice: 80_000 })], '2026-12-10', '2026-12-12', o)).toBe(240_000);
    expectSameAsServer(o, 240_000, { kind: 'refund', amount: 60_000 });
  });

  it('M8 after M1 saved, discount 50.000 (Thu thêm 150.000); at Nhận trả the phụ thu 30.000 makes it 180.000', () => {
    const afterM1 = order({ totalAmount: 500_000, pickupTotalAmount: 300_000, returnPlanAt: '2026-12-13T17:00:00.000Z' });
    const lns = (afterM1.orderItems || []).map(lineFromOrderItem);
    expect(cartTotal(lns, '2026-12-10', '2026-12-14', afterM1, 50_000)).toBe(450_000);
    expectSameAsServer(afterM1, 450_000, { kind: 'collect', amount: 150_000 });
    // the Nhận trả dialog (#1750 returnMoney) after the discount was saved, with the typed phụ thu
    const saved = { ...afterM1, totalAmount: 450_000 };
    expect(returnMoney(saved as never, { damageFee: 30_000 }).collect).toBe(180_000);
  });

  it('M9 deposit 500.000 (today it gives back 200.000): M1 shows Không phát sinh', () => {
    const m = expectSameAsServer(order({ depositAmount: 500_000 }), 500_000, { kind: 'nothing', amount: 0 });
    expect(m.excessDeposit).toBe(200_000);
  });

  it('M10 handed over before #505 (P null): M1 uses the loaded total as P, Thu thêm 200.000', () => {
    const o = order({ pickupTotalAmount: null });
    const m = expectSameAsServer(o, 500_000, { kind: 'collect', amount: 200_000 });
    expect(m.rentChange).toBe(200_000);
  });

  it('M11 M10 then a second edit (P stored 300.000) to 4 days: Thu thêm 100.000', () => {
    const afterM10 = order({ totalAmount: 500_000, pickupTotalAmount: 300_000 });
    expectSameAsServer(afterM10, 400_000, { kind: 'collect', amount: 100_000 });
  });

  it('M12 order 482913: 900.000 → 400.000 with 1.000.000 thế chân: Trả khách 1.500.000', () => {
    const o = order({
      orderItems: [item(5, 'Váy cưới', 100_000, 'DAILY'), item(6, 'Vest', 300_000, 'FIXED')],
      pickupPlanAt: '2026-12-09T17:00:00.000Z',
      returnPlanAt: '2026-12-14T17:00:00.000Z', // 15/12
      totalAmount: 900_000,
      pickupTotalAmount: 900_000,
      depositAmount: 300_000,
      securityDeposit: 1_000_000,
    });
    const [dress, vest] = (o.orderItems || []).map(lineFromOrderItem);
    expect(cartTotal([dress, vest], '2026-12-10', '2026-12-15', o)).toBe(900_000);
    expect(cartTotal([dress], '2026-12-10', '2026-12-13', o)).toBe(400_000);
    expectSameAsServer(o, 400_000, { kind: 'refund', amount: 1_500_000 });
  });

  it('X1 Gia hạn of an old app (T 400.000, P 300.000, line still 3 days): the cart takes the order days (Q2), nothing is dropped', () => {
    const o = order({ returnPlanAt: '2026-12-12T17:00:00.000Z', totalAmount: 400_000, pickupTotalAmount: 300_000 }); // return 13/12
    const draft = draftFromOrder(o, getLocalDateKey);
    expect([draft.pickup, draft.ret]).toEqual(['2026-12-10', '2026-12-13']);
    // the line is 100.000/ngày: the 4 days of the order, not the 3 days it was booked with
    const total = cartTotal(draft.lines, draft.pickup, draft.ret, o);
    expect(total).toBe(400_000);
    expectSameAsServer(o, total, { kind: 'collect', amount: 100_000 });
  });

  it('counts the stored fees and the completed RETURN_ADJUSTMENT payments, not the pending ones', () => {
    const o = order({
      lateFee: 20_000,
      damageFee: 10_000,
      payments: [
        { amount: 5_000, status: 'COMPLETED', notes: 'RETURN_ADJUSTMENT' },
        { amount: 99_000, status: 'PENDING', notes: 'RETURN_ADJUSTMENT' },
        { amount: 300_000, status: 'COMPLETED', notes: 'PICKUP' },
      ],
    });
    // net = 20.000 + 10.000 + 200.000 − 5.000
    expectSameAsServer(o, 500_000, { kind: 'collect', amount: 225_000 });
  });
});

describe('Sửa đơn of a rented order: who and what', () => {
  it('opens for a rented order only with orders.manage; booked orders and sales keep today\'s rule', () => {
    expect(canEditOrder({ orderType: 'RENT', status: 'PICKUPED' }, true)).toBe(true);
    expect(canEditOrder({ orderType: 'RENT', status: 'PICKUPED' }, false)).toBe(false);
    expect(canEditOrder({ orderType: 'RENT', status: 'RESERVED' }, false)).toBe(true);
    expect(canEditOrder({ orderType: 'SALE', status: 'COMPLETED' }, false)).toBe(true);
  });

  it('stays closed for returned and cancelled rentals, a cancelled sale and a rented-out sale', () => {
    for (const status of ['RETURNED', 'CANCELLED', 'COMPLETED']) expect(canEditOrder({ orderType: 'RENT', status }, true)).toBe(false);
    expect(canEditOrder({ orderType: 'SALE', status: 'CANCELLED' }, true)).toBe(false);
    expect(canEditOrder({ orderType: 'SALE', status: 'PICKUPED' }, true)).toBe(false);
  });

  it('locks pickup day, deposit and order type; the customer only when loyalty points were used (Q3)', () => {
    expect(rentedEditLocks(order())).toEqual({ pickup: true, deposit: true, orderType: true, customer: false, quickPicks: false });
    expect(rentedEditLocks(order({ loyaltyPointsRedeemed: 0 }))?.customer).toBe(false);
    expect(rentedEditLocks(order({ loyaltyPointsRedeemed: 40 }))?.customer).toBe(true);
  });

  it('has no locks for a booked order or a sale', () => {
    expect(rentedEditLocks(order({ status: 'RESERVED' }))).toBeNull();
    expect(rentedEditLocks(order({ orderType: 'SALE', status: 'COMPLETED' }))).toBeNull();
  });
});

describe('payload of a rented order (behaviour 17)', () => {
  const o = order({ pickupPlanAt: '2026-12-10T01:30:00.000Z' }); // D8: 10/12 08:30 VN
  const draft = draftFromOrder(o, getLocalDateKey);
  const save = (ret: string) =>
    buildPayload({
      mode: 'edit',
      orderType: draft.orderType,
      customerId: 7,
      outletId: 1,
      pickup: draft.pickup,
      ret,
      lines: draft.lines,
      discountType: draft.discountType,
      discountValue: draft.discountValue,
      depositAmount: draft.depositAmount,
      securityDeposit: draft.securityDeposit,
      notes: draft.notes,
      original: { pickupPlanAt: o.pickupPlanAt, returnPlanAt: o.returnPlanAt },
    });

  it('D8: moving the return day sends the loaded pickup instant unchanged, with no status or loyalty', () => {
    const p = save('2026-12-14');
    expect(p.pickupPlanAt).toBe('2026-12-10T01:30:00.000Z');
    expect(p.returnPlanAt).toBe('2026-12-13T17:00:00.000Z'); // 00:00 VN of the new return day
    expect(p.totalAmount).toBe(500_000);
    expect(p.depositAmount).toBe(100_000);
    expect(p.orderItems[0].rentDays).toBe(5);
    expect('status' in p).toBe(false);
    expect('pickedUpAt' in p).toBe(false);
    expect('loyaltyRedeem' in p).toBe(false);
  });

  it('D6: a late order keeps its past return instant when only a price changes', () => {
    const late = order({ returnPlanAt: '2026-12-08T10:00:00.000Z' }); // 08/12 17:00 VN, today 11/12
    const d = draftFromOrder(late, getLocalDateKey);
    expect(d.ret).toBe('2026-12-08');
    const p = buildPayload({
      mode: 'edit',
      orderType: 'RENT',
      customerId: 7,
      outletId: 1,
      pickup: d.pickup,
      ret: d.ret,
      lines: d.lines.map((l) => ({ ...l, unitPrice: 80_000 })),
      discountType: 'amount',
      discountValue: 0,
      depositAmount: d.depositAmount,
      securityDeposit: 0,
      notes: '',
      original: { pickupPlanAt: late.pickupPlanAt, returnPlanAt: late.returnPlanAt },
    });
    expect(p.returnPlanAt).toBe('2026-12-08T10:00:00.000Z');
    expect(p.pickupPlanAt).toBe('2026-12-09T17:00:00.000Z');
  });

  it('a rented order whose pickup day is already past is not "missing days"', () => {
    // the pickup day of a handed-over order is locked: keepDay lets it through the past-pickup rule (#1684)
    const m = firstMissing({ orderType: 'RENT', pickup: '2026-12-10', ret: '2026-12-12', customerId: 7, outletId: 1, lines: draft.lines, minDay: TODAY, keepDay: '2026-12-10' });
    expect(m).toBeNull();
  });
});

describe('return day rules (D1-D9, Vietnam civil days)', () => {
  it('D1 today 11/12, pickup 10/12: 10/12 and before are grey, 11/12 and later can be tapped', () => {
    const floor = rentedReturnFloor(TODAY, '2026-12-10');
    expect(floor).toBe('2026-12-11');
    expect(dayAllowed('2026-12-09', { min: floor })).toBe(false);
    expect(dayAllowed('2026-12-10', { min: floor })).toBe(false);
    expect(dayAllowed('2026-12-11', { min: floor })).toBe(true);
    expect(dayAllowed('2026-12-20', { min: floor })).toBe(true);
  });

  it('D2 23:59:59 Vietnam on 11/12 is still 11/12', () => {
    expect(VN_DAY('2026-12-11T16:59:59.000Z')).toBe('2026-12-11');
    expect(rentedReturnFloor(VN_DAY('2026-12-11T16:59:59.000Z'), '2026-12-10')).toBe('2026-12-11');
    expect(dayAllowed('2026-12-11', { min: rentedReturnFloor(VN_DAY('2026-12-11T16:59:59.000Z'), '2026-12-10') })).toBe(true);
  });

  it('D3 00:00 Vietnam on 12/12: 11/12 is grey, the first allowed day is 12/12', () => {
    const today = VN_DAY('2026-12-11T17:00:00.000Z');
    expect(today).toBe('2026-12-12');
    const floor = rentedReturnFloor(today, '2026-12-10');
    expect(dayAllowed('2026-12-11', { min: floor })).toBe(false);
    expect(dayAllowed('2026-12-12', { min: floor })).toBe(true);
  });

  it('D4 pickup today, return today: 1 day, the line costs one day and the day stays occupied', () => {
    expect(rentedReturnFloor(TODAY, TODAY)).toBe(TODAY);
    expect(rentalDays(TODAY, TODAY)).toBe(1);
    const o = order({ pickupPlanAt: '2026-12-10T17:00:00.000Z' });
    expect(cartTotal((o.orderItems || []).map(lineFromOrderItem), TODAY, TODAY, o)).toBe(100_000);
    expect(rentedAvailabilityStart(TODAY, TODAY)).toBe(TODAY);
  });

  it('D5 30/12/2026 to 01/01/2027 is 3 days; moving the return to 03/01/2027 makes 5', () => {
    expect(rentalDays('2026-12-30', '2027-01-01')).toBe(3);
    expect(rentalDays('2026-12-30', '2027-01-03')).toBe(5);
    expect(rentedReturnProblem('2027-01-03', { pickup: '2026-12-30', todayKey: '2026-12-31', keepRet: '2027-01-01' })).toBeNull();
  });

  it('D6 a late return day stays as it is; a newly picked day must be today or later', () => {
    const args = { pickup: '2026-12-05', todayKey: TODAY, keepRet: '2026-12-09' };
    expect(rentedReturnProblem('2026-12-09', args)).toBeNull();
    expect(rentedReturnProblem('2026-12-10', args)).toBe('past');
    expect(rentedReturnProblem('2026-12-11', args)).toBeNull();
    expect(rentedReturnProblem('2026-12-04', args)).toBe('reversed');
  });

  it('D7 pickup planned 15/12 and handed over early on 12/12: the first allowed return day is 15/12', () => {
    const floor = rentedReturnFloor('2026-12-12', '2026-12-15');
    expect(floor).toBe('2026-12-15');
    expect(dayAllowed('2026-12-14', { min: floor })).toBe(false);
    expect(dayAllowed('2026-12-15', { min: floor })).toBe(true);
  });

  it('D9 the same answers whatever the process time zone (day keys only)', () => {
    expect(rentedReturnFloor(VN_DAY('2026-12-31T16:30:00.000Z'), '2026-12-30')).toBe('2026-12-31');
    expect(rentedReturnFloor(VN_DAY('2026-12-31T17:30:00.000Z'), '2026-12-30')).toBe('2027-01-01');
  });

  it('availability of an added item is checked from the floor (Q4), never from the past pickup', () => {
    expect(rentedAvailabilityStart(TODAY, '2026-12-10')).toBe(TODAY);
    expect(rentedAvailabilityStart(TODAY, '2026-12-15')).toBe('2026-12-15');
  });
});

describe('range calendar with a fixed start (pickup day locked)', () => {
  it('any tap sets only the return day; the pickup day is the start', () => {
    expect(pickDay({ from: '2026-12-10', to: '2026-12-12' }, '2026-12-14', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-14' });
    // shortening, and a tap on the start day itself (same-day rental)
    expect(pickDay({ from: '2026-12-10', to: '2026-12-14' }, '2026-12-11', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-11' });
    expect(pickDay({ from: '2026-12-11', to: '2026-12-14' }, '2026-12-11', '2026-12-11')).toEqual({ from: '2026-12-11', to: '2026-12-11' });
  });

  it('a tap before the start never moves the start', () => {
    expect(pickDay({ from: '2026-12-10', to: '2026-12-12' }, '2026-12-08', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-12' });
  });

  it('without a fixed start the calendar behaves as before', () => {
    expect(pickDay({ from: '2026-12-10', to: '2026-12-12' }, '2026-12-14')).toEqual({ from: '2026-12-14', to: '' });
    expect(dayMark({ from: '2026-12-10', to: '2026-12-12' }, '2026-12-11')).toBe('inside');
  });
});

describe('wiring (source text)', () => {
  const read = (p: string) => readFileSync(join(__dirname, '..', 'apps/client/app', p), 'utf8');

  it('the editor uses the rented-order money row, locks and the fixed-start dialog', () => {
    const editor = read('orders/create/OrderEditor.tsx');
    expect(editor).toContain('rentedEditMoney');
    expect(editor).toContain('rentedEditLocks');
    expect(editor).toContain('rentedAvailabilityStart');
    expect(editor).toContain("'editor.collectAtReturn'");
    expect(editor).toContain("'editor.refundAtReturn'");
    expect(editor).toContain("'editor.atReturnNothing'");
    expect(read('orders/create/parts.tsx')).toContain('lockedStart');
  });

  it('the detail page and the edit page ask canEditOrder with orders.manage, not an inline rule', () => {
    const detail = read('orders/[id]/page.tsx');
    expect(detail).toContain('canEditOrder(');
    expect(detail).not.toContain("const canEdit = (isRent && status === 'RESERVED')");
    const edit = read('orders/[id]/edit/page.tsx');
    expect(edit).toContain('canManageOrders');
    expect(edit).toContain('canEditOrder(order, canManageOrders)');
  });

  it('there is still no Gia hạn on the web', () => {
    const detail = read('orders/[id]/page.tsx');
    expect(detail).not.toMatch(/extend/i);
  });
});
