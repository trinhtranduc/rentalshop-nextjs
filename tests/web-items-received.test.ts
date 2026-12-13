/**
 * #1744 "Nhận đồ, hoàn tiền sau" on the shop web (iOS is the reference): the return dialog's tick, note and second
 * button, the order page of a received rental (no late, "Đã nhận đồ" step, "Hoàn tiền" / "Thu tiền", no Huỷ đơn,
 * "Khi hoàn tiền" / "Khi thu tiền"), Việc cần làm › "Đã nhận đồ · chưa hoàn tiền", the Tất cả đơn chip, and the
 * capability that makes the API split those orders out.
 * Day logic must hold under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it } from '@jest/globals';
import {
  canReceiveLater,
  isItemsReceived,
  notePlaceholderKey,
  opensSettleDialog,
  receivedByLine,
  receivedState,
  receivedStateText,
  returnDialogMode,
  settleCollects,
  settleHref,
  showsNoteRequired,
} from '../apps/client/app/orders/items-received-model';
import {
  STATUS_CHIPS,
  buildNextStep,
  buildOpsRows,
  buildOrderRow,
  buildPaySummary,
  buildProgress,
  buildReceivedRows,
  listStateFilter,
  opsCounts,
  parseStateTag,
  parseStatus,
  showsReceivedTag,
} from '../apps/client/app/orders/orders-model';
import { canCancelOrder, receiveBody, returnSaveBody } from '../apps/client/app/orders/detail/actions-model';
import { buildTodayRows } from '../apps/client/app/dashboard/overview-model';
import { CLIENT_CAPABILITIES, clientCapabilitiesHeader } from '../packages/utils/src/core/client-capabilities';
import { getLocalDateKey } from '../packages/utils/src/core/date';

const TODAY = '2026-12-09';
// An instant at a Vietnam clock time on a Vietnam day
const vn = (key: string, clock = '09:00') => new Date(`${key}T${clock}:00+07:00`).toISOString();

// Out since 01/12, due back 05/12 (4 days late today), items came back 08/12 at 23:30 VN (16:30Z, still 08/12 in VN)
const received = (extra: Record<string, unknown> = {}) => ({
  id: 7,
  orderNumber: '482063',
  orderType: 'RENT',
  status: 'PICKUPED',
  customerName: 'Lan',
  createdAt: vn('2026-11-30'),
  pickupPlanAt: vn('2026-12-01'),
  pickedUpAt: vn('2026-12-01', '10:15'),
  returnPlanAt: vn('2026-12-05'),
  itemsReceivedAt: vn('2026-12-08', '23:30'),
  itemsReceivedByName: 'Lan Anh',
  itemsComplete: true,
  returnNotes: null as string | null,
  totalAmount: 600_000,
  securityDeposit: 500_000,
  ...extra,
});
const stillOut = (extra: Record<string, unknown> = {}) =>
  received({ itemsReceivedAt: null, itemsReceivedByName: null, itemsComplete: null, ...extra });

describe('which order is received (#1744)', () => {
  it('is a PICKUPED order with itemsReceivedAt; an older API (no field) or any other status is not', () => {
    expect(isItemsReceived(received())).toBe(true);
    expect(isItemsReceived(stillOut())).toBe(false);
    expect(isItemsReceived({ status: 'PICKUPED' })).toBe(false);
    expect(isItemsReceived(received({ status: 'RETURNED' }))).toBe(false);
    expect(isItemsReceived(received({ itemsReceivedAt: 'not a date' }))).toBe(false);
    expect(isItemsReceived(null)).toBe(false);
  });
});

describe('return dialog (S10, S11)', () => {
  it('"Nhận đồ, trả sau" works with the tick on, or with the tick off and a note', () => {
    expect(canReceiveLater(true, '')).toBe(true);
    expect(canReceiveLater(false, '')).toBe(false);
    expect(canReceiveLater(false, '   ')).toBe(false);
    expect(canReceiveLater(false, 'Thiếu khăn voan')).toBe(true);
  });

  it('shows the red hint only while the tick is off and the note is empty, and switches the placeholder', () => {
    expect(showsNoteRequired(true, '')).toBe(false);
    expect(showsNoteRequired(false, ' ')).toBe(true);
    expect(showsNoteRequired(false, 'Thiếu khăn')).toBe(false);
    expect(notePlaceholderKey(true)).toBe('received.noteOptional');
    expect(notePlaceholderKey(false)).toBe('received.noteMissing');
  });

  it('offers the tick on a rental still out, the received line once the items are back, nothing otherwise', () => {
    expect(returnDialogMode(stillOut())).toBe('receive');
    expect(returnDialogMode(received())).toBe('settle');
    expect(returnDialogMode(received({ status: 'RESERVED' }))).toBe('none');
    expect(returnDialogMode({ orderType: 'SALE', status: 'PICKUPED' })).toBe('none');
  });

  it('receive body: the tick, the trimmed note, and the surcharge only when it changed (#1494 one Phụ thu)', () => {
    const saved = { lateFee: 0, damageFee: 0 };
    expect(receiveBody(saved, { complete: false, note: ' Thiếu khăn voan ', fees: { lateFee: 0, damageFee: 0 } })).toEqual({
      itemsComplete: false,
      returnNotes: 'Thiếu khăn voan',
    });
    expect(receiveBody(saved, { complete: true, note: '', fees: { lateFee: 0, damageFee: 50_000 } })).toEqual({
      itemsComplete: true,
      returnNotes: '',
      damageFee: 50_000,
      lateFee: 0,
    });
    // saved late 30k + damage 20k = typed 50k: nothing to save about money
    expect(receiveBody({ lateFee: 30_000, damageFee: 20_000 }, { complete: true, note: 'ok', fees: { lateFee: 0, damageFee: 50_000 } })).toEqual({
      itemsComplete: true,
      returnNotes: 'ok',
    });
  });

  it('the usual return saves a new note typed in the dialog with the fees, and nothing when unchanged', () => {
    const saved = { lateFee: 0, damageFee: 0, returnNotes: 'Bẩn vạt váy' };
    expect(returnSaveBody(saved, { lateFee: 0, damageFee: 0 }, 'Bẩn vạt váy')).toBeNull();
    expect(returnSaveBody(saved, { lateFee: 0, damageFee: 0 }, '')).toBeNull();
    expect(returnSaveBody(saved, { lateFee: 0, damageFee: 0 }, null)).toBeNull();
    expect(returnSaveBody(saved, { lateFee: 0, damageFee: 0 }, ' Rách gấu ')).toEqual({ returnNotes: 'Rách gấu' });
    expect(returnSaveBody(saved, { lateFee: 0, damageFee: 40_000 }, null)).toEqual({ damageFee: 40_000, lateFee: 0 });
  });

  it('the received line: who and when on the Vietnam clock, then Đủ đồ / Thiếu đồ · note', () => {
    // 23:30 VN on 08/12 is 16:30Z: still 08/12, whatever the process TZ
    expect(receivedByLine(received(), getLocalDateKey)).toBe('Lan Anh · 23:30 08/12');
    // 07:05 VN on 09/12 is 00:05Z: the VN day, not the UTC one
    expect(receivedByLine(received({ itemsReceivedAt: vn('2026-12-09', '07:05') }), getLocalDateKey)).toBe('Lan Anh · 07:05 09/12');
    expect(receivedByLine(received({ itemsReceivedAt: '2026-12-09T16:59:59.000Z' }), getLocalDateKey)).toBe('Lan Anh · 23:59 09/12');
    expect(receivedByLine(received({ itemsReceivedAt: '2026-12-09T17:00:00.000Z' }), getLocalDateKey)).toBe('Lan Anh · 00:00 10/12');
    expect(receivedByLine(received({ itemsReceivedByName: '  ' }), getLocalDateKey)).toBe('23:30 08/12');
    expect(receivedByLine(stillOut(), getLocalDateKey)).toBeNull();

    const labels = { complete: 'Đủ đồ', missing: 'Thiếu đồ' };
    expect(receivedStateText(receivedState(received()), labels)).toBe('Đủ đồ');
    expect(receivedStateText(receivedState(received({ returnNotes: ' Bẩn vạt váy ' })), labels)).toBe('Đủ đồ · Bẩn vạt váy');
    expect(receivedState(received({ itemsComplete: false, returnNotes: 'Thiếu khăn voan' }))).toEqual({ missing: true, note: 'Thiếu khăn voan' });
    expect(receivedStateText(receivedState(received({ itemsComplete: false, returnNotes: 'Thiếu khăn voan' })), labels)).toBe('Thiếu đồ · Thiếu khăn voan');
    // null (an older row) is not "missing"
    expect(receivedState(received({ itemsComplete: null })).missing).toBe(false);
  });
});

describe('order page of a received rental (S12, S15)', () => {
  it('step 3 is "Đã nhận đồ" with the receive time, done; a rental still out keeps its late planned return', () => {
    const steps = buildProgress(received(), TODAY, getLocalDateKey);
    expect(steps[2]).toEqual({ step: 'RETURN', reached: true, received: true, when: { kind: 'done', key: '2026-12-08', clock: '23:30' } });
    expect(buildProgress(stillOut(), TODAY, getLocalDateKey)[2]).toEqual({
      step: 'RETURN',
      reached: false,
      when: { kind: 'plan', key: '2026-12-05', today: false, late: true },
    });
  });

  it('the next step settles the money ("Hoàn tiền" here) and is never late; a rental still out is 4 days late', () => {
    const next = buildNextStep(received(), TODAY, getLocalDateKey);
    expect(next).toMatchObject({ kind: 'return', lateDays: 0, received: true, refund: 500_000, amount: 0 });
    const out = buildNextStep(stillOut(), TODAY, getLocalDateKey);
    expect(out).toMatchObject({ kind: 'return', lateDays: 4 });
    expect(out && 'received' in out).toBe(false);
  });

  it('the money total reads "Khi hoàn tiền" / "Khi thu tiền" once received, "Khi nhận trả" before', () => {
    expect(buildPaySummary(received()).total).toEqual({ key: 'settleRefund', amount: 500_000 });
    expect(buildPaySummary(stillOut()).total).toEqual({ key: 'returnRefund', amount: 500_000 });
    // a surcharge above the thế chân is collected at settling
    expect(buildPaySummary(received({ damageFee: 700_000 })).total).toEqual({ key: 'settleCollect', amount: 200_000 });
    expect(buildPaySummary(stillOut({ damageFee: 700_000 })).total).toEqual({ key: 'returnCollect', amount: 200_000 });
  });

  it('Huỷ đơn is gone once the items came back (owner, 09/12)', () => {
    expect(canCancelOrder('RENT', 'PICKUPED', true, true)).toBe(false);
    expect(canCancelOrder('RENT', 'PICKUPED', true, false)).toBe(true);
    expect(canCancelOrder('RENT', 'PICKUPED', true)).toBe(true);
    expect(canCancelOrder('RENT', 'RETURNED', true, true)).toBe(true);
  });

  it('Việc cần làm › Hoàn tiền / Thu tiền opens the dialog of a received order only', () => {
    expect(settleHref('482063')).toBe('/orders/482063?act=settle');
    expect(opensSettleDialog('settle', received())).toBe(true);
    expect(opensSettleDialog('settle', stillOut())).toBe(false);
    expect(opensSettleDialog(null, received())).toBe(false);
    expect(opensSettleDialog('settle', null)).toBe(false);
  });
});

describe('list rows: never late (S15)', () => {
  it('a received row shows "Đã nhận đồ <day>" and Đủ đồ / Thiếu đồ, no late note, no late-fee colour', () => {
    const row = buildOrderRow(received({ itemsComplete: false, returnNotes: 'Thiếu khăn voan', amountDue: 80_000 }) as any, TODAY, getLocalDateKey);
    expect(row.schedule).toEqual({ kind: 'received', day: '2026-12-08' });
    expect(row.note).toEqual({ kind: 'received', missing: true, text: 'Thiếu khăn voan' });
    expect(row.pay).toEqual({ kind: 'due', amount: 80_000, urgent: false });

    const refund = buildOrderRow(received({ refundDue: 500_000 }) as any, TODAY, getLocalDateKey);
    expect(refund.note).toEqual({ kind: 'received', missing: false, text: null });
    expect(refund.pay).toEqual({ kind: 'refund', amount: 500_000 });
  });

  it('the same rental still out is late 4 days with the late fee colour', () => {
    const row = buildOrderRow(stillOut({ amountDue: 80_000 }) as any, TODAY, getLocalDateKey);
    expect(row.schedule).toEqual({ kind: 'due', day: '2026-12-05' });
    expect(row.note).toEqual({ kind: 'late', days: 4 });
    expect(row.pay).toEqual({ kind: 'fee', amount: 80_000 });
  });
});

describe('list rows: "Đã nhận đồ" next to Đang thuê (#1776, owner 13/12 B2f)', () => {
  const row = (o: Record<string, unknown>) => buildOrderRow(o as any, TODAY, getLocalDateKey);

  it('shows on a received rental, with all items or with something missing', () => {
    expect(showsReceivedTag(row(received()))).toBe(true);
    expect(showsReceivedTag(row(received({ itemsComplete: false, returnNotes: 'Thiếu khăn voan' })))).toBe(true);
  });

  it('not on a rental still out, a booking, a settled or cancelled rental, a sale, or an older API row', () => {
    expect(showsReceivedTag(row(stillOut()))).toBe(false);
    expect(showsReceivedTag(row(received({ status: 'RESERVED', pickedUpAt: null })))).toBe(false);
    expect(showsReceivedTag(row(received({ status: 'RETURNED', returnedAt: vn('2026-12-09') })))).toBe(false);
    expect(showsReceivedTag(row(received({ status: 'CANCELLED' })))).toBe(false);
    expect(showsReceivedTag(row(received({ orderType: 'SALE', status: 'COMPLETED' })))).toBe(false);
    const { itemsReceivedAt: _gone, ...older } = received();
    expect(showsReceivedTag(row(older))).toBe(false);
  });
});

describe('Việc cần làm › "Đã nhận đồ · chưa hoàn tiền" (S13)', () => {
  const opsRow = (id: number, extra: Record<string, unknown> = {}) => ({
    id,
    orderNumber: `10${id}`,
    customerName: 'Mai',
    customerPhone: null,
    pickupPlanAt: vn('2026-12-01'),
    returnPlanAt: vn('2026-12-05'),
    totalAmount: 300_000,
    depositAmount: 0,
    securityDeposit: 0,
    isReadyToDeliver: true,
    itemCount: 1,
    productNames: 'Áo dài đỏ',
    ...extra,
  });
  const ops = {
    pickupsToday: { count: 1, orders: [opsRow(1, { pickupPlanAt: vn(TODAY) })] },
    returnsToday: { count: 0, orders: [] },
    overdueReturns: { count: 1, orders: [opsRow(2, { lateDays: 4 })] },
    noShows: { count: 0, orders: [] },
    itemsReceived: {
      count: 2,
      orders: [
        opsRow(3, { itemsReceivedAt: vn('2026-12-08', '23:30'), itemsReceivedByName: 'Lan', itemsComplete: true, returnNotes: null }),
        opsRow(4, { itemsReceivedAt: vn('2026-12-09', '08:00'), itemsComplete: false, returnNotes: 'Thiếu khăn voan', amountDue: 50_000 }),
      ],
    },
  };

  it('lists the received rentals apart, oldest receive first, with what came back and never late', () => {
    const rows = buildReceivedRows(ops, TODAY, getLocalDateKey);
    expect(rows.map((r) => [r.id, r.status, r.detail, r.schedule, r.note])).toEqual([
      [3, 'PICKUPED', 'Áo dài đỏ', { kind: 'received', day: '2026-12-08' }, { kind: 'received', missing: false, text: null }],
      [4, 'PICKUPED', 'Áo dài đỏ', { kind: 'received', day: '2026-12-09' }, { kind: 'received', missing: true, text: 'Thiếu khăn voan' }],
    ]);
    expect(rows[1].pay).toEqual({ kind: 'due', amount: 50_000, urgent: false });
  });

  it('the row button is "Thu tiền" while the customer still pays, "Hoàn tiền" when the shop gives back or nothing moves (owner, 09/12)', () => {
    const [nothing, owes] = buildReceivedRows(ops, TODAY, getLocalDateKey);
    const back = buildOrderRow(opsRow(5, { itemsReceivedAt: vn('2026-12-09', '09:00'), refundDue: 200_000 }) as any, TODAY, getLocalDateKey);
    expect(nothing.pay).toBeNull();
    expect(settleCollects(nothing.pay?.kind)).toBe(false);
    expect(settleCollects(owes.pay?.kind)).toBe(true);
    expect(back.pay).toEqual({ kind: 'refund', amount: 200_000 });
    expect(settleCollects(back.pay?.kind)).toBe(false);
  });

  it('the main list and its badge keep only today and late work (iOS badge: late + today)', () => {
    expect(buildOpsRows(ops, 'todo', TODAY, getLocalDateKey).map((r) => r.id)).toEqual([1, 2]);
    expect(opsCounts(ops)).toEqual({ todo: 2, noshow: 0 });
  });

  it('an older API (no itemsReceived list) gives no group', () => {
    expect(buildReceivedRows({ ...ops, itemsReceived: undefined }, TODAY, getLocalDateKey)).toEqual([]);
    expect(buildReceivedRows(null, TODAY, getLocalDateKey)).toEqual([]);
  });

  it('Tổng quan › Đơn cần làm hôm nay keeps them too, as settle rows after the late returns, never late', () => {
    const today = {
      date: TODAY,
      pickupsToday: { count: 0, orders: [] },
      returnsToday: { count: 0, orders: [] },
      overdueReturns: { count: 1, orders: [{ ...opsRow(2), lateDays: 4 }] },
      noShows: { count: 0, orders: [] },
      doneToday: { pickups: 0, returns: 0 },
      itemsReceived: {
        count: 2,
        orders: [
          { ...opsRow(3), lateDays: 0, refundDue: 200_000 },
          { ...opsRow(4), lateDays: 0, amountDue: 50_000 },
        ],
      },
    };
    const rows = buildTodayRows(today, getLocalDateKey);
    expect(rows.map((r) => [r.id, r.kind, r.lateDays, r.money])).toEqual([
      [2, 'return', 4, null],
      [3, 'settle', 0, { kind: 'refund', amount: 200_000 }],
      [4, 'settle', 0, { kind: 'fee', amount: 50_000 }],
    ]);
    // the tag: "Hoàn tiền" for row 3, "Thu tiền" for row 4
    expect(rows.slice(1).map((r) => settleCollects(r.money?.kind))).toEqual([false, true]);
  });
});

describe('Tất cả đơn › "Đã nhận đồ" (S14, moved by #1751 to the tag "Đã nhận đồ, chưa hoàn tiền")', () => {
  it('is no longer a status chip; the tag asks the API for PICKUPED + itemsReceived=true (no filter in the page)', () => {
    expect(STATUS_CHIPS).toEqual(['', 'RESERVED', 'PICKUPED', 'RETURNED', 'COMPLETED', 'CANCELLED']);
    expect(listStateFilter('', 'received')).toEqual({ status: 'PICKUPED', itemsReceived: true });
    expect(listStateFilter('PICKUPED', '')).toEqual({ status: 'PICKUPED' });
    expect(listStateFilter('', '')).toEqual({});
  });

  it('an older link ?status=ITEMS_RECEIVED still opens the received list (chip Tất cả + tag)', () => {
    expect(parseStatus('ITEMS_RECEIVED')).toBe('');
    expect(parseStateTag(null, 'ITEMS_RECEIVED')).toBe('received');
    expect(parseStateTag(null, 'items_received')).toBe('');
    expect(parseStateTag(null, null)).toBe('');
  });
});

describe('capability (S8)', () => {
  it('the web declares items-received, so outlet-operations lists received rentals apart', () => {
    expect(CLIENT_CAPABILITIES).toContain('items-received');
    expect(clientCapabilitiesHeader()['X-Client-Capabilities'].split(',')).toContain('items-received');
  });
});
