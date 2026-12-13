# Plan — #1776

1. `apps/client/app/orders/orders-model.ts`: `showsReceivedTag(row: Pick<OrderRow, 'note'>)`.
2. `apps/client/app/orders/list/parts.tsx`: `ReceivedTag`; render it next to `StatusTag` in the table cell and the phone card.
3. Test: `tests/web-items-received.test.ts` — spec 1 cases.
4. Verify: `yarn --cwd tests test web-items-received web-orders` in `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`; `npx tsc --noEmit -p apps/client/tsconfig.json` (149 old errors); `next lint --file` on the two files; headed Chrome on a local API: Tất cả đơn at 1280 and 390 px with a received order, a rental still out and a settled one.
