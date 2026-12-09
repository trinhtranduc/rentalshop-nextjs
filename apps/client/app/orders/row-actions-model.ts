/**
 * #1753 "↗ Giao đồ" / "↩ Nhận trả" on the web rows of Việc cần làm and Lịch thuê (the web part of #1740; iOS
 * `RowItemsLogic.quickAction` / `CalendarV2Logic.rowState`). The button opens the order with `?act=pickup|return` and the
 * order page opens its own Giao đồ / Nhận trả dialog once, like `?act=settle` (#1744). Pure, no day logic.
 */
import type { OrderRow } from './orders-model';
import { SETTLE_ACTION } from './items-received-model';

export type RowAction = 'pickup' | 'return';

const upper = (v: string | null | undefined): string => String(v || '').toUpperCase();

/**
 * A Việc cần làm row: a hand-over (RESERVED rental) → Giao đồ; a return due today or late (PICKUPED rental) → Nhận trả.
 * A row whose items already came back (#1744) keeps its own "Hoàn tiền" / "Thu tiền" group; sales and cancelled rows get none.
 */
export function todoRowAction(row: Pick<OrderRow, 'status' | 'isSale' | 'cancelled' | 'schedule'>): RowAction | null {
  if (row.isSale || row.cancelled) return null;
  const status = upper(row.status);
  if (status === 'RESERVED') return 'pickup';
  if (status === 'PICKUPED' && row.schedule?.kind !== 'received') return 'return';
  return null;
}

/**
 * A Lịch thuê day row: a Giao row of a RESERVED rental → Giao đồ; a Trả row of a PICKUPED rental → Nhận trả. A sale, or a
 * `status` that says the step is done or cancelled, gets none. A row without `status` (late returns read from
 * outlet-operations) follows its section: the day lists only ask for RESERVED hand-overs and PICKUPED returns.
 */
export function dayRowAction(kind: 'pickup' | 'return', o: { status?: string | null; orderType?: string | null }): RowAction | null {
  if (upper(o.orderType) === 'SALE') return null;
  const status = upper(o.status);
  if (kind === 'pickup') return !status || status === 'RESERVED' ? 'pickup' : null;
  return !status || status === 'PICKUPED' ? 'return' : null;
}

export const rowActionHref = (orderNumber: string, action: RowAction): string =>
  `/orders/${encodeURIComponent(orderNumber)}?act=${action}`;

/**
 * What `?act=pickup|return` opens on the order page: the hand-over dialog on a RESERVED rental, the return dialog on a
 * PICKUPED rental (its #1744 settle view when the items came back). The same rule as the page's own next-step button
 * (`buildNextStep`), which every role sees. Anything else opens nothing.
 */
export function rowActionDialog(
  act: string | null | undefined,
  o: { orderType?: string | null; status?: string | null } | null | undefined,
): 'handover' | 'return' | null {
  if (!o || upper(o.orderType) !== 'RENT') return null;
  const status = upper(o.status);
  if (act === 'pickup' && status === 'RESERVED') return 'handover';
  if (act === 'return' && status === 'PICKUPED') return 'return';
  return null;
}

/** `act` values the order page reads once and then drops from the URL (#1744 settle, #1753 pickup / return) */
export const consumesAct = (act: string | null | undefined): boolean => act === SETTLE_ACTION || act === 'pickup' || act === 'return';
