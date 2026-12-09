/**
 * Yes/no filters of GET /api/orders, from the validated query strings to the database filters (pure, tested in
 * tests/api/orders-list-ready-to-deliver.test.ts). Each one is optional and additive: a param that is not sent adds
 * no key, so the list is exactly as before for installed apps.
 *
 * - `itemsReceived` (#1744): items back, money still open (`itemsReceivedAt` set). Clients add `status=PICKUPED`.
 * - `isReadyToDeliver` (#1751): orders marked prepared ("Đã soạn đồ"). The flag is not cleared on the hand-over, so the
 *   "Đã soạn đồ" tag sends `status=RESERVED` with it.
 */
export interface OrderListFlagQuery {
  itemsReceived?: 'true' | 'false';
  isReadyToDeliver?: 'true' | 'false';
}

export interface OrderListFlagFilters {
  itemsReceived?: boolean;
  isReadyToDeliver?: boolean;
}

export function orderListFlagFilters(query: OrderListFlagQuery): OrderListFlagFilters {
  return {
    ...(query.itemsReceived ? { itemsReceived: query.itemsReceived === 'true' } : {}),
    ...(query.isReadyToDeliver ? { isReadyToDeliver: query.isReadyToDeliver === 'true' } : {}),
  };
}
