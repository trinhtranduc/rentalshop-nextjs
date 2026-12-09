import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withPermissions, hasPermission } from '@rentalshop/auth/server';
import { db } from '@rentalshop/database';
import { USER_ROLE } from '@rentalshop/constants';
import { handleApiError, ResponseBuilder, getCalendarDayRangeInTimeZone, formatDateKeyInTimeZone } from '@rentalshop/utils';
import { daysBetweenDateKeys, getOperationsDay, getOperationsWeek, toOperationsDateKey } from '../../../../lib/outlet-operations-day';
import { computeOrderBalance } from '../../../../lib/order-balance';
import { hasCapability } from '../../../../lib/client-capabilities';
import { loadInstallmentReminders } from '../../../../lib/installment-reminders';

const querySchema = z.object({
  outletIds: z.string().regex(/^\d+(,\d+)*$/).optional(),
  merchantId: z.coerce.number().int().positive().optional(),
  /** IANA zone of the device (#362); the Vietnam day when missing */
  timeZone: z.string().min(1).max(64).optional(),
  /** #938: `1` adds `collateralHeld` (rentals out with collateral) for callers who see money */
  collateralHeld: z.enum(['0', '1', 'false', 'true']).optional(),
});

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

type DayWindow = { dateKey: string; start: Date; end: Date };

/** Today, tomorrow, the 3-day look-ahead, the 7-day trend and the day key of an instant, in one zone */
function resolveDays(timeZone: string | undefined, now = new Date()) {
  if (!timeZone) {
    const day = getOperationsDay(now);
    return {
      day,
      // Vietnam has no DST: civil days are 24h
      soonEnd: new Date(day.end.getTime() + 3 * 24 * 60 * 60 * 1000),
      tomorrowStart: new Date(day.end.getTime() + 1),
      tomorrowEnd: new Date(day.end.getTime() + 24 * 60 * 60 * 1000),
      trendDays: getOperationsWeek(now) as DayWindow[],
      keyOf: (instant: Date) => toOperationsDateKey(instant),
    };
  }
  const dayAt = (offset: number): DayWindow => getCalendarDayRangeInTimeZone(now, timeZone, offset);
  const day = dayAt(0);
  const tomorrow = dayAt(1);
  return {
    day,
    soonEnd: dayAt(3).end,
    tomorrowStart: tomorrow.start,
    tomorrowEnd: tomorrow.end,
    trendDays: [-6, -5, -4, -3, -2, -1, 0].map(dayAt),
    keyOf: (instant: Date) => formatDateKeyInTimeZone(instant, timeZone),
  };
}

type OperationsRow = {
  id: number;
  orderNumber: string;
  outletId?: number | null;
  pickupPlanAt: Date | null;
  returnPlanAt: Date | null;
  totalAmount: number;
  depositAmount: number;
  securityDeposit: number;
  isReadyToDeliver: boolean;
  itemsReceivedAt?: Date | null;
  itemsReceivedByName?: string | null;
  itemsComplete?: boolean | null;
  returnNotes?: string | null;
  orderType?: string | null;
  status?: string | null;
  lateFee?: number | null;
  damageFee?: number | null;
  payments?: { amount: number | null; status: string | null; notes: string | null }[];
  customer: { firstName: string | null; lastName: string | null; phone: string | null } | null;
  notes?: string | null;
  orderItems: { quantity: number; productName?: string | null; notes?: string | null; product: { name: string } | null }[];
};

/** #1527: a note as the shop web shows it; empty or blank is no note */
function noteOf(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function toRow(order: OperationsRow, todayKey: string, keyOf: (instant: Date) => string, withOverdue = false, withReceived = false) {
  // Days past the planned hand-over (still RESERVED) or return (still PICKUPED); a note, not a status.
  // #1744: once the items came back (capable client) the rental is not late any more
  const received = withReceived && order.itemsReceivedAt != null;
  const lateFrom =
    order.status === 'RESERVED' ? order.pickupPlanAt : order.status === 'PICKUPED' && !received ? order.returnPlanAt : null;
  const lateDays = lateFrom ? Math.max(0, daysBetweenDateKeys(keyOf(lateFrom), todayKey)) : 0;
  const customerName = [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(' ').trim();
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    // #852: additive, the shop web labels each row with its branch
    outletId: order.outletId ?? null,
    customerName: customerName || null,
    customerPhone: order.customer?.phone || null,
    pickupPlanAt: order.pickupPlanAt,
    returnPlanAt: order.returnPlanAt,
    totalAmount: order.totalAmount,
    depositAmount: order.depositAmount,
    securityDeposit: order.securityDeposit,
    isReadyToDeliver: order.isReadyToDeliver,
    // #1744 (additive, capable client only): items received, money not settled
    ...(withReceived
      ? {
          itemsReceivedAt: order.itemsReceivedAt ?? null,
          itemsReceivedByName: order.itemsReceivedByName ?? null,
          itemsComplete: order.itemsComplete ?? null,
          returnNotes: noteOf(order.returnNotes),
        }
      : {}),
    itemCount: order.orderItems.reduce((sum, item) => sum + (item.quantity || 0), 0),
    productNames: order.orderItems.map((item) => item.product?.name).filter(Boolean).join(', '),
    ...(withOverdue && order.returnPlanAt
      ? { daysOverdue: Math.max(1, daysBetweenDateKeys(keyOf(order.returnPlanAt), todayKey)) }
      : {}),
    // Mobile "Việc cần làm" (#362)
    ...computeOrderBalance(order),
    lateDays,
    // #1527 (additive): the order note and each item's note, for "Đơn cần làm hôm nay" on the shop web
    notes: noteOf(order.notes),
    items: order.orderItems.map((item) => ({
      name: item.productName || item.product?.name || null,
      quantity: item.quantity || 0,
      notes: noteOf(item.notes),
    })),
  };
}

/**
 * GET /api/analytics/outlet-operations
 *
 * Today's work for an outlet team, for the current Vietnam civil day (#350):
 * RENT orders to hand over, to take back, overdue, no-shows, and due back in the next 3 days
 * (each: count + up to 50 rows), handovers/returns already done today (`doneToday`), and new orders
 * per day for the last 7 days (`newOrdersByDay`, oldest first, counts only).
 * `cash` (deposits held, deposits due back today, fees on returns today, collateral to collect and to return) only with analytics.view.revenue.
 * #938 `collateralHeld=1`: adds `collateralHeld` { count, orders (≤ 500) }: the rentals out with collateral, the orders
 * behind `cash.collateralToReturn` (null without analytics.view.revenue; absent without the flag).
 *
 * #1744 (only with `X-Client-Capabilities: items-received`): rentals whose items came back leave returnsToday / overdueReturns /
 * returnsSoon / tomorrowReturns and are listed in `itemsReceived` { count, orders } (oldest receive first); rows carry
 * itemsReceivedAt, itemsReceivedByName, itemsComplete, returnNotes.
 *
 * #1199 (only with `X-Client-Capabilities: installments`): adds `installmentsDue`, `installmentsDueTomorrow`, `installmentsOverdue`
 * { count, orders (≤ 50) } of deposit stages (rows: orderId, orderNumber, customerName, key, label, amount, remaining, dueDateKey, lateDays).
 *
 * Access: analytics.view.dashboard.
 * - OUTLET_ADMIN / OUTLET_STAFF: own outlet only (outletIds is ignored).
 * - MERCHANT: its outlets, optionally narrowed with `outletIds=1,3`; foreign outlets → 403. The branch on the
 *   owner's account (every owner who signed up has one) is not a limit (#1614).
 * - ADMIN: `merchantId` required (optionally narrowed with `outletIds`).
 * Indexed: Order(outletId, status, pickupPlanAt / returnPlanAt).
 */
export const GET = withPermissions(['analytics.view.dashboard'])(async (request, { user, userScope }) => {
  try {
    const { searchParams } = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(searchParams.entries()));
    if (!parsed.success || (parsed.data.timeZone && !isValidTimeZone(parsed.data.timeZone))) {
      return NextResponse.json(ResponseBuilder.error('INVALID_QUERY'), { status: 400 });
    }
    const requestedOutletIds = parsed.data.outletIds?.split(',').map(Number);

    let outletIds: number[];
    // #1614: an owner's account keeps the first branch it signed up with; only a branch role is held to its branch
    if (user.role !== USER_ROLE.MERCHANT && userScope.outletId) {
      outletIds = [userScope.outletId];
    } else {
      const merchantId = userScope.merchantId ?? parsed.data.merchantId;
      if (!merchantId) {
        return NextResponse.json(ResponseBuilder.error('MERCHANT_ID_REQUIRED'), { status: 400 });
      }
      const merchantOutletIds = await db.outletOperations.merchantOutletIds(merchantId);
      if (requestedOutletIds) {
        if (requestedOutletIds.some((id) => !merchantOutletIds.includes(id))) {
          return NextResponse.json(ResponseBuilder.error('CROSS_MERCHANT_ACCESS_DENIED'), { status: 403 });
        }
        outletIds = requestedOutletIds;
      } else {
        outletIds = merchantOutletIds;
      }
    }

    const includeCash = await hasPermission(user, 'analytics.view.revenue');
    const withCollateralHeld = parsed.data.collateralHeld === '1' || parsed.data.collateralHeld === 'true';
    const { day, soonEnd, tomorrowStart, tomorrowEnd, trendDays, keyOf } = resolveDays(parsed.data.timeZone);
    const splitReceived = hasCapability(request, 'items-received');
    const ops = await db.outletOperations.get({
      outletIds,
      start: day.start,
      end: day.end,
      soonEnd,
      includeCash,
      trendDays,
      tomorrowStart,
      tomorrowEnd,
      withCollateralHeld,
      splitReceived,
    });

    const list = (group: { count: number; orders: OperationsRow[] }, withOverdue = false) => ({
      count: group.count,
      orders: group.orders.map((order) => toRow(order, day.dateKey, keyOf, withOverdue, splitReceived)),
    });
    const optionalList = (group: { count: number; orders: OperationsRow[] } | null | undefined) =>
      group ? list(group) : null;
    // #938: only when asked (`withCollateralHeld`); null without the money right
    const collateralHeld = (ops as { collateralHeld?: unknown }).collateralHeld as Parameters<typeof optionalList>[0];

    // #1199 (additive, only for a client that declared `installments`): deposit stages due today / tomorrow / late
    const installmentReminders = hasCapability(request, 'installments')
      ? await loadInstallmentReminders(db.prisma, outletIds, day.dateKey)
      : {};

    return NextResponse.json(
      ResponseBuilder.success('OUTLET_OPERATIONS_SUCCESS', {
        date: day.dateKey,
        outletIds,
        pickupsToday: list(ops.pickupsToday as any),
        returnsToday: list(ops.returnsToday as any),
        overdueReturns: list(ops.overdueReturns as any, true),
        noShows: list(ops.noShows as any),
        returnsSoon: list(ops.returnsSoon as any),
        doneToday: ops.doneToday,
        newOrdersByDay: ops.newOrdersByDay,
        tomorrow: ops.tomorrow,
        tomorrowPickups: optionalList((ops as any).tomorrowPickups),
        tomorrowReturns: optionalList((ops as any).tomorrowReturns),
        ...(withCollateralHeld ? { collateralHeld: optionalList(collateralHeld) } : {}),
        ...(splitReceived ? { itemsReceived: optionalList(ops.itemsReceived) ?? { count: 0, orders: [] } } : {}),
        cash: ops.cash,
        ...installmentReminders,
      })
    );
  } catch (error) {
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});
