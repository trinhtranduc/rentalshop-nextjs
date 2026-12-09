# Lọc & sắp xếp đơn bằng tag, lọc Đã soạn đồ / Đã nhận đồ chưa hoàn tiền, chọn ngày bằng lịch

Issue: #1751 · Author: agent with owner · Status: in-progress · Created: 2026-12-09

## Problem

Owner, 09/12 (screenshot of the iOS "Lọc & sắp xếp" sheet of Tất cả đơn): the two segmented switches (Xếp theo,
Thứ tự) are hard to use and look different from the Khoảng ngày tags just below. There is no way to list the orders
already prepared ("Đã soạn đồ") or the orders whose items came back while the money is still open
("Đã nhận đồ, chưa hoàn tiền", #1744). "Chọn ngày" opens two small date wheels instead of the calendar staff know
from the cart. The #1744 chip "Đã nhận đồ" made the top chip row overflow on iPhone ("Đã huỷ" is cut).

## Proposed outcome

- iOS / Android sheet: every choice is a single-tap tag (Xếp theo, Thứ tự, Khoảng ngày). New single-choice group
  **Tình trạng**: Tất cả / Đã soạn đồ / Đã nhận đồ, chưa hoàn tiền. "Chọn ngày" opens the cart's range calendar.
- The #1744 "Đã nhận đồ" chip leaves the top chip row on iOS, Android and web; that filter lives in the sheet (apps)
  and in the filter row (web).
- Web: two tags at the end of the existing filter row (option B): one tap filters, a second tap clears.
- `GET /api/orders` gets an optional `isReadyToDeliver` filter (additive).

## Affected users and systems

Every role that sees Tất cả đơn (orders.view). api (`GET /api/orders`), web (client), iOS, Android, locales.
No schema change, no migration.

## Constraints

- Installed apps cannot be updated: the API change is one optional query param; without it the answer is unchanged.
- Day ranges stay Vietnam civil days (`timezone-dates`); the calendar has no time picking.
- Keep it simple (owner): no new screens, no options beyond the decided tags.
- iOS is the reference; Android matches iOS.

## Open questions

None. All six proposals of the mockup tab "ordersfilter" were accepted (owner, 09/12).

## Decision log

- 2026-12-09 — Accepted all six mockup proposals: single-choice Tình trạng; no "Chưa soạn đồ" tag; remove the #1744
  chip from the top row; web option B; no "Còn thu tiền" tag in this change; order times change nothing. (owner)
- 2026-12-09 — Wording: the tag is "Đã nhận đồ, chưa hoàn tiền" (not "chưa thu tiền" as in the mockup), the #1744
  wording family. (owner)
- 2026-12-09 — `isReadyToDeliver` stays true after the hand-over (no code clears it on PICKUPED), so "Đã soạn đồ"
  means RESERVED + `isReadyToDeliver`. The API param filters the column only (like `itemsReceived`); the clients send
  `status=RESERVED` with it. (agent, from the code)
- 2026-12-09 — Tình trạng combines with the status chip (AND). A chip that cannot match (e.g. "Đang thuê" +
  "Đã soạn đồ") gives 0 orders without a request; "Xem 0 đơn" says so before applying. (mockup note, agent)
- 2026-12-09 — The Tình trạng group shows only on Tất cả đơn, not on the sort sheet of a product's orders (#1025),
  which has no status. (agent)
- 2026-12-09 — The mockup drops the hint line "Sắp xếp và khoảng ngày cùng tính theo …" (the group title already says
  "Khoảng ngày lấy / trả / tạo"); removed on iOS and Android. (mockup)
- 2026-12-09 — Web keeps old links `?status=ITEMS_RECEIVED` working: they open the list with the tag
  "Đã nhận đồ, chưa hoàn tiền" on. No iOS / Android screen links to the received list (checked), so nothing else to
  redirect. (agent)
