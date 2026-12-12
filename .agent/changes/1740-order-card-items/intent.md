# Order rows show their items, quick hand-over / return, a compact calendar

Issue: #1740 · Author: Claude (owner: Trinh Tran) · Status: accepted · Created: 2026-12-08

## Problem

Shops (feedback 07/12) cannot see which dresses (and sizes) an order holds without opening it. When there are many
orders, staff open each one and go back. On "Việc cần làm" and "Lịch thuê" the "Cần giao / Cần trả" tag sits at the top
and the action button somewhere else. The calendar takes half the screen and its day list cannot be filtered.

## Proposed outcome

On iOS and Android (iOS first, Android matches):

1. Every order row has an "N món ⌄" chip; a tap opens the order's items inside the row ("Tên × SL", the item note as a
   grey line under it); another tap closes it. No item prices.
2. Order rows show the real pickup / return time once the order was handed over / returned.
3. On Việc cần làm and Lịch thuê the task tag is the "↗ Giao đồ" / "↩ Nhận trả" button; it opens the existing sheet.
   "Chưa soạn đồ" is tappable and marks the order "Sẵn sàng giao" (tap again to undo).
4. Lịch thuê has the chips Tất cả · Giao · Trả · Chưa soạn đồ with counts.
5. Lịch thuê starts collapsed to the selected day's week; "Xem cả tháng ⌄" / "Thu gọn ⌃"; ‹ › move by week when collapsed.

Mockup: tab "★ Ô đơn hàng" of https://claude.ai/artifact/9b56KwErJWiGpiyFEfyEY4 ("Bản trước · A", chosen 07/12).

## Affected users and systems

`MERCHANT`, `OUTLET_ADMIN`, `OUTLET_STAFF`, `OUTLET_INVENTORY` on iOS and Android. No API, web or database change.

## Constraints

- No API change: the lists already send item names, quantities, item notes, `pickedUpAt` / `returnedAt` (also on `main-real`).
- Money stays hidden for staff where it is hidden today. Item prices are never shown on a row.
- The row buttons run the same flow as the order detail (unpaid deposit stages, photos, papers, surcharge).
- "Sẵn sàng giao" needs `orders.update`, as the switch on the order detail.
- Rows stay compact while closed (owner: [[keep it simple]]).

## Open questions

- Planned pickup / return hours ("giờ hẹn"): not decided; out of scope.
- Web version of "n món" and full-width pages: not decided; out of scope.

## Decision log

- 2026-12-07 — "N món" opens in the row (Bản trước · A) with item notes; tag becomes the button; no extra Lọc on Đơn hàng;
  Lịch thuê chips; collapsed calendar (owner).
- 2026-12-08 — owner: "phần 1" → implement the chosen parts, without giờ hẹn (owner).
- 2026-12-08 — "N món" counts item lines (as "Đồ thuê · 3 món" on the share image), not the quantity sum (Claude).
- 2026-12-08 — a customer's order rows keep their item-name title and get no "N món": `GET /api/customers/{id}/orders`
  sends no item note, and the title already shows the items (Claude).
- 2026-12-08 — the row button opens the order detail and its sheet at once, and goes back to the list after a
  confirm or a cancel. This reuses every check of the detail flow instead of copying it (Claude).
- 2026-12-08 — "Chưa soạn đồ" / "Sẵn sàng giao" keep the look they had before (icon + orange text; green chip), only
  tappable; no outlined pill with a checkbox (owner: "thích nút sẵn sàng và chưa soạn đồ như bản trước đó").
- 2026-12-08 — opening "N món" must feel smooth (owner: "animation bấm x món nó bị lag"): the box state changes before
  the table measures, the box unrolls from the top (lines cut, not squeezed) and fades; closing fades a picture of the
  box while the row shrinks; real row heights are cached so the list does not jump (Claude, checked frame by frame).
- 2026-12-08 — "✓ Đã giao" / "✓ Đã trả" (spec 9) is built on both apps but does not show today: the Lịch day list asks only
  for orders still to hand over and rentals still out (unchanged on both apps), so a done row leaves the list. Kept as is
  until the owner says done rows should stay in Lịch (Claude).
- 2026-12-08 — Android: the order detail's ← pops only while it is the top screen. With the row button, the sheet already
  goes back to the list, and a second tap on ← during the slide popped the list too (blank screen, seen on the emulator)
  (Claude).
