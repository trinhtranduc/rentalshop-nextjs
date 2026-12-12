/**
 * #1744 "Nhận đồ, trả sau": the items of a rental came back, the money is settled later.
 *
 * `PUT /api/orders/{id}` takes `itemsReceived: true` (with `itemsComplete`, default true, and the usual `returnNotes` /
 * `damageFee`) on a PICKUPED rental. The status stays PICKUPED and `returnedAt` is not written: the settle step
 * (PICKUPED → RETURNED) sets it, so the revenue day stays the day the money is settled.
 * `itemsReceived: false` takes the mark back. A body without the key (every installed app) changes nothing.
 *
 * Pure, so the route test and this file's test agree on one rule.
 */

export interface ItemsReceivedFields {
  itemsReceivedAt: Date | null;
  itemsReceivedByName: string | null;
  itemsComplete: boolean | null;
}

export type ItemsReceivedPlan =
  | { kind: 'none' }
  | { kind: 'error'; code: 'INVALID_ORDER_STATUS' | 'RETURN_NOTE_REQUIRED' }
  | { kind: 'set'; fields: ItemsReceivedFields };

interface ExistingOrder {
  orderType: string;
  status: string;
  returnNotes?: string | null;
  itemsReceivedAt?: Date | string | null;
  itemsReceivedByName?: string | null;
}

/** Keys a client may not write directly: only this rule sets them */
export const ITEMS_RECEIVED_SERVER_KEYS = ['itemsReceivedAt', 'itemsReceivedByName'] as const;

export function planItemsReceived(
  body: Record<string, unknown>,
  existing: ExistingOrder,
  receiverName: string,
  now: Date = new Date()
): ItemsReceivedPlan {
  const flag = body.itemsReceived;
  if (flag !== true && flag !== false) return { kind: 'none' };

  const isOpenRental = existing.orderType === 'RENT' && existing.status === 'PICKUPED';
  // the same call may not move the status (settling is its own step)
  const movesStatus = body.status != null && body.status !== 'PICKUPED';
  if (!isOpenRental || movesStatus) return { kind: 'error', code: 'INVALID_ORDER_STATUS' };

  if (flag === false) {
    return { kind: 'set', fields: { itemsReceivedAt: null, itemsReceivedByName: null, itemsComplete: null } };
  }

  const complete = body.itemsComplete !== false;
  const note = typeof body.returnNotes === 'string' ? body.returnNotes : 'returnNotes' in body ? '' : existing.returnNotes ?? '';
  if (!complete && note.trim().length === 0) return { kind: 'error', code: 'RETURN_NOTE_REQUIRED' };

  // Sent again (a note fixed later): who and when stay the first receive
  const receivedAt = existing.itemsReceivedAt ? new Date(existing.itemsReceivedAt) : now;
  const name = existing.itemsReceivedAt ? existing.itemsReceivedByName ?? null : receiverName.trim() || null;
  return { kind: 'set', fields: { itemsReceivedAt: receivedAt, itemsReceivedByName: name, itemsComplete: complete } };
}

/** The three fields as a client reads them (dates as ISO strings) */
export function itemsReceivedJson(order: {
  itemsReceivedAt?: Date | string | null;
  itemsReceivedByName?: string | null;
  itemsComplete?: boolean | null;
}) {
  const at = order.itemsReceivedAt;
  return {
    itemsReceivedAt: at ? new Date(at).toISOString() : null,
    itemsReceivedByName: order.itemsReceivedByName ?? null,
    itemsComplete: order.itemsComplete ?? null,
  };
}
