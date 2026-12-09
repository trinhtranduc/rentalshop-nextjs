/**
 * #1753 "↗ Giao đồ" / "↩ Nhận trả" on the shop web rows of Việc cần làm and Lịch thuê (web part of #1740; iOS
 * `RowItemsLogic.quickAction` / `CalendarV2Logic.rowState` are the reference): which row gets which button, the link,
 * and which `?act=` opens which dialog on the order page (the page's own next-step rule).
 * Day logic must hold under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it } from '@jest/globals';
import { consumesAct, dayRowAction, rowActionDialog, rowActionHref, todoRowAction } from '../apps/client/app/orders/row-actions-model';
import { buildNextStep, buildOpsRows, buildOrderRow, buildReceivedRows, type OrderDetailLike } from '../apps/client/app/orders/orders-model';
import { opensSettleDialog } from '../apps/client/app/orders/items-received-model';
import { buildDayRow, mergeReturns } from '../apps/client/app/calendar/calendar-model';
import { getLocalDateKey } from '../packages/utils/src/core/date';

const TODAY = '2026-12-09';
// An instant at a Vietnam clock time on a Vietnam day
const vn = (key: string, clock = '09:00') => new Date(`${key}T${clock}:00+07:00`).toISOString();

const order = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  orderNumber: String(480000 + id),
  customerName: 'Lan',
  pickupPlanAt: vn('2026-12-09'),
  returnPlanAt: vn('2026-12-11'),
  totalAmount: 300_000,
  ...extra,
});

describe('Việc cần làm rows (#1753)', () => {
  const ops = {
    pickupsToday: { count: 2, orders: [order(1), order(2, { pickupPlanAt: vn('2026-12-07') })] },
    returnsToday: { count: 1, orders: [order(3, { returnPlanAt: vn('2026-12-09') })] },
    // Due back 05/12: 4 days late; order 3 also sent here once more (each order once)
    overdueReturns: { count: 2, orders: [order(4, { returnPlanAt: vn('2026-12-05') }), order(3, { returnPlanAt: vn('2026-12-09') })] },
    itemsReceived: { count: 1, orders: [order(5, { itemsReceivedAt: vn('2026-12-08', '23:30'), itemsComplete: true })] },
  };

  it('a hand-over row gets Giao đồ; a row due back today or late gets Nhận trả', () => {
    const rows = buildOpsRows(ops, 'todo', TODAY, getLocalDateKey);
    expect(rows.map((r) => [r.orderNumber, todoRowAction(r)])).toEqual([
      ['480001', 'pickup'],
      ['480002', 'pickup'],
      ['480003', 'return'],
      ['480004', 'return'],
    ]);
    // the late one is the late row the button sits on
    expect(rows[3].note).toEqual({ kind: 'late', days: 4 });
  });

  it('the #1744 received group keeps its own button: no Giao đồ / Nhận trả on a received row', () => {
    const [row] = buildReceivedRows(ops, TODAY, getLocalDateKey);
    expect(row.schedule?.kind).toBe('received');
    expect(todoRowAction(row)).toBeNull();
  });

  it('a sale, a cancelled, a returned or a completed order gets no button', () => {
    const rows = [
      buildOrderRow({ ...order(6), orderType: 'SALE', status: 'RESERVED' }, TODAY, getLocalDateKey),
      buildOrderRow({ ...order(7), orderType: 'RENT', status: 'CANCELLED' }, TODAY, getLocalDateKey),
      buildOrderRow({ ...order(8), orderType: 'RENT', status: 'RETURNED' }, TODAY, getLocalDateKey),
      buildOrderRow({ ...order(9), orderType: 'SALE', status: 'COMPLETED' }, TODAY, getLocalDateKey),
    ];
    expect(rows.map(todoRowAction)).toEqual([null, null, null, null]);
  });
});

describe('Lịch thuê day rows (#1753)', () => {
  it('Giao: a RESERVED rental gets Giao đồ; Trả: a PICKUPED rental gets Nhận trả', () => {
    expect(buildDayRow(order(1, { status: 'RESERVED', orderType: 'RENT' }), 'pickup', TODAY, getLocalDateKey).action).toBe('pickup');
    expect(buildDayRow(order(2, { status: 'PICKUPED', orderType: 'RENT' }), 'return', TODAY, getLocalDateKey).action).toBe('return');
  });

  it('a late return of today (outlet-operations, no status) gets Nhận trả and shows as late', () => {
    const late = buildDayRow(order(3, { returnPlanAt: vn('2026-12-05') }), 'return', TODAY, getLocalDateKey);
    expect(late.sub).toEqual({ kind: 'late', day: '2026-12-05', days: 4 });
    expect(late.action).toBe('return');
    const day = buildDayRow(order(4, { status: 'PICKUPED', orderType: 'RENT', returnPlanAt: vn('2026-12-09') }), 'return', TODAY, getLocalDateKey);
    expect(mergeReturns([day], [late]).map((r) => r.action)).toEqual(['return', 'return']);
  });

  it('a hand-over on the VN day boundary (17:00Z) still gets its button under both TZs', () => {
    const row = buildDayRow(order(5, { status: 'RESERVED', orderType: 'RENT', pickupPlanAt: '2026-12-08T17:00:00.000Z', returnPlanAt: '2026-12-09T16:59:59.000Z' }), 'pickup', TODAY, getLocalDateKey);
    expect(row.sub).toEqual({ kind: 'sameDay' });
    expect(row.action).toBe('pickup');
  });

  it('a sale, or a status that says the step is done or cancelled, keeps the row without a button', () => {
    expect(dayRowAction('pickup', { status: 'RESERVED', orderType: 'SALE' })).toBeNull();
    expect(dayRowAction('pickup', { status: 'PICKUPED', orderType: 'RENT' })).toBeNull();
    expect(dayRowAction('pickup', { status: 'CANCELLED', orderType: 'RENT' })).toBeNull();
    expect(dayRowAction('return', { status: 'RETURNED', orderType: 'RENT' })).toBeNull();
    expect(dayRowAction('return', { status: 'RESERVED', orderType: 'RENT' })).toBeNull();
    expect(dayRowAction('return', { status: 'pickuped', orderType: 'rent' })).toBe('return');
  });
});

describe('the button link and the order page (#1753)', () => {
  it('links to the order with ?act=pickup / ?act=return', () => {
    expect(rowActionHref('482063', 'pickup')).toBe('/orders/482063?act=pickup');
    expect(rowActionHref('482063', 'return')).toBe('/orders/482063?act=return');
    expect(rowActionHref('ORD-1-23', 'return')).toBe('/orders/ORD-1-23?act=return');
  });

  it('act=pickup opens the hand-over dialog of a RESERVED rental; act=return the return dialog of a PICKUPED rental', () => {
    expect(rowActionDialog('pickup', { orderType: 'RENT', status: 'RESERVED' })).toBe('handover');
    expect(rowActionDialog('return', { orderType: 'RENT', status: 'PICKUPED' })).toBe('return');
    // a received rental is still PICKUPED: the page's return dialog shows its settle view
    expect(rowActionDialog('return', { orderType: 'RENT', status: 'PICKUPED', itemsReceivedAt: vn('2026-12-08') } as never)).toBe('return');
  });

  it('any other pair opens nothing (the state moved on, a sale, an unknown act, no order yet)', () => {
    expect(rowActionDialog('pickup', { orderType: 'RENT', status: 'PICKUPED' })).toBeNull();
    expect(rowActionDialog('return', { orderType: 'RENT', status: 'RESERVED' })).toBeNull();
    expect(rowActionDialog('return', { orderType: 'RENT', status: 'RETURNED' })).toBeNull();
    expect(rowActionDialog('pickup', { orderType: 'RENT', status: 'CANCELLED' })).toBeNull();
    expect(rowActionDialog('pickup', { orderType: 'SALE', status: 'RESERVED' })).toBeNull();
    expect(rowActionDialog('settle', { orderType: 'RENT', status: 'PICKUPED' })).toBeNull();
    expect(rowActionDialog(null, { orderType: 'RENT', status: 'RESERVED' })).toBeNull();
    expect(rowActionDialog('pickup', null)).toBeNull();
  });

  it('follows the page next-step button (buildNextStep) for every status and type', () => {
    for (const orderType of ['RENT', 'SALE']) {
      for (const status of ['RESERVED', 'PICKUPED', 'RETURNED', 'COMPLETED', 'CANCELLED']) {
        const o = { ...order(1), orderType, status } as OrderDetailLike;
        const next = buildNextStep(o, TODAY, getLocalDateKey)?.kind ?? null;
        expect([rowActionDialog('pickup', o), rowActionDialog('return', o)]).toEqual([
          next === 'pickup' ? 'handover' : null,
          next === 'return' ? 'return' : null,
        ]);
      }
    }
  });

  it('the page reads settle, pickup and return once (and drops them); the settle rule is unchanged', () => {
    expect(['settle', 'pickup', 'return'].map(consumesAct)).toEqual([true, true, true]);
    expect([null, '', 'edit', 'PICKUP'].map(consumesAct)).toEqual([false, false, false, false]);
    expect(opensSettleDialog('pickup', { status: 'PICKUPED', itemsReceivedAt: vn('2026-12-08') })).toBe(false);
  });
});
