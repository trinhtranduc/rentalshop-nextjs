# Spec — Web order rows: "↗ Giao đồ" / "↩ Nhận trả" buttons

Issue: #1753 · Status: in-progress · Intent: ./intent.md

## Behavior

1. Việc cần làm: a row from the hand-over list (RESERVED rental) shows "↗ Giao đồ"; a row from the returns-today or late
   list (PICKUPED rental) shows "↩ Nhận trả". A sale, a cancelled row or a row whose items came back (#1744) shows none.
2. The #1744 "Đã nhận đồ · chưa hoàn tiền" group keeps its "Hoàn tiền" / "Thu tiền" button, unchanged.
3. Tất cả đơn and Chưa lấy đồ show no button.
4. Lịch thuê day panel: a Giao row shows "↗ Giao đồ" when the order is a RESERVED rental; a Trả row (late rows of today
   included) shows "↩ Nhận trả" when the order is a PICKUPED rental. A sale, or a row whose `status` says the step is done
   or cancelled, shows none. A row without `status` (late returns from outlet-operations) follows its section.
5. The button is a link to `/orders/<number>?act=pickup` or `?act=return`. A click on it does not also run the row click.
6. The order page, once the order has loaded: `act=pickup` on a RESERVED rental opens the Giao đồ dialog; `act=return` on a
   PICKUPED rental opens the Nhận trả dialog (the #1744 settle view when the items came back). Any other pair opens nothing.
   `act=settle` keeps its #1744 rule. The page then removes `act` from the URL (also when nothing opened), so the dialog
   opens once.
7. The rule of 6 is the order page's own next-step rule (`buildNextStep`): the dialog opens only where the page offers the
   button, for the same roles.
8. Button look: same size and place as "Hoàn tiền" (end of the row; phone cards at the right). Giao đồ in the primary
   blue, Nhận trả in the renting purple (as the apps).

## Out of scope

- New dialogs, going back to the list after a confirm, "N món", "Chưa soạn đồ" toggle, calendar chips / week view, "✓ Đã giao".

## API and data

None. Reads fields the web already gets: `status`, `orderType` of `GET /api/calendar/orders/by-date`; list kind of
`GET /api/analytics/outlet-operations`.

## Acceptance

- [x] Jest: which Việc cần làm row and which Lịch row gets which button; href; which `act` opens which dialog for each
      status and type; agrees with `buildNextStep`. Runs under `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`.
- [x] No new strings (reused keys, 12 languages); `locales-*` and `hardcoded-vietnamese` tests green.
- [x] Visible web run: Việc cần làm → Giao đồ → dialog → PICKUPED; Nhận trả on a due / late row → RETURNED; one from Lịch.
- [x] iOS / Android: no change (no API shape or rule change).
