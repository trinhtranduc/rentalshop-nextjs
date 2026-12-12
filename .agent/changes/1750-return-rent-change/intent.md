# Nhận trả và bill tính cả tiền thuê thay đổi sau khi giao (Gia hạn, L1)

Issue: #1750 · Author: agent for the owner · Status: in-progress · Created: 2026-12-09

## Problem

"Gia hạn" on a rented order (PICKUPED) can add "Tiền thuê thêm". The API raises `totalAmount` and keeps the total
collected at hand-over in `pickupTotalAmount` (#505). The server's balance (`apps/api/lib/order-balance.ts`,
`computeOrderBalance`) counts the difference at return: `extension = totalAmount − pickupTotalAmount` (0 when
`pickupTotalAmount` is null), and the excess deposit is measured against the rent at hand-over
(`max(0, depositAmount − (pickupTotalAmount ?? totalAmount))`).

The apps do not. Checked in the code on `origin/dev` (38a7f2f35), 09/12:

- iOS: `OrderDetail` / `Order` do not decode `pickupTotalAmount`. `OrderDetailLogic.returnMoney`
  (`apps/mobile/POS ADBD/ViewModels/OrderDetailLogic.swift:456`) = fees − collateral − settled − `max(0, deposit − total)`.
  Used by the detail money block (`moneyBlock`, :407), `balance` (:473), the Nhận trả sheet
  (`OrderHandOverSheetViewController.swift:286`) and the #1744 "Hoàn tiền / Thu tiền" button
  (`OrderDetailViewController.swift:1096`). Bills: `BillReturnRule.block` (`Model/OrderShareImage.swift:98`), used by the
  share image (:528) and the printed bill (`Model/Order.swift:1552`); it also skips the block when there are no fees.
- Android: `OrderDetail` has no `pickupTotalAmount` (`data/model/Models.kt:167`). Same rule in
  `domain/orders/OrderDetailLogic.kt` (`returnMoney` :396, `balance` :183, `moneyBlock` :311), used by the detail
  (`OrderDetailV2Screen.kt:1180`, settle button :1326) and the sheet (`OrderDetailV2Sheets.kt:183`).
  Bills: `BillReturnRule` (`domain/orders/OrderShareModel.kt:76`) for the share image (:310) and the printer
  (`print/ThermalPrinter.kt:306`).
- Web: `returnMoney` / `orderBalance` / `buildPaySummary` (`apps/client/app/orders/orders-model.ts:522`, :533, :671),
  the Nhận trả dialog rows (`detail/actions-model.ts:55`) and the slip (`receipt/receipt-model.ts:337` `billReturnBlock`).

Lists, the QR amount and Việc cần làm use the server's `amountDue` / `refundDue`, so after a Gia hạn with extra rent the
row says "Thu 200.000" while the sheet, the button and the bill say "Không thu" or a smaller amount. Staff collect the
wrong amount. Live on production since #505.

## Proposed outcome

One rule on iOS, Android, web and every bill, equal to `computeOrderBalance` for a PICKUPED rental:

- rent change = `totalAmount − pickupTotalAmount` when `pickupTotalAmount` is set, else 0 (orders handed over before
  #505 behave as today);
- excess deposit = `max(0, depositAmount − (pickupTotalAmount ?? totalAmount))`;
- at return = late + surcharge + rent change − collateral money − RETURN_ADJUSTMENT already settled − excess deposit;
  above 0 is collected, below 0 given back.

The Nhận trả sheet (rows, "Trả khách X" / "Thu thêm X"), the #1744 "Hoàn tiền X" / "Thu tiền X" button, the detail money
rows and the "Khi nhận trả" block of the share image, the printed bill and the web slip show a row "Tiền thuê thay đổi"
with a signed amount (+200.000 / −100.000) whenever the change is not 0, and their result equals the server's
`amountDue` / `refundDue`.

## Affected users and systems

Every role that sees an order detail or prints / shares a bill. iOS, Android, web client. No API, no schema.

## Constraints

- No API change: the detail (`GET /api/orders/{id}`, `apps/api/app/api/orders/[orderId]/route.ts:1096`) and the web's
  `GET /api/orders/by-number/{n}` (spreads the row) already send `pickupTotalAmount`. If a change turns out to be needed,
  stop and report.
- `pickupTotalAmount` null (every order handed over before #505, RESERVED, SALE) keeps every number and every bill
  exactly as today (cases A–H of #1633).
- Keep #1744 ("Hoàn tiền" / "Thu tiền", "Khi hoàn tiền / Khi thu tiền") behaviour. iOS is the reference; Android matches.
- Failing tests first (`bug-fix-tdd`).

## Open questions

- None blocking. See the decision log for choices the owner may want to confirm.

## Decision log

- 2026-12-09 — Owner decided: fix L1 first, as its own issue, before "Sửa đơn đang thuê" (owner, in #1750).
- 2026-12-09 — The excess deposit is measured against the rent at hand-over, as the server does (#1490 + #505). Without it
  a deposit above the old rent is not given back after an extension and the apps still disagree with `amountDue` (agent).
- 2026-12-09 — The bill block also shows when the only thing to settle is the rent change (no fee). Before, a rental
  without fees had no block (#1633 cases A and G); they still have none when the rent did not change (agent).
- 2026-12-09 — The detail shows the row only while the order is out (PICKUPED), where the return amount is computed; a
  RETURNED order's detail is unchanged. Bills show it for any rental that is not cancelled (agent).
- 2026-12-09 — The old payment screen (`OrderViewModel.calculateReturnPayment`, flag-off path) is not touched (agent).
- 2026-12-09 — Found in the e2e run (iOS share image of an extended order): "Thu khi giao 500.000" (`totalAmount − deposit`)
  above the new "Tiền thuê thay đổi +200.000 / Thu thêm 200.000" counted the extra rent twice. Once handed over, the image's
  "Thu khi giao" is now the rent at hand-over minus the deposit (300.000), on iOS and Android; the web slip has no such
  box. A booked order and an order without `pickupTotalAmount` keep `totalAmount − deposit` (agent).
