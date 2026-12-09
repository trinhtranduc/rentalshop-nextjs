# Calendar: an order whose items came back is not late (#1744 gap)

Issue: #1752 · Author: Claude (owner: Trinh Tran) · Status: in-progress · Created: 2026-12-09

## Problem

#1744 ("Nhận đồ, trả sau") keeps a rental PICKUPED with `itemsReceivedAt` set until the money is settled. Every list of
#1744 treats such an order as received and never late. The calendar does not: `GET /api/calendar/orders/by-date` does not
return `itemsReceivedAt`, so the Trả list of a past day shows the order as "hạn trả … · trễ N ngày" in red with a
"↩ Nhận trả" button, on the web and in the iOS and Android calendars. Today's late list (outlet-operations) already
leaves these orders out.

## Proposed outcome

- `GET /api/calendar/orders/by-date` rows gain `itemsReceivedAt` (ISO string, `null` when not received). Additive only.
- Web Lịch thuê, iOS and Android calendars: a Trả row of a PICKUPED rental with `itemsReceivedAt` is never late. It is
  shown as received and its button is the #1744 settle button ("Thu tiền" when the customer still pays, else "Hoàn tiền"),
  as in Việc cần làm.

## Affected users and systems

Shop staff and owners on the web calendar, the iOS and Android calendars. `apps/api` (by-date route),
`packages/utils` (type only), `apps/client`, `apps/mobile`, `apps/mobile-android`. No migration (the column comes from #1744).

## Constraints

- Additive response field only; old apps ignore it (api-compat-review in `api-compat.md`).
- Reuse the #1744 helpers and words: web `items-received-model.ts` (`isItemsReceived`, `settleCollects`, `settleHref`),
  `orders.web.row.receivedOn` / `received.collect` / `received.settle`; iOS `orders.v2.status.itemsReceived`,
  `RowQuickAction.settle`; Android `orders_v2_status_items_received`, `RowQuickAction.SETTLE`. No new strings.
- Vietnam civil days (`getLocalDateKey`) for the received day on the web.
- Ships after #1744 (the column and the PUT flag are on `dev`, not on `main-real`).

## Open questions (owner)

- The month counts (`GET /api/calendar/orders/count`) still count a received order: today's cell "trễ N" uses
  `lateReturns` (PICKUPED with a return day before today, received included), and the apps paint a past day red when it has
  returns. Leaving them out changes the meaning of fields old apps read; not done here (see Decision log).

## Decision log

- 2026-12-09 — Owner brief: add `itemsReceivedAt` to by-date; web never late, shown as received; check iOS / Android (Claude).
- 2026-12-09 — Only `itemsReceivedAt` is added (not `itemsReceivedByName` / `itemsComplete`): the calendar needs the mark,
  not who or what (Claude).
- 2026-12-09 — A received Trả row: web line 2 "#số · Đã nhận đồ {day}" (the orders-list words), apps a "Đã nhận đồ" chip
  after the return date chip; the row button is settle, like the #1744 group in Việc cần làm. This replaces the #1753
  decision "a Trả row gets Nhận trả" for received orders only (Claude).
- 2026-12-09 — The month counts route is not changed: `lateReturns` and `byDate.returns` are read by installed apps and a
  change of their meaning is an owner call. Reported as a follow-up (Claude).
- 2026-12-09 — E2E on the local stack (05/12 seen on 09/12): web, iOS and Android show the two received orders with
  "Đã nhận đồ" and Thu tiền / Hoàn tiền, the open one "trễ 4 ngày" with Nhận trả. Same run shows the month-count gap on
  every client: today's header / cell says "3 trễ" while today's late list has 1, and the apps paint 05/12 red. Left to
  the owner as above (Claude).
- 2026-12-09 — Seen, not changed: on iOS and Android a late row of today's list (outlet-operations, no `status`) keeps the
  "Trả" tag (#1740 rule), the web shows "↩ Nhận trả" there (#1753 rule) (Claude).
