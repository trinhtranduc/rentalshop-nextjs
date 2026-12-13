/**
 * #516 shop web Đơn hàng + Chi tiết đơn: pure mapping from the order API rows to what the screens show.
 * Days are Vietnam civil-day keys (`YYYY-MM-DD`); the caller passes `toDayKey` (getLocalDateKey) so
 * this file stays free of app imports and runs under any process TZ.
 */
import { addDays, daysBetween, formatDayLabel, isDayKey } from '../dashboard/overview-model';
import { isItemsReceived, receivedState } from './items-received-model';

export { formatDayLabel, addDays as addDaysKey };

type Num = number | null | undefined;
type DateLike = string | Date | null | undefined;
export type ToDayKey = (iso: string) => string;

const SHOP_TZ = 'Asia/Ho_Chi_Minh';
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: SHOP_TZ, hour: '2-digit', minute: '2-digit', hour12: false });

const iso = (value: DateLike): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/** Vietnam day key of an instant, or null. */
export function dayKeyOf(value: DateLike, toDayKey: ToDayKey): string | null {
  const s = iso(value);
  if (!s) return null;
  const key = toDayKey(s);
  return isDayKey(key) ? key : null;
}

/** Shop clock "HH:mm" of an instant. */
export function clockOf(value: DateLike): string {
  const s = iso(value);
  return s ? clockFormat.format(new Date(s)) : '';
}

const pos = (n: Num) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);

// ----------------------------------------------------------------------------
// List filters
// ----------------------------------------------------------------------------

export const ORDER_STATUSES = ['RESERVED', 'PICKUPED', 'RETURNED', 'COMPLETED', 'CANCELLED'] as const;
export type OrderStatusKey = (typeof ORDER_STATUSES)[number];

export type OrdersTab = 'todo' | 'all' | 'noshow';
export const ORDERS_TABS: OrdersTab[] = ['todo', 'all', 'noshow'];
export function parseTab(raw: string | null | undefined): OrdersTab {
  return raw === 'todo' || raw === 'noshow' ? raw : 'all';
}

export function parseStatus(raw: string | null | undefined): OrderStatusKey | '' {
  return (ORDER_STATUSES as readonly string[]).includes(raw || '') ? (raw as OrderStatusKey) : '';
}

/** Status chips of Tất cả đơn (#1751: the #1744 "Đã nhận đồ" chip left the row; it is the tag `received` now) */
export type StatusChip = OrderStatusKey | '';
export const STATUS_CHIPS: StatusChip[] = ['', 'RESERVED', 'PICKUPED', 'RETURNED', 'COMPLETED', 'CANCELLED'];

/**
 * #1751 "Tình trạng" tags at the end of the filter row (option B): one tap filters, a second tap clears.
 * `ready` = Đã soạn đồ (RESERVED + `isReadyToDeliver`: the flag stays after the hand-over), `received` = Đã nhận đồ,
 * chưa hoàn tiền (#1744: PICKUPED + `itemsReceived`). '' = no tag.
 */
export type OrderStateTag = '' | 'ready' | 'received';
export const STATE_TAGS: Exclude<OrderStateTag, ''>[] = ['ready', 'received'];
/** #1744 chip value of `?status=` in links made before #1751 */
const LEGACY_RECEIVED_STATUS = 'ITEMS_RECEIVED';

/** `?state=` of the list; an older link `?status=ITEMS_RECEIVED` (the #1744 chip) opens the `received` tag */
export function parseStateTag(rawState: string | null | undefined, rawStatus?: string | null): OrderStateTag {
  if (rawState === 'ready' || rawState === 'received') return rawState;
  return rawStatus === LEGACY_RECEIVED_STATUS ? 'received' : '';
}

export type ListStateFilter = { status?: OrderStatusKey; itemsReceived?: boolean; isReadyToDeliver?: boolean };

/**
 * What a status chip and a tag send to GET /api/orders (the API filters, not the page). The tag adds to the chip:
 * chip "Tất cả" or the tag's own status gives the tag's list; any other chip cannot match and gives `null`
 * (0 orders, no request), e.g. "Đang thuê" + "Đã soạn đồ".
 */
export function listStateFilter(chip: StatusChip, state: OrderStateTag): ListStateFilter | null {
  if (!state) return chip ? { status: chip } : {};
  const status: OrderStatusKey = state === 'ready' ? 'RESERVED' : 'PICKUPED';
  if (chip && chip !== status) return null;
  return state === 'ready' ? { status, isReadyToDeliver: true } : { status, itemsReceived: true };
}

export type OrderTypeFilter = '' | 'RENT' | 'SALE';
export function parseType(raw: string | null | undefined): OrderTypeFilter {
  return raw === 'RENT' || raw === 'SALE' ? raw : '';
}

// #1362: rows per page is any whole number 1..3000 (`./page-size`); the old names stay exported
export {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PAGE_SIZE_PRESETS,
  PAGE_SIZE_PRESETS as PAGE_SIZES,
  commitPageSize,
  isPresetPageSize,
  parsePageSize,
} from './page-size';

export function parsePage(raw: string | null | undefined): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export const SORTS = {
  newest: { sortBy: 'createdAt', sortOrder: 'desc' },
  oldest: { sortBy: 'createdAt', sortOrder: 'asc' },
  nearest: { sortBy: 'nearestTask', sortOrder: 'asc' },
  pickup: { sortBy: 'pickupPlanAt', sortOrder: 'asc' },
  total: { sortBy: 'totalAmount', sortOrder: 'desc' },
} as const;
export type SortKey = keyof typeof SORTS;
export const SORT_KEYS = Object.keys(SORTS) as SortKey[];
export function parseSort(raw: string | null | undefined): SortKey {
  return raw && Object.prototype.hasOwnProperty.call(SORTS, raw) ? (raw as SortKey) : 'newest';
}

export type CreatedPreset = 'any' | '7d' | '30d' | 'month' | 'custom';
export const CREATED_PRESETS: CreatedPreset[] = ['any', '7d', '30d', 'month', 'custom'];

/** Created-day range of a preset, as Vietnam day keys; `null` for no limit. A reversed custom range is swapped. */
export function createdRange(
  preset: CreatedPreset,
  todayKey: string,
  custom?: { from?: string | null; to?: string | null },
): { startDate: string; endDate: string } | null {
  switch (preset) {
    case '7d':
      return { startDate: addDays(todayKey, -6), endDate: todayKey };
    case '30d':
      return { startDate: addDays(todayKey, -29), endDate: todayKey };
    case 'month':
      return { startDate: `${todayKey.slice(0, 8)}01`, endDate: todayKey };
    case 'custom': {
      const from = isDayKey(custom?.from) ? custom!.from! : null;
      const to = isDayKey(custom?.to) ? custom!.to! : null;
      if (!from && !to) return null;
      const a = from || to!;
      const b = to || from!;
      return a <= b ? { startDate: a, endDate: b } : { startDate: b, endDate: a };
    }
    default:
      return null;
  }
}

export function parsePreset(raw: string | null | undefined): CreatedPreset {
  return (CREATED_PRESETS as string[]).includes(raw || '') ? (raw as CreatedPreset) : 'any';
}

// #1369: "Ngày giao" = pickup day. #1472: planned OR actual (`dateField=pickupDay`), so an order delivered on another
// day than planned shows under the day it was delivered. The API takes one `dateField` per request,
// so it excludes "Ngày tạo": the URL carries one of `created=` / `pickup=` (custom days share `from` / `to`).
export type PickupPreset = 'any' | 'today' | 'tomorrow' | 'next7d' | '7d' | '30d' | 'month' | 'custom';
export const PICKUP_PRESETS: PickupPreset[] = ['any', 'today', 'tomorrow', 'next7d', '7d', '30d', 'month', 'custom'];

export function parsePickupPreset(raw: string | null | undefined): PickupPreset {
  return (PICKUP_PRESETS as string[]).includes(raw || '') ? (raw as PickupPreset) : 'any';
}

/** Pickup-day range of a preset, as Vietnam day keys; `null` for no limit. Forward presets look ahead from today. */
export function pickupRange(
  preset: PickupPreset,
  todayKey: string,
  custom?: { from?: string | null; to?: string | null },
): { startDate: string; endDate: string } | null {
  switch (preset) {
    case 'today':
      return { startDate: todayKey, endDate: todayKey };
    case 'tomorrow': {
      const day = addDays(todayKey, 1);
      return { startDate: day, endDate: day };
    }
    case 'next7d':
      return { startDate: todayKey, endDate: addDays(todayKey, 6) };
    default:
      return createdRange(preset as CreatedPreset, todayKey, custom);
  }
}

export type DateFilterKind = 'created' | 'pickup';
export type DateRange = { startDate: string; endDate: string };

/** Which date filter the URL asks for. `pickup` wins if both are typed in; a created value that is not a created preset is "any". */
export function parseDateFilter(createdRaw: string | null | undefined, pickupRaw: string | null | undefined): { kind: DateFilterKind; preset: string } {
  const pickup = parsePickupPreset(pickupRaw);
  if (pickup !== 'any') return { kind: 'pickup', preset: pickup };
  return { kind: 'created', preset: parsePreset(createdRaw) };
}

export function dateFilterRange(
  kind: DateFilterKind,
  preset: string,
  todayKey: string,
  custom?: { from?: string | null; to?: string | null },
): DateRange | null {
  return kind === 'pickup' ? pickupRange(parsePickupPreset(preset), todayKey, custom) : createdRange(parsePreset(preset), todayKey, custom);
}

/** Filters sent to GET /api/orders. Pickup adds `dateField=pickupDay`; created keeps the old request. */
export function dateFilterApiParams(
  kind: DateFilterKind,
  range: DateRange | null,
): { dateField?: 'pickupDay'; startDate?: string; endDate?: string } {
  if (!range) return {};
  return kind === 'pickup'
    ? { dateField: 'pickupDay', startDate: range.startDate, endDate: range.endDate }
    : { startDate: range.startDate, endDate: range.endDate };
}

/** URL change for picking `value` in one date filter: the other filter and stale days are cleared. */
export function dateFilterPatch(
  kind: DateFilterKind,
  value: string,
  draft?: { from: string; to: string },
): Record<string, string | null> {
  const own = kind === 'pickup' ? 'pickup' : 'created';
  const other = kind === 'pickup' ? 'created' : 'pickup';
  const custom = value === 'custom';
  return {
    [own]: value === 'any' ? null : value,
    [other]: null,
    from: custom ? draft?.from ?? null : null,
    to: custom ? draft?.to ?? null : null,
  };
}

/** Page numbers to show around the current page; `0` marks a gap. */
export function pageWindow(page: number, totalPages: number): number[] {
  if (totalPages <= 1) return [1];
  const pages = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(0);
    out.push(p);
  });
  return out;
}

/** "a–b" shown in the footer. */
export function rangeOf(page: number, limit: number, total: number): { from: number; to: number } {
  if (total <= 0) return { from: 0, to: 0 };
  const from = Math.min(total, (page - 1) * limit + 1);
  return { from, to: Math.min(total, page * limit) };
}

// ----------------------------------------------------------------------------
// List rows
// ----------------------------------------------------------------------------

export interface OrderRowLike {
  id: number;
  orderNumber: string;
  /** #1491: what the shop kept when it cancelled (a fee inside the deposit); null / 0 = everything went back */
  cancelKeptAmount?: Num;
  orderType?: string | null;
  status?: string | null;
  customerName?: string | null;
  customer?: { firstName?: string | null; lastName?: string | null } | null;
  createdAt?: DateLike;
  updatedAt?: DateLike;
  pickupPlanAt?: DateLike;
  returnPlanAt?: DateLike;
  pickedUpAt?: DateLike;
  returnedAt?: DateLike;
  totalAmount?: Num;
  amountDue?: Num;
  refundDue?: Num;
  isReadyToDeliver?: boolean | null;
  productNames?: string | null;
  /** #852: branch of the order (GET /api/orders rows carry `outlet`, outlet-operations rows `outletId`) */
  outletId?: number | null;
  outlet?: { id?: number | null; name?: string | null } | null;
  /** #1744 "Nhận đồ, trả sau": the items came back (still PICKUPED), money not settled; null / absent otherwise */
  itemsReceivedAt?: DateLike;
  itemsReceivedByName?: string | null;
  itemsComplete?: boolean | null;
  returnNotes?: string | null;
}

export type Schedule =
  | { kind: 'pickupReturn'; pickup: string | null; ret: string | null }
  | { kind: 'return'; day: string }
  | { kind: 'due'; day: string }
  | { kind: 'returned'; day: string }
  /** #1744 the items came back on `day`, money not settled */
  | { kind: 'received'; day: string }
  | { kind: 'sale'; day: string }
  | { kind: 'cancelled'; day: string };

export type RowNote =
  | { kind: 'late'; days: number }
  | { kind: 'overduePickup'; days: number }
  | { kind: 'unprepared' }
  | { kind: 'sale' }
  /** #1744 "Đủ đồ" / "Thiếu đồ · <note>" of a rental whose items came back */
  | { kind: 'received'; missing: boolean; text: string | null };

export type RowPay =
  | { kind: 'due'; amount: number; urgent: boolean }
  | { kind: 'fee'; amount: number }
  | { kind: 'refund'; amount: number }
  | { kind: 'kept'; amount: number }
  | { kind: 'noRevenue' };

export interface OrderRow {
  id: number;
  orderNumber: string;
  status: OrderStatusKey | string;
  isSale: boolean;
  name: string;
  createdKey: string | null;
  /** Shown instead of the created day where there is none (today's work lists) */
  detail: string | null;
  schedule: Schedule | null;
  note: RowNote | null;
  total: number;
  cancelled: boolean;
  pay: RowPay | null;
  /** #852: branch id and the name the row came with */
  outletId: number | null;
  outletName: string | null;
}

/** #1776 "Đã nhận đồ" next to "Đang thuê": a rental whose items came back and whose money is not settled yet (#1744) */
export function showsReceivedTag(row: Pick<OrderRow, 'note'>): boolean {
  return row.note?.kind === 'received';
}

/** #852: the branch name shown on a row: the branch list's name, else the row's own, else none */
export function rowBranchName(row: Pick<OrderRow, 'outletId' | 'outletName'>, options: Array<{ id: number; name: string }>): string | null {
  if (row.outletId == null) return null;
  return options.find((o) => o.id === row.outletId)?.name || row.outletName || null;
}

export function customerNameOf(row: Pick<OrderRowLike, 'customerName' | 'customer'>): string {
  const fromParts = [row.customer?.firstName, row.customer?.lastName].filter(Boolean).join(' ').trim();
  return (row.customerName || '').trim() || fromParts;
}

/** One list row: schedule, note and money, from the API row and today's Vietnam day. */
export function buildOrderRow(o: OrderRowLike, todayKey: string, toDayKey: ToDayKey): OrderRow {
  const key = (v: DateLike) => dayKeyOf(v, toDayKey);
  const status = (o.status || '') as OrderStatusKey;
  const isSale = o.orderType === 'SALE';
  const amountDue = pos(o.amountDue);
  const refundDue = pos(o.refundDue);
  let schedule: Schedule | null = null;
  let note: RowNote | null = null;
  let pay: RowPay | null = null;

  if (status === 'CANCELLED') {
    const day = key(o.updatedAt) || key(o.createdAt);
    schedule = day ? { kind: 'cancelled', day } : null;
    pay = pos(o.cancelKeptAmount) > 0 ? { kind: 'kept', amount: pos(o.cancelKeptAmount) } : { kind: 'noRevenue' };
  } else if (isSale) {
    const day = key(o.createdAt);
    schedule = day ? { kind: 'sale', day } : null;
    note = { kind: 'sale' };
    if (amountDue > 0) pay = { kind: 'due', amount: amountDue, urgent: false };
  } else if (status === 'RESERVED') {
    const pickup = key(o.pickupPlanAt);
    schedule = { kind: 'pickupReturn', pickup, ret: key(o.returnPlanAt) };
    const overdue = pickup ? daysBetween(pickup, todayKey) : 0;
    if (overdue > 0) note = { kind: 'overduePickup', days: overdue };
    else if (o.isReadyToDeliver === false) note = { kind: 'unprepared' };
    if (amountDue > 0) pay = { kind: 'due', amount: amountDue, urgent: overdue > 0 };
  } else if (status === 'PICKUPED' && isItemsReceived(o)) {
    // #1744 items back, money to settle: never late, so no late note and no late-fee colour
    const day = key(o.itemsReceivedAt) || key(o.returnPlanAt);
    if (day) schedule = { kind: 'received', day };
    const state = receivedState(o);
    note = { kind: 'received', missing: state.missing, text: state.note };
    if (refundDue > 0) pay = { kind: 'refund', amount: refundDue };
    else if (amountDue > 0) pay = { kind: 'due', amount: amountDue, urgent: false };
  } else if (status === 'PICKUPED') {
    const ret = key(o.returnPlanAt);
    const late = ret ? daysBetween(ret, todayKey) : 0;
    if (ret) schedule = late > 0 ? { kind: 'due', day: ret } : { kind: 'return', day: ret };
    if (late > 0) note = { kind: 'late', days: late };
    if (refundDue > 0) pay = { kind: 'refund', amount: refundDue };
    else if (amountDue > 0) pay = late > 0 ? { kind: 'fee', amount: amountDue } : { kind: 'due', amount: amountDue, urgent: false };
  } else {
    const day = key(o.returnedAt) || key(o.returnPlanAt);
    schedule = day ? { kind: 'returned', day } : null;
    if (refundDue > 0) pay = { kind: 'refund', amount: refundDue };
    else if (amountDue > 0) pay = { kind: 'due', amount: amountDue, urgent: false };
  }

  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status,
    isSale,
    name: customerNameOf(o),
    createdKey: key(o.createdAt),
    detail: null,
    schedule,
    note,
    total: pos(o.totalAmount),
    cancelled: status === 'CANCELLED',
    pay,
    outletId: typeof o.outletId === 'number' ? o.outletId : typeof o.outlet?.id === 'number' ? o.outlet.id : null,
    outletName: (o.outlet?.name || '').trim() || null,
  };
}

export interface OpsOrderRowLike extends OrderRowLike {
  lateDays?: Num;
  itemCount?: Num;
}

export interface OpsListsLike {
  pickupsToday?: { count: number; orders: OpsOrderRowLike[] } | null;
  returnsToday?: { count: number; orders: OpsOrderRowLike[] } | null;
  overdueReturns?: { count: number; orders: OpsOrderRowLike[] } | null;
  noShows?: { count: number; orders: OpsOrderRowLike[] } | null;
  /** #1744 (capability `items-received`): rentals whose items came back, not in the lists above */
  itemsReceived?: { count: number; orders: OpsOrderRowLike[] } | null;
}

/**
 * Rows of the "Việc cần làm" (hand-overs today, returns today, late returns; each order once) or
 * "Chưa lấy đồ" (no-shows) tab. Every row is a rental; its state follows the list it came from.
 */
export function buildOpsRows(ops: OpsListsLike | null | undefined, tab: 'todo' | 'noshow', todayKey: string, toDayKey: ToDayKey): OrderRow[] {
  if (!ops) return [];
  const lists: Array<[OpsOrderRowLike[] | undefined, OrderStatusKey]> =
    tab === 'noshow'
      ? [[ops.noShows?.orders, 'RESERVED']]
      : [
          [ops.pickupsToday?.orders, 'RESERVED'],
          [ops.returnsToday?.orders, 'PICKUPED'],
          [ops.overdueReturns?.orders, 'PICKUPED'],
        ];
  const seen = new Set<number>();
  const rows: OrderRow[] = [];
  for (const [orders, status] of lists) {
    for (const o of orders || []) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      const row = buildOrderRow({ ...o, orderType: 'RENT', status }, todayKey, toDayKey);
      row.detail = (o.productNames || '').trim() || null;
      rows.push(row);
    }
  }
  return rows;
}

/**
 * #1744 Việc cần làm › "Đã nhận đồ · chờ trả tiền", after the late returns: the rentals whose items came back, oldest
 * receive first (as the API sends them). Never late; not counted in the tab badge (iOS: only late and today).
 */
export function buildReceivedRows(ops: OpsListsLike | null | undefined, todayKey: string, toDayKey: ToDayKey): OrderRow[] {
  return (ops?.itemsReceived?.orders || []).map((o) => {
    const row = buildOrderRow({ ...o, orderType: 'RENT', status: 'PICKUPED' }, todayKey, toDayKey);
    row.detail = (o.productNames || '').trim() || null;
    return row;
  });
}

/** Badge counts of the two work tabs. */
export function opsCounts(ops: OpsListsLike | null | undefined): { todo: number; noshow: number } {
  if (!ops) return { todo: 0, noshow: 0 };
  const ids = new Set<number>();
  [ops.pickupsToday, ops.returnsToday, ops.overdueReturns].forEach((l) => l?.orders.forEach((o) => ids.add(o.id)));
  // Lists are capped at 50, so start from the counts and drop the orders sent in two lists
  const listed = (ops.pickupsToday?.count || 0) + (ops.returnsToday?.count || 0) + (ops.overdueReturns?.count || 0);
  const sent = (ops.pickupsToday?.orders.length || 0) + (ops.returnsToday?.orders.length || 0) + (ops.overdueReturns?.orders.length || 0);
  return { todo: Math.max(ids.size, listed - (sent - ids.size)), noshow: ops.noShows?.count || 0 };
}

// ----------------------------------------------------------------------------
// Order page
// ----------------------------------------------------------------------------

export interface PaymentLike {
  id?: number;
  amount?: Num;
  status?: string | null;
  notes?: string | null;
  method?: string | null;
  createdAt?: DateLike;
}

export interface OrderDetailLike extends OrderRowLike {
  depositAmount?: Num;
  /** #505 the total collected at hand-over; null = not recorded. #1750: `totalAmount − pickupTotalAmount` is settled at return */
  pickupTotalAmount?: Num;
  securityDeposit?: Num;
  lateFee?: Num;
  damageFee?: Num;
  discountAmount?: Num;
  payments?: PaymentLike[] | null;
  orderItems?: Array<{ quantity?: number | null; unitPrice?: Num; totalPrice?: Num }> | null;
  createdBy?: { firstName?: string | null; lastName?: string | null; name?: string | null } | null;
}

// ----------------------------------------------------------------------------
// Money (#560): one model for the Thanh toán card, the next-step button and the Giao đồ / Nhận trả
// dialogs, as iOS `OrderDetailLogic` (HandOverMoney / ReturnMoney / balance) and the API
// (`apps/api/lib/order-balance.ts`). Rows carry no sign: the label says what the amount is.
// ----------------------------------------------------------------------------

const paidOf = (o: OrderDetailLike, purpose: string) =>
  (o.payments || []).filter((p) => p.status === 'COMPLETED' && p.notes === purpose).reduce((s, p) => s + pos(p.amount), 0);

export interface HandOverMoney {
  total: number;
  deposit: number;
  collateral: number;
  paidBefore: number;
  /** Thu khi giao: max(0, total − deposit) + thế chân − completed PICKUP payments, never below 0 (#1490: a deposit above the rent never eats the thế chân) */
  due: number;
}

export function handOverMoney(o: OrderDetailLike): HandOverMoney {
  const total = pos(o.totalAmount);
  const deposit = pos(o.depositAmount);
  const collateral = pos(o.securityDeposit);
  const paidBefore = paidOf(o, 'PICKUP');
  return { total, deposit, collateral, paidBefore, due: Math.max(0, Math.max(0, total - deposit) + collateral - paidBefore) };
}

export interface ReturnMoney {
  lateFee: number;
  damageFee: number;
  collateral: number;
  settledBefore: number;
  /** #1490: the deposit above the rent at hand-over, held since booking and given back at return; 0 for a deposit up to that rent */
  excessDeposit: number;
  /** #1750 `totalAmount − pickupTotalAmount` (#505): a Gia hạn's extra rent (+) or a lowered total (−); 0 when not recorded */
  rentChange: number;
  /** late + damage + rent change − thế chân − completed RETURN_ADJUSTMENT payments − excess deposit; negative = give back */
  net: number;
  collect: number;
  refund: number;
}

/** `fees` are the values typed in the Nhận trả dialog; the saved ones otherwise. */
export function returnMoney(o: OrderDetailLike, fees?: { lateFee?: number; damageFee?: number }): ReturnMoney {
  const lateFee = pos(fees?.lateFee ?? o.lateFee);
  const damageFee = pos(fees?.damageFee ?? o.damageFee);
  const collateral = pos(o.securityDeposit);
  const settledBefore = paidOf(o, 'RETURN_ADJUSTMENT');
  // #1750 (as the API's computeOrderBalance): the rent change since hand-over, and the excess deposit against the rent then
  const handOverTotal = o.pickupTotalAmount == null ? null : pos(o.pickupTotalAmount);
  const rentChange = rentChangeOf(o);
  const excessDeposit = Math.max(0, pos(o.depositAmount) - (handOverTotal ?? pos(o.totalAmount)));
  const net = lateFee + damageFee + rentChange - collateral - settledBefore - excessDeposit;
  return { lateFee, damageFee, collateral, settledBefore, excessDeposit, rentChange, net, collect: Math.max(0, net), refund: Math.max(0, -net) };
}

/** #1750 `totalAmount − pickupTotalAmount`, 0 when no hand-over total was recorded (API `computeOrderBalance`) */
export function rentChangeOf(o: { totalAmount?: Num; pickupTotalAmount?: Num }): number {
  return o.pickupTotalAmount == null ? 0 : pos(o.totalAmount) - pos(o.pickupTotalAmount);
}

/** Same rule as the API (`apps/api/lib/order-balance.ts`), so the page and the list agree. */
export function orderBalance(o: OrderDetailLike): { amountDue: number; refundDue: number } {
  if (o.orderType === 'SALE') return { amountDue: Math.max(0, pos(o.totalAmount) - paidOf(o, 'SALE')), refundDue: 0 };
  if (o.orderType === 'RENT' && o.status === 'RESERVED') return { amountDue: handOverMoney(o).due, refundDue: 0 };
  if (o.orderType === 'RENT' && o.status === 'PICKUPED') {
    const m = returnMoney(o);
    return { amountDue: m.collect, refundDue: m.refund };
  }
  return { amountDue: 0, refundDue: 0 };
}

export type StepWhen =
  | { kind: 'done'; key: string | null; clock: string }
  | { kind: 'plan'; key: string; today: boolean; late: boolean }
  | { kind: 'none' };

export interface ProgressStep {
  step: 'RESERVED' | 'PICKUP' | 'RETURN';
  reached: boolean;
  when: StepWhen;
  /** #1744 the return step of a rental whose items came back: "Đã nhận đồ" with the receive time (money not settled) */
  received?: true;
}

/** Đã đặt → Giao đồ → Trả đồ, for rentals that are not cancelled; empty otherwise. */
export function buildProgress(o: OrderDetailLike, todayKey: string, toDayKey: ToDayKey): ProgressStep[] {
  if (o.orderType !== 'RENT' || o.status === 'CANCELLED') return [];
  const status = o.status || '';
  const pickedUp = status === 'PICKUPED' || status === 'RETURNED' || status === 'COMPLETED';
  const returned = status === 'RETURNED' || status === 'COMPLETED';
  const done = (v: DateLike): StepWhen => ({ kind: 'done', key: dayKeyOf(v, toDayKey), clock: clockOf(v) });
  const plan = (v: DateLike): StepWhen => {
    const key = dayKeyOf(v, toDayKey);
    return key ? { kind: 'plan', key, today: key === todayKey, late: key < todayKey } : { kind: 'none' };
  };
  return [
    { step: 'RESERVED', reached: true, when: done(o.createdAt) },
    { step: 'PICKUP', reached: pickedUp, when: pickedUp ? (o.pickedUpAt ? done(o.pickedUpAt) : { kind: 'none' }) : plan(o.pickupPlanAt) },
    isItemsReceived(o)
      ? { step: 'RETURN', reached: true, when: done(o.itemsReceivedAt), received: true }
      : { step: 'RETURN', reached: returned, when: returned ? (o.returnedAt ? done(o.returnedAt) : { kind: 'none' }) : plan(o.returnPlanAt) },
  ];
}

export type NextStep =
  | { kind: 'pickup'; day: string | null; today: boolean; lateDays: number; amount: number }
  | {
      kind: 'return';
      day: string | null;
      today: boolean;
      lateDays: number;
      amount: number;
      refund: number;
      /** #1744 the items came back: the step is "Trả tiền" (settle), never late */
      received?: true;
    };

/** The one thing to do next on a rental, with the money that changes hands; null when nothing is left. */
export function buildNextStep(o: OrderDetailLike, todayKey: string, toDayKey: ToDayKey): NextStep | null {
  if (o.orderType !== 'RENT') return null;
  const balance = orderBalance(o);
  if (o.status === 'RESERVED') {
    const day = dayKeyOf(o.pickupPlanAt, toDayKey);
    return { kind: 'pickup', day, today: day === todayKey, lateDays: day ? Math.max(0, daysBetween(day, todayKey)) : 0, amount: balance.amountDue };
  }
  if (o.status === 'PICKUPED') {
    const day = dayKeyOf(o.returnPlanAt, toDayKey);
    const received = isItemsReceived(o);
    return {
      kind: 'return',
      day,
      today: day === todayKey,
      lateDays: day && !received ? Math.max(0, daysBetween(day, todayKey)) : 0,
      amount: balance.amountDue,
      refund: balance.refundDue,
      ...(received ? { received: true as const } : {}),
    };
  }
  return null;
}

export type PayRowKey =
  | 'orderTotal'
  | 'orderTotalDiscount'
  | 'goodsTotal'
  | 'discount'
  | 'depositPaid'
  | 'collateralMoney'
  | 'collateralHeld'
  | 'collateral'
  | 'paidBefore'
  | 'settledBefore'
  | 'excessDeposit'
  | 'lateFee'
  | 'damageFee'
  /** #1750 signed: the rent change since hand-over */
  | 'rentChange';

export type PayTotalKey =
  | 'collectAtPickup'
  | 'returnRefund'
  | 'returnCollect'
  /** #1744 the items came back: "Khi trả tiền: …" instead of "Khi nhận trả: …" */
  | 'settleRefund'
  | 'settleCollect'
  | 'saleCollected'
  | 'saleTotal'
  | 'saleDue'
  | 'noRevenue'
  | 'cancelKept';

export interface PayRow {
  key: PayRowKey;
  amount: number;
}

export interface PaySummary {
  rows: PayRow[];
  /** null: iOS shows no total line (handed-back rental, nothing to settle at return) */
  total: { key: PayTotalKey; amount: number | null } | null;
  /** `orderTotalDiscount` label value */
  discount: number;
  /** Amounts struck through: the order is cancelled */
  struck: boolean;
}

/**
 * Thanh toán card, rows and order of the iOS order detail (`OrderDetailViewController.moneyRows`).
 * The thế chân row is named by stage so no sign is needed: thu thêm (before hand-over, inside "Thu khi
 * giao"), đang giữ (out on rent, offsets the fees), tiền thế chân (afterwards).
 */
export function buildPaySummary(o: OrderDetailLike): PaySummary {
  const total = pos(o.totalAmount);
  const discount = pos(o.discountAmount);
  const cancelled = o.status === 'CANCELLED';
  const rows: PayRow[] = [];

  if (o.orderType === 'SALE') {
    const goods = (o.orderItems || []).reduce((s, i) => s + (pos(i.totalPrice) || (i.quantity || 1) * pos(i.unitPrice)), 0) || total + discount;
    rows.push({ key: 'goodsTotal', amount: goods });
    if (discount > 0) rows.push({ key: 'discount', amount: discount });
    if (cancelled) return { rows, total: { key: 'noRevenue', amount: null }, discount, struck: true };
    if (o.status === 'COMPLETED') return { rows, total: { key: 'saleCollected', amount: total }, discount, struck: false };
    return { rows, total: { key: 'saleDue', amount: orderBalance(o).amountDue }, discount, struck: false };
  }

  rows.push({ key: discount > 0 ? 'orderTotalDiscount' : 'orderTotal', amount: total });
  if (pos(o.depositAmount) > 0) rows.push({ key: 'depositPaid', amount: pos(o.depositAmount) });
  const collateral = pos(o.securityDeposit);
  if (collateral > 0) {
    rows.push({ key: o.status === 'RESERVED' ? 'collateralMoney' : o.status === 'PICKUPED' ? 'collateralHeld' : 'collateral', amount: collateral });
  }
  if (o.status === 'RESERVED') {
    const m = handOverMoney(o);
    if (m.paidBefore > 0) rows.push({ key: 'paidBefore', amount: m.paidBefore });
    return { rows, total: { key: 'collectAtPickup', amount: m.due }, discount, struck: false };
  }
  if (pos(o.lateFee) > 0) rows.push({ key: 'lateFee', amount: pos(o.lateFee) });
  if (pos(o.damageFee) > 0) rows.push({ key: 'damageFee', amount: pos(o.damageFee) });
  if (o.status === 'PICKUPED') {
    const m = returnMoney(o);
    if (m.rentChange !== 0) rows.push({ key: 'rentChange', amount: m.rentChange });
    if (m.settledBefore > 0) rows.push({ key: 'settledBefore', amount: m.settledBefore });
    if (m.excessDeposit > 0) rows.push({ key: 'excessDeposit', amount: m.excessDeposit });
    const received = isItemsReceived(o);
    const t =
      m.refund > 0
        ? { key: received ? ('settleRefund' as const) : ('returnRefund' as const), amount: m.refund }
        : m.collect > 0
          ? { key: received ? ('settleCollect' as const) : ('returnCollect' as const), amount: m.collect }
          : null;
    return { rows, total: t, discount, struck: false };
  }
  // #1491: a cancelled order that kept a fee has that fee as revenue
  const keptFee = cancelled ? pos(o.cancelKeptAmount) : 0;
  return { rows, total: cancelled ? (keptFee > 0 ? { key: 'cancelKept', amount: keptFee } : { key: 'noRevenue', amount: null }) : null, discount, struck: cancelled };
}

/** #670: who did a step; `staff` adds "(nhân viên)" */
export type HistoryActor = { name: string; staff: boolean };

export type HistoryEvent = (
  | { kind: 'created'; at: string; by: string }
  | { kind: 'payment'; at: string; amount: number; refund: boolean }
  | { kind: 'pickedUp'; at: string }
  | { kind: 'returned'; at: string }
  | { kind: 'cancelled'; at: string }
) & { actor?: HistoryActor };

/** One row of `GET /api/orders/{id}/history` (only what the card needs) */
export type HistoryEntryLike = {
  kind: string;
  at: string;
  actor?: { name?: string | null; role?: string | null } | null;
  changes?: { field: string; to?: unknown }[];
};

/** What happened to the order, newest first, from its own timestamps and completed payments. */
export function buildHistory(o: OrderDetailLike): HistoryEvent[] {
  const events: HistoryEvent[] = [];
  const created = iso(o.createdAt);
  if (created) {
    const by = (o.createdBy?.name || '').trim() || [o.createdBy?.firstName, o.createdBy?.lastName].filter(Boolean).join(' ').trim();
    events.push({ kind: 'created', at: created, by });
  }
  for (const p of o.payments || []) {
    const at = iso(p.createdAt);
    if (!at || p.status !== 'COMPLETED' || !pos(p.amount)) continue;
    events.push({ kind: 'payment', at, amount: pos(p.amount), refund: /REFUND/i.test(p.notes || '') });
  }
  const picked = iso(o.pickedUpAt);
  if (picked) events.push({ kind: 'pickedUp', at: picked });
  const returned = iso(o.returnedAt);
  if (returned) events.push({ kind: 'returned', at: returned });
  const updated = iso(o.updatedAt);
  if (o.status === 'CANCELLED' && updated) events.push({ kind: 'cancelled', at: updated });
  // Stable: same instant keeps the order above (created before payment)
  return events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.at === b.e.at ? b.i - a.i : a.e.at < b.e.at ? 1 : -1))
    .map(({ e }) => e);
}

const STEP_KIND: Partial<Record<HistoryEvent['kind'], string>> = {
  created: 'ORDER_CREATED',
  pickedUp: 'ORDER_PICKED_UP',
  returned: 'ORDER_RETURNED',
  cancelled: 'ORDER_CANCELLED',
};
const PAYMENT_MATCH_MS = 10 * 60 * 1000;

function actorOf(entry: HistoryEntryLike): HistoryActor | undefined {
  const name = (entry.actor?.name || '').trim();
  if (!name) return undefined;
  const role = String(entry.actor?.role || '').toUpperCase();
  return { name, staff: role === 'OUTLET_STAFF' || role === 'OUTLET_INVENTORY' }; // #677: outlet admins are not "(nhân viên)"; #682 Nhân viên kho is
}

const msOf = (value: string) => {
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : NaN;
};

/**
 * #670 — put "who did it" on each card row from the order's change history (newest first).
 * Steps take the latest entry of their kind; a payment takes the closest unused payment entry with the
 * same amount and direction within 10 minutes. No match leaves the row without a name.
 */
export function attachHistoryActors(events: HistoryEvent[], entries: HistoryEntryLike[]): HistoryEvent[] {
  const used = new Set<number>();
  return events.map((e) => {
    let actor: HistoryActor | undefined;
    if (e.kind === 'payment') {
      const field = e.refund ? 'paymentRefunded' : 'paymentCollected';
      const at = msOf(e.at);
      let best = -1;
      let bestGap = Infinity;
      entries.forEach((entry, i) => {
        if (used.has(i) || String(entry.kind).toUpperCase() !== 'ORDER_PAYMENT') return;
        const change = (entry.changes || []).find((c) => c.field === field);
        if (!change || Number(change.to) !== e.amount) return;
        const gap = Math.abs(msOf(entry.at) - at);
        if (gap <= PAYMENT_MATCH_MS && gap < bestGap) {
          best = i;
          bestGap = gap;
        }
      });
      if (best >= 0) {
        used.add(best);
        actor = actorOf(entries[best]);
      }
    } else {
      const kind = STEP_KIND[e.kind];
      const entry = entries.find((x) => String(x.kind).toUpperCase() === kind);
      if (entry) actor = actorOf(entry);
    }
    if (!actor && e.kind === 'created' && e.by) actor = { name: e.by, staff: false };
    return actor ? { ...e, actor } : e;
  });
}

/** "LA" for "Lan Anh" */
export function actorInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const pick = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]];
  return pick.map((w) => w.charAt(0).toUpperCase()).join('');
}

/** "14:32 05/10" in shop time. */
export function clockDay(value: DateLike, toDayKey: ToDayKey): string {
  const key = dayKeyOf(value, toDayKey);
  return key ? `${clockOf(value)} ${key.slice(8, 10)}/${key.slice(5, 7)}` : '';
}
