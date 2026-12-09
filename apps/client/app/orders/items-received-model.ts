/**
 * #1744 "Nhận đồ, trả sau" on the shop web: a rental whose items came back while the money is settled later. It stays
 * PICKUPED with `itemsReceivedAt` set; settling ("Trả tiền") is the usual return (PICKUPED → RETURNED).
 * Same rules as iOS `ItemsReceivedLogic` / `OrdersHomeLogic.lateDays`. Pure (the caller passes `toDayKey`, getLocalDateKey),
 * so it runs under any process TZ.
 */

type DateLike = string | Date | null | undefined;

const SHOP_TZ = 'Asia/Ho_Chi_Minh';
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: SHOP_TZ, hour: '2-digit', minute: '2-digit', hour12: false });

export interface ItemsReceivedLike {
  status?: string | null;
  itemsReceivedAt?: DateLike;
  itemsReceivedByName?: string | null;
  itemsComplete?: boolean | null;
  returnNotes?: string | null;
}

const instant = (value: DateLike): Date | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Items back, money still to settle: a PICKUPED order with `itemsReceivedAt` (an older API sends none: false). Never late. */
export function isItemsReceived(o: ItemsReceivedLike | null | undefined): boolean {
  return !!o && o.status === 'PICKUPED' && instant(o.itemsReceivedAt) !== null;
}

// ----------------------------------------------------------------------------
// Return dialog
// ----------------------------------------------------------------------------

/** "Nhận đồ, trả sau" works when everything came back, or when the note says what is missing */
export function canReceiveLater(complete: boolean, note: string | null | undefined): boolean {
  return complete || (note ?? '').trim().length > 0;
}

/** The red hint under the note: the tick is off and nothing is written */
export const showsNoteRequired = (complete: boolean, note: string | null | undefined): boolean => !canReceiveLater(complete, note);

/** Placeholder of the note: optional while everything came back, "what is missing" (required) otherwise */
export const notePlaceholderKey = (complete: boolean): 'received.noteOptional' | 'received.noteMissing' =>
  complete ? 'received.noteOptional' : 'received.noteMissing';

/**
 * What the dialog shows: on a rental still out, the tick, the note and "Nhận đồ, trả sau"; on a received one, the green
 * "✓ Đã nhận đồ" line and its primary button settles. Other orders (no return step) get neither.
 */
export type ReturnDialogMode = 'receive' | 'settle' | 'none';

export function returnDialogMode(o: ItemsReceivedLike & { orderType?: string | null }): ReturnDialogMode {
  if (o.orderType === 'SALE' || o.status !== 'PICKUPED') return 'none';
  return isItemsReceived(o) ? 'settle' : 'receive';
}

// ----------------------------------------------------------------------------
// Texts
// ----------------------------------------------------------------------------

export interface ReceivedState {
  /** "Thiếu đồ": the tick was off */
  missing: boolean;
  /** The return note, trimmed; null when there is none */
  note: string | null;
}

export function receivedState(o: Pick<ItemsReceivedLike, 'itemsComplete' | 'returnNotes'>): ReceivedState {
  return { missing: o.itemsComplete === false, note: (o.returnNotes ?? '').trim() || null };
}

/** "Đủ đồ · Bẩn vạt váy" / "Thiếu đồ · Thiếu khăn voan" / "Đủ đồ"; labels come from the language files */
export function receivedStateText(state: ReceivedState, labels: { complete: string; missing: string }): string {
  const label = state.missing ? labels.missing : labels.complete;
  return state.note ? `${label} · ${state.note}` : label;
}

/** What the dialog and the order page show of a received rental */
export interface ReceivedView {
  /** "Lan · 14:32 09/12" */
  by: string | null;
  /** "Thiếu đồ · Thiếu khăn voan" */
  state: string;
  missing: boolean;
}

/** "Lan · 14:32 09/12": who took the items back and when (shop clock, Vietnam day); the time alone without a name; null before */
export function receivedByLine(o: Pick<ItemsReceivedLike, 'itemsReceivedAt' | 'itemsReceivedByName'>, toDayKey: (iso: string) => string): string | null {
  const at = instant(o.itemsReceivedAt);
  if (!at) return null;
  const key = toDayKey(at.toISOString());
  const when = /^\d{4}-\d{2}-\d{2}$/.test(key) ? `${clockFormat.format(at)} ${key.slice(8, 10)}/${key.slice(5, 7)}` : clockFormat.format(at);
  const name = (o.itemsReceivedByName ?? '').trim();
  return name ? `${name} · ${when}` : when;
}

/**
 * The settle button names the money (owner, 09/12): "Thu tiền" while the customer still pays (a row's `due` pay, a Tổng
 * quan row's `fee` / `collect` money), "Hoàn tiền" when the shop gives back or nothing moves.
 */
export const settleCollects = (moneyKind: string | null | undefined): boolean =>
  moneyKind === 'due' || moneyKind === 'fee' || moneyKind === 'collect';

/** Việc cần làm › "Hoàn tiền" / "Thu tiền" opens the order with `?act=settle`: the page opens its return dialog once the order is loaded */
export const SETTLE_ACTION = 'settle';

export const settleHref = (orderNumber: string): string => `/orders/${encodeURIComponent(orderNumber)}?act=${SETTLE_ACTION}`;

export function opensSettleDialog(act: string | null | undefined, o: ItemsReceivedLike | null | undefined): boolean {
  return act === SETTLE_ACTION && isItemsReceived(o);
}
