/**
 * #1750 Nhận trả and the bills leave out the rent change of a Gia hạn (L1). After "Gia hạn" with "Tiền thuê thêm" the API
 * raises `totalAmount` and keeps the hand-over total in `pickupTotalAmount` (#505); `computeOrderBalance` settles the
 * difference at return and measures the excess deposit against the rent at hand-over. The web order page (Thanh toán card,
 * next step, Nhận trả dialog) and the slip must say the same as the server, with a signed "Tiền thuê thay đổi" row.
 * Cases R1–R6 of .agent/changes/1750-return-rent-change/spec.md (iOS and Android assert the same numbers).
 */
import { describe, expect, it } from '@jest/globals';
import { computeOrderBalance } from '../apps/api/lib/order-balance';
import { buildPaySummary, orderBalance, returnMoney } from '../apps/client/app/orders/orders-model';
import { returnView } from '../apps/client/app/orders/detail/actions-model';
import { billReturnBlock, type ReceiptOrderInput } from '../apps/client/app/orders/receipt/receipt-model';

// T 700.000 after a Gia hạn of +200.000, P 500.000, D 200.000 unless said
const rented = (patch: Record<string, unknown> = {}) =>
  ({
    id: 1750,
    orderNumber: '175001',
    orderType: 'RENT',
    status: 'PICKUPED',
    totalAmount: 700_000,
    pickupTotalAmount: 500_000,
    depositAmount: 200_000,
    securityDeposit: 0,
    lateFee: 0,
    damageFee: 0,
    payments: [],
    ...patch,
  }) as any;

const CASES: Array<[string, Record<string, unknown>, { amountDue: number; refundDue: number }]> = [
  ['R1 extension only: collect the extra rent', {}, { amountDue: 200_000, refundDue: 0 }],
  ['R2 collateral and a surcharge: give back the rest', { securityDeposit: 1_000_000, damageFee: 50_000 }, { amountDue: 0, refundDue: 750_000 }],
  ['R3 total lowered after hand-over: give back the difference', { totalAmount: 400_000 }, { amountDue: 0, refundDue: 100_000 }],
  ['R4 no hand-over total (before #505): as before', { pickupTotalAmount: null, damageFee: 50_000 }, { amountDue: 50_000, refundDue: 0 }],
  ['R5 deposit above the rent at hand-over', { depositAmount: 600_000 }, { amountDue: 100_000, refundDue: 0 }],
  [
    'R6 the extra rent already settled',
    { payments: [{ amount: 200_000, status: 'COMPLETED', notes: 'RETURN_ADJUSTMENT' }] },
    { amountDue: 0, refundDue: 0 },
  ],
];

describe('the web return money is the server balance (#1750)', () => {
  it.each(CASES)('%s', (_name, patch, expected) => {
    const order = rented(patch);
    expect(computeOrderBalance(order)).toEqual(expected); // the rule the lists and the QR already use
    expect(orderBalance(order)).toEqual(expected);
    const m = returnMoney(order);
    expect({ amountDue: m.collect, refundDue: m.refund }).toEqual(expected);
  });

  it('names the rent change and measures the excess deposit against the rent at hand-over', () => {
    expect(returnMoney(rented())).toMatchObject({ rentChange: 200_000 });
    expect(returnMoney(rented({ totalAmount: 400_000 }))).toMatchObject({ rentChange: -100_000 });
    expect(returnMoney(rented({ pickupTotalAmount: null }))).toMatchObject({ rentChange: 0 });
    expect(returnMoney(rented({ pickupTotalAmount: undefined }))).toMatchObject({ rentChange: 0 });
    expect(returnMoney(rented({ depositAmount: 600_000 })).excessDeposit).toBe(100_000);
  });

  it('the #1490 deposit cases stay as they were without a hand-over total', () => {
    const old = (patch: Record<string, unknown>) => rented({ totalAmount: 100_000, depositAmount: 300_000, pickupTotalAmount: null, ...patch });
    for (const patch of [{}, { securityDeposit: 500_000 }, { lateFee: 50_000 }, { lateFee: 250_000 }, { totalAmount: 300_000, depositAmount: 100_000 }]) {
      expect(orderBalance(old(patch))).toEqual(computeOrderBalance(old(patch)));
    }
  });
});

describe('order page: Thanh toán card and next step (#1750)', () => {
  it('shows a signed "Tiền thuê thay đổi" row after the fees and the server total', () => {
    const card = buildPaySummary(rented({ securityDeposit: 1_000_000, damageFee: 50_000 }));
    const keys: string[] = card.rows.map((r) => r.key);
    expect(card.rows).toContainEqual({ key: 'rentChange', amount: 200_000 });
    expect(keys.indexOf('rentChange')).toBe(keys.indexOf('damageFee') + 1);
    expect(card.total).toEqual({ key: 'returnRefund', amount: 750_000 });

    expect(buildPaySummary(rented()).total).toEqual({ key: 'returnCollect', amount: 200_000 });
    expect(buildPaySummary(rented({ totalAmount: 400_000 })).rows).toContainEqual({ key: 'rentChange', amount: -100_000 });
    expect(buildPaySummary(rented({ totalAmount: 400_000 })).total).toEqual({ key: 'returnRefund', amount: 100_000 });
  });

  it('a received order settles the same amount (#1744)', () => {
    const received = rented({ itemsReceivedAt: '2026-12-09T03:00:00.000Z' });
    expect(buildPaySummary(received).total).toEqual({ key: 'settleCollect', amount: 200_000 });
    expect(buildPaySummary({ ...received, securityDeposit: 1_000_000, damageFee: 50_000 }).total).toEqual({ key: 'settleRefund', amount: 750_000 });
  });

  it('no rent change: no row, the card as before', () => {
    const keys = (o: unknown): string[] => buildPaySummary(o as any).rows.map((r) => r.key);
    for (const patch of [{ pickupTotalAmount: null }, { pickupTotalAmount: 700_000 }]) {
      expect(keys(rented(patch))).not.toContain('rentChange');
    }
    // the row is about the return: a returned order's card is unchanged
    expect(keys(rented({ status: 'RETURNED' }))).not.toContain('rentChange');
  });
});

describe('Nhận trả dialog (#1750)', () => {
  it('rows: Phụ thu, then the signed rent change, then what comes off; the result is the server balance with the typed surcharge', () => {
    const v = returnView(rented({ securityDeposit: 1_000_000 }), { lateFee: 0, damageFee: 50_000 });
    expect(v.rows).toEqual([
      { key: 'fees', amount: 50_000 },
      { key: 'rentChange', amount: 200_000 },
      { key: 'collateralHeld', amount: 1_000_000 },
    ]);
    expect(v.result).toEqual({ kind: 'refund', amount: 750_000 });

    expect(returnView(rented(), { lateFee: 0, damageFee: 0 }).result).toEqual({ kind: 'collect', amount: 200_000 });
    expect(returnView(rented({ totalAmount: 400_000 }), { lateFee: 0, damageFee: 0 }).rows).toContainEqual({ key: 'rentChange', amount: -100_000 });
    expect(returnView(rented({ totalAmount: 400_000 }), { lateFee: 0, damageFee: 0 }).result).toEqual({ kind: 'refund', amount: 100_000 });
    expect(returnView(rented({ depositAmount: 600_000 }), { lateFee: 0, damageFee: 0 }).rows).toContainEqual({ key: 'excessDeposit', amount: 100_000 });
    expect(returnView(rented({ depositAmount: 600_000 }), { lateFee: 0, damageFee: 0 }).result).toEqual({ kind: 'collect', amount: 100_000 });
  });

  it('no hand-over total: no rent row, the result as before', () => {
    const v = returnView(rented({ pickupTotalAmount: null }), { lateFee: 0, damageFee: 50_000 });
    expect(v.rows.map((r): string => r.key)).toEqual(['fees']);
    expect(v.result).toEqual({ kind: 'collect', amount: 50_000 });
  });
});

describe('slip "Khi nhận trả" block (#1750, #1633)', () => {
  type Input = ReceiptOrderInput & { pickupTotalAmount?: number | null };
  const base: Input = { orderType: 'RENT', status: 'RETURNED', totalAmount: 700_000, pickupTotalAmount: 500_000, depositAmount: 200_000 };
  const lines = (o: Partial<Input>) => {
    const b = billReturnBlock({ ...base, ...o });
    return b && [b.kind, ...b.rows.map((r) => `${r.key} ${r.value}`), `${b.result.key} ${b.result.value}`];
  };

  it('R1: only the extra rent → the block shows it and collects it', () => {
    expect(lines({})).toEqual(['return', 'rentChange +200.000đ', 'collect 200.000đ']);
    expect(lines({ status: 'PICKUPED' })).toEqual(['return', 'rentChange +200.000đ', 'collect 200.000đ']);
  });
  it('R2: collateral and a surcharge → Trả khách 750.000', () => {
    expect(lines({ securityDeposit: 1_000_000, damageFee: 50_000 })).toEqual([
      'return', 'collateral 1.000.000đ', 'surcharge 50.000đ', 'rentChange +200.000đ', 'giveBack 750.000đ',
    ]);
  });
  it('R3: total lowered after hand-over → −100.000, Trả khách 100.000', () => {
    expect(lines({ totalAmount: 400_000 })).toEqual(['return', 'rentChange −100.000đ', 'giveBack 100.000đ']);
  });
  it('R5: the excess deposit is measured against the rent at hand-over', () => {
    expect(lines({ depositAmount: 600_000 })).toEqual(['return', 'excessDeposit 100.000đ', 'rentChange +200.000đ', 'collect 100.000đ']);
  });
  it('no hand-over total or no change: cases A–H as before', () => {
    expect(lines({ pickupTotalAmount: null })).toBeNull();
    expect(lines({ pickupTotalAmount: 700_000 })).toBeNull();
    expect(lines({ pickupTotalAmount: null, securityDeposit: 1_000_000 })).toBeNull();
    expect(lines({ pickupTotalAmount: null, damageFee: 150_000 })).toEqual(['return', 'surcharge 150.000đ', 'collect 150.000đ']);
    // cancelled and sale orders keep their own rule
    expect(lines({ status: 'CANCELLED', depositAmount: 300_000, cancelKeptAmount: 100_000 })).toEqual(['cancel', 'kept 100.000đ', 'refund 200.000đ']);
    expect(lines({ orderType: 'SALE' })).toBeNull();
  });
});
