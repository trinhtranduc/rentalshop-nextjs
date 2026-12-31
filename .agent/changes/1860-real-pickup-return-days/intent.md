# Hàng còn trống theo ngày giao / nhận đồ thật

Issue: #1860 · Author: Claude (owner Trinh Tran) · Status: done · Created: 2026-12-31

## Problem

Every availability count in the API holds a rental from its planned pickup day (`pickupPlanAt`) to its planned
return day (`returnPlanAt`). When a shop hands an order over before the planned day, the item has left the shop but
the count still says it is free until the planned day.

Case 31/12/2026 (shop chat): stock 3, all 3 rented. Order #664972 was booked for 01/01 and handed over 31/12 15:04.
The product page showed "31/12: 1" instead of 0, and a shop with overlap off could still book that day.

The other way round: an order whose items came back (#1744 "Nhận đồ, trả sau", `itemsReceivedAt`, still PICKUPED)
keeps holding stock until its planned return day.

## Proposed outcome

Owner 31/12: "nếu có book hoặc trả thực tế thì dùng ngày đó".

- A handed-over order (PICKUPED with `pickedUpAt`) holds from its real hand-over day.
- An order whose items came back (`itemsReceivedAt`) holds nothing, like a RETURNED order.
- A RESERVED order holds from its planned day, as today.
- The product calendar, single and batch availability, other branches, product list, public booking and the #518
  overlap check give the same numbers.

## Affected users and systems

All roles that see stock. API only (`apps/api/lib`, product routes). iOS, Android, web and the installed apps get the
numbers from the API; no app change.

## Constraints

- No response shape change, no migration.
- Vietnam civil days, tests under `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`.

## Open questions

- None.

## Decision log

- 2026-12-31 — Use the real hand-over and receive dates when they exist (owner).
- 2026-12-31 — A received order holds nothing, as a RETURNED order does, so items back on the shelf are free the
  same day (Claude, from "trả thực tế thì dùng ngày đó"; RETURNED orders already work this way).
- 2026-12-31 — `pickedUpAt` counts only while the order is PICKUPED, so a RESERVED order with a left-over value keeps
  its planned day (Claude).
- 2026-12-31 — Out of scope: overdue orders not yet received keep their planned return day; the #1856 sale check
  (PR #1857, not merged) takes this rule when it lands (Claude; owner did not ask).
- 2026-12-31 — #1857 merged into dev first, so the merge of dev brings the sale check into this PR: a received rental
  no longer blocks a sale, and an early hand-over holds from its real day (with a booking tonight on a 2-unit product
  the old count allowed a sale the shop could not fill). Otherwise the rent and sale pages disagree once #1861 lands
  (Claude, owner asked to fix the conflict).
