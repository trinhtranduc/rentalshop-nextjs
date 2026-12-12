# Web order rows: "↗ Giao đồ" / "↩ Nhận trả" buttons (web part of #1740)

Issue: #1753 · Author: Claude (owner: Trinh Tran) · Status: in-progress · Created: 2026-12-09

## Problem

The iOS and Android apps have a "↗ Giao đồ" / "↩ Nhận trả" button on the order rows of Việc cần làm and Lịch thuê
(#1740, PR #1743). The shop web has none: staff open the order and look for the button. Owner 09/12: "phần web thiếu
button ở order để quick action".

## Proposed outcome

- Web Việc cần làm (`/orders?tab=todo`): a hand-over row has "↗ Giao đồ", a row due back or late has "↩ Nhận trả", in the
  place of the #1744 "Hoàn tiền" button (end of the row).
- Web Lịch thuê day panel (sections Giao / Trả, `/orders?view=calendar`): the same buttons on each row.
- A button opens the order with `?act=pickup` / `?act=return`; the order page opens its existing Giao đồ / Nhận trả dialog
  once and drops the param (as `?act=settle` of #1744). No new dialog.
- Tất cả đơn and Chưa lấy đồ: no button (owner's choice for the app: Việc cần làm and Lịch only).

## Affected users and systems

`MERCHANT`, `OUTLET_ADMIN`, `OUTLET_STAFF`, `OUTLET_INVENTORY` on the shop web (`apps/client`). No API, mobile or database change.

## Constraints

- No API change, no migration. Rows already carry what the rule needs (list kind, `status`, `orderType`).
- The dialog opens only when the order page would offer the same action itself (its next-step button: RESERVED rental →
  Giao đồ, PICKUPED rental → Nhận trả). The detail shows that button to every role (all have `orders.update`).
- Words reuse the existing "Giao đồ" / "Nhận trả" keys (12 web languages); Vietnam civil days stay as they are.

## Open questions

- None that change money, permissions or the API.

## Decision log

- 2026-12-09 — Owner: web needs the row buttons the apps have (#1753).
- 2026-12-09 — Button words reuse `orders.web.detail.next.pickupBtnFree` / `returnBtnFree` ("Giao đồ" / "Nhận trả", all 12
  languages); the arrows are drawn next to them (Claude).
- 2026-12-09 — The order page drops `?act=` once the order has loaded, even when the state does not allow the action: a
  stale `?act=return` on a RESERVED order must not open the return dialog after a later hand-over (Claude).
- 2026-12-09 — A Việc cần làm row whose items already came back (#1744) keeps only its "Hoàn tiền" / "Thu tiền" button in
  its own group. On Lịch a Trả row is a PICKUPED rental and gets "Nhận trả" (same as iOS `CalendarV2Logic.rowState`);
  the order page then shows its own return dialog (Claude).
