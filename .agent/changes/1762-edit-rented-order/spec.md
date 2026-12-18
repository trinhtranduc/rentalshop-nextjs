# Spec — Sửa đơn đang thuê như lúc mới cọc, bỏ Gia hạn (#1762)

Issue: #1762 · Status: in-progress · Intent: ./intent.md · Builds on: #1750 (PR #1758)

"Rented order" = RENT order with status `PICKUPED` (Android also normalises `PICKED_UP`). "Today" = the Vietnam civil
day (`Asia/Ho_Chi_Minh`) of the current instant. Money inputs of a rented order: new total `T`, hand-over total
`P = pickupTotalAmount`, deposit `D`, collateral money `C = securityDeposit`, stored late fee `L`, stored damage fee
`S`, completed `RETURN_ADJUSTMENT` payments `R` (#1750 names). Behaviours marked **[Q1]**…**[Q4]** depend on the open
questions in `intent.md`; the text gives the recommended answer.

## Behavior

### A. Entry and Gia hạn

1. On iOS (`OrderDetailLogic.canEdit`) and Android (`OrderDetailLogic.kt` `canEdit`), a rented order offers ⋯ › "Sửa đơn"
   to the same users as a booked rental does today (`orders.manage`: ADMIN, MERCHANT, OUTLET_ADMIN) **[Q1]**. This
   includes a #1744 order whose items were received but not yet refunded. RETURNED and CANCELLED rentals still do not
   offer it; booked rentals and completed sales are unchanged.
2. Web: the detail shows the "Sửa đơn" link (`[id]/page.tsx`) for a rented order, and `/orders/{n}/edit` opens it
   (`canEditOrder` true for RENT `PICKUPED`). The refusal text `editor.notEditable` names the editable orders in the 12
   languages (e.g. vi "Chỉ sửa được đơn thuê chưa trả hoặc đơn bán đã hoàn thành.").
3. Gia hạn is gone from the new iOS and Android builds for every role: no ⋯ row, no sheet, no code path that sends the
   Gia hạn body. It leaves in the same build that adds behaviour 1, never in an earlier one. Web has no Gia hạn.

### B. The cart in edit mode for a rented order

4. Same screens as for a booked order: home bar / header "Sửa đơn #n", subtitle "Khách · Đơn thuê", footer "Huỷ sửa" /
   "Lưu thay đổi", items added from the product list. Nothing new is shown: no tag, no banner.
5. **Pickup day locked.** The date row shows the pickup day greyed; the calendar shows it as the start of the range,
   grey and untappable. Every tap on an allowed day sets only the return day. Web: quick picks (today / tomorrow /
   weekend / 3 days) are hidden because they set both ends.
6. **Return day floor.** An allowed day is `≥ max(today, pickup day)`. Days before it are grey and untappable. The
   stored return day is kept when the user does not pick a new one, even if it is in the past (late order).
7. **Deposit locked.** The "Cọc trả trước" row is grey, has no pencil and does not react to taps. An order with a
   deposit plan shows no deposit row (as today). The save sends the loaded `depositAmount` unchanged (the API ignores
   it for a plan order, `route.ts:846-847`).
8. **Order type** stays locked (already true in edit mode). **Points**: no points UI (already true); the order's
   `loyaltyPointsRedeemed` / `loyaltyDiscount` are never sent.
9. **Customer**: the row is tappable, except on an order with `loyaltyPointsRedeemed > 0`, where it is grey **[Q3]**.
10. Items: add, remove (quantity 0 or swipe / delete), quantity, line price and price type, line note; order discount;
    order notes. Same controls and rules as for a booked order **[Q1]**.
11. **Rent** is computed exactly as the cart does for a booked order: DAILY = price × days × quantity; BLOCK from the
    line's stored table for the new days (#1189); FIXED unchanged; days = Vietnam days pickup → return, both counted.
    When a rented order is loaded, day-priced and block lines take the order's current days (pickup → return) **[Q2]**.
12. **Availability** of the lines is checked from `max(today, pickup day)` to the return day, excluding this order, at the
    order's outlet **[Q4]**.
13. Android: saving does not append "Collateral: …" to the order notes (today `CartOrderSubmit.kt:119-122` adds it on
    every save while `CartStore.loadFromOrderDetail` loads notes and papers separately, `CartStore.kt:806-807`). Saving
    twice leaves `notes` unchanged.

### C. Save step

14. iOS and Android: "Lưu thay đổi" opens the existing sheet "Lưu thay đổi đơn #n?" with the same rows as for a booked
    order (Ngày thuê, Đồ thuê, Tổng đơn, Đã thu, "Đã đổi" tags). For a rented order the last row "Thu khi giao" is
    replaced by one row:
    - `P' = P ?? (totalAmount of the order as loaded)`; `Δ = T − P'`; `X = max(0, D − P')`;
      `net = L + S + Δ − C − R − X`;
    - `net > 0`: "Thu thêm khi nhận trả" with `net`; `net < 0`: "Trả khách khi nhận trả" with `|net|`; `net = 0`:
      "Khi nhận trả" with "Không phát sinh".
15. Web: there is no save dialog for edits today and none is added. For a rented order the cart's "Còn thu khi giao" row
    (`create-model.ts:625`) is replaced by the same row as behaviour 14.
16. The amount of behaviour 14 equals, after saving: the detail's "Khi nhận trả" amount and the Nhận trả sheet total with
    no surcharge (#1750 `returnMoney` with `pickupTotal`), and the server's `amountDue` / `refundDue`
    (`computeOrderBalance`).
17. The save is `PUT /api/orders/{id}` with today's edit body. For a rented order: no `status`, no `pickedUpAt`, no
    `loyaltyRedeem`; `orderType` and `depositAmount` as loaded; `pickupPlanAt` is the loaded instant unchanged (iOS today
    moves it to the start of the shop day in `setDates`; that must not happen here); `returnPlanAt` is the last second
    of the Vietnam return day, as the cart sends today; `rentalDuration` = days of behaviour 11.
18. After saving: the order detail with the toast "Đã lưu đơn #n", the new items and dates, and the #1750 row
    "Tiền thuê thay đổi ±Δ" when `Δ ≠ 0`. Lists, Việc cần làm and the calendar use the server amounts (unchanged code).
19. Huỷ sửa discards the edit as today; nothing is sent.

### D. Nhận trả

20. The Nhận trả sheet (iOS `OrderHandOverSheetViewController`, Android `ReturnSheet`) and the web return dialog show,
    under the money box, a link "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›" for a user who may edit this order
    (behaviour 1). Tapping closes the sheet and opens Sửa đơn of this order. Back on the detail, Nhận trả shows the new
    amount. Users who cannot edit do not see the link.
21. Nhận trả gets no discount field. Its rows stay as #1750 left them ("Tiền thuê thay đổi" after "Phụ thu").

### E. API and data

22. `pickupTotalAmount` never changes on an edit of a rented order that has one.
23. **Only API change.** When a RENT order that is `PICKUPED` before and after the request has
    `pickupTotalAmount = null` and the request changes `totalAmount`, the server stores the previous `totalAmount` as
    `pickupTotalAmount` in the same write. No other case writes it (the hand-over rule `order.ts:688-691` is unchanged).
    No field, param, status code or error code is added.
24. Stock (#504, unchanged code): on save, an added product's `OutletStock.renting` goes up by its quantity, a removed one
    goes down, a swap does both, a quantity change moves by the difference; `available = max(0, stock − renting)`.
25. Change history (`/api/orders/{id}/changes`): the edit shows like a Sửa đơn of a booked order (dates, items, total).
26. Revenue (unchanged code, #505): the pickup day keeps `P`; `Δ` is booked on the return day; CANCELLED stays excluded.

### Money examples

Base order **R**: Váy A DAILY 100.000/ngày × 1, pickup T5 10/12/2026, return T7 12/12/2026 (3 days), `T = 300.000`,
Cọc trả trước `D = 100.000` at booking, handed over 10/12 (collected 200.000) so `P = 300.000`, `C = 0`, `L = S = R = 0`.
Today T6 11/12/2026.

| # | Edit | New T | Δ | Save step (behaviour 14) | Server after save | Stock |
|---|---|---|---|---|---|---|
| M1 | return → T2 14/12 (5 days) | 500.000 | +200.000 | Thu thêm khi nhận trả 200.000 | amountDue 200.000 | — |
| M2 | M1 with thế chân `C = 1.000.000` | 500.000 | +200.000 | Trả khách khi nhận trả 800.000 | refundDue 800.000 | — |
| M3 | return → T6 11/12 (today, 2 days) | 200.000 | −100.000 | Trả khách khi nhận trả 100.000 | refundDue 100.000 | — |
| M4 | add Khăn C DAILY 30.000/ngày (3 days) | 390.000 | +90.000 | Thu thêm khi nhận trả 90.000 | amountDue 90.000 | Khăn C renting +1 |
| M5 | order R + Vest B FIXED 150.000 (`T = P = 450.000`); remove Vest B | 300.000 | −150.000 | Trả khách khi nhận trả 150.000 | refundDue 150.000 | Vest B renting −1 |
| M6 | swap Váy A → Váy D DAILY 120.000/ngày | 360.000 | +60.000 | Thu thêm khi nhận trả 60.000 | amountDue 60.000 | A −1, D +1 |
| M7 | line price Váy A 100.000 → 80.000/ngày | 240.000 | −60.000 | Trả khách khi nhận trả 60.000 | refundDue 60.000 | — |
| M8 | after M1, at Nhận trả: Sửa đơn › discount 50.000, then phụ thu 30.000 | 450.000 | +150.000 | Thu thêm khi nhận trả 150.000 | amountDue 150.000 | Nhận trả: Thu thêm 180.000 |
| M9 | R with `D = 500.000` (today's return gives back 200.000); M1 | 500.000 | +200.000 | Khi nhận trả · Không phát sinh (`X = 200.000`) | 0 / 0 | — |
| M10 | R handed over 01/10/2026, `P = null`; M1 | 500.000 | +200.000 (`P' = 300.000`) | Thu thêm khi nhận trả 200.000 | `pickupTotalAmount` 300.000 stored; amountDue 200.000 | — |
| M11 | M10, then a second edit return → T3 13/12 (4 days) | 400.000 | +100.000 | Thu thêm khi nhận trả 100.000 | `pickupTotalAmount` stays 300.000; amountDue 100.000 | — |
| M12 | mockup order 482913: Váy cưới 100.000/ngày + Vest 300.000/lần, 10/12 → 15/12, `T = P = 900.000`, `D = 300.000`, `C = 1.000.000`, today 12/12; return → CN 13/12 and remove Vest | 400.000 | −500.000 | Trả khách khi nhận trả 1.500.000 | refundDue 1.500.000 | Vest renting −1 |
| X1 | R extended by an old app's Gia hạn to 13/12 with "Tiền thuê thêm" 100.000 (`T = 400.000`, `P = 300.000`, line still 3 days); open Sửa đơn, change nothing, save | 400.000 with Q2(A) (line takes 4 days); 300.000 today | +100.000 with Q2(A); 0 today | Thu thêm khi nhận trả 100.000 with Q2(A) | amountDue 100.000 | — |

M10 without behaviour 23: `P` stays null, Δ is 0 everywhere, the 200.000 is never asked for, and the pickup day's
revenue jumps from 300.000 to 500.000.

### Day examples (Vietnam civil days)

| # | Case | Expected |
|---|---|---|
| D1 | today 11/12, pickup 10/12 | 10/12 grey (range start), 11/12 and later tappable, 09/12 and earlier grey |
| D2 | instant 2026-12-11T16:59:59Z (23:59:59 VN 11/12) | 11/12 allowed |
| D3 | instant 2026-12-11T17:00:00Z (00:00 VN 12/12) | 11/12 grey, first allowed day 12/12 |
| D4 | pickup 11/12, today 11/12, return → 11/12 | 1 day; DAILY line = 1 × price; the order still occupies 11/12 |
| D5 | pickup 30/12/2026, return 01/01/2027 (3 days) → 03/01/2027 | 5 days |
| D6 | late order: return 09/12, today 11/12, only a line price changes | `returnPlanAt` stays 09/12; a new pick must be ≥ 11/12 |
| D7 | pickup planned 15/12, handed over early 12/12, today 12/12 | first allowed return day 15/12 |
| D8 | pickup stored 10/12 08:30 VN, return moved | `pickupPlanAt` sent equals the loaded instant |
| D9 | phone set to another zone (e.g. UTC−5) | same allowed days and day counts as in Vietnam |

D2, D3, D5 and D9 run under `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh` (Jest) and with a non-VN default zone on iOS / Android
unit tests; results must be identical.

## Out of scope

- Blocking old apps from returning an edited order; automatic % re-discount; automatic early return ("Trả sớm");
  notifying the owner on a date change (owner, 09/12).
- A discount field in Nhận trả; any change to the Nhận trả rows beyond the link (#1750 owns them).
- Editing the pickup day, the deposit, the installments (still on the detail, `EditPlanDialog` / `EditDepositPlanScreen`),
  the points used, the order type, the outlet, papers / thế chân (#1279 sheet).
- Server re-pricing or a server check of the return day (today or later, ≥ pickup): the clients enforce it, as for
  booked orders. The API route of Gia hạn stays.
- L2 (loyalty points never earned on a return through `PUT`), the web loyalty guard (`route.ts:972-985` subtracts
  `discountAmount` from a total that already has it), iOS cart availability using the current outlet instead of the
  order's (`CartV2ViewController.swift:935-990`): noted, not fixed here.
- Removing the now unused Gia hạn route or server code.

## API and data

- `PUT /api/orders/[orderId]`: request and response shapes unchanged. One server rule (behaviour 23), in
  `packages/database/src/order.ts` `updateOrder` next to the #505 line, with `pickupTotalAmount` added to its `oldOrder`
  select. Reached by `PUT /api/orders/[orderId]` and `POST /api/orders/[orderId]/revert` (the only callers that can
  change `totalAmount`; `PATCH …/status` cannot). Full review: `./api-compat.md`; LOG row `planned`.
- No schema change, no migration, no env var. External ids stay numeric; scope (merchant, outlet) unchanged
  (`route.ts:625-643`).
- Clients read `pickupTotalAmount` (number or null), already in `GET /api/orders/{id}` and `GET /api/orders/by-number/{n}`
  (#1750).

## Acceptance

- [ ] Behaviours 1–26 each have a test, a command or a UI check in `plan.md`.
- [ ] M1–M12, X1 asserted in Jest (web model + server balance), iOS and Android unit tests; D1–D9 in all three, Jest in
      both `TZ`.
- [ ] `tests/packages/database/order-update-pickup-total.test.ts` (behaviours 22, 23) and business e2e BF-EDIT-16…20.
- [ ] iOS and Android: Gia hạn removed in the same commit as Sửa đơn on rented orders; both builds green.
- [ ] New strings in 12 languages (vi, en, ja, ko, zh, zh-TW, fr, de, ru, th, id, es): save-step row labels (3), the
      Nhận trả link (1), web `editor.notEditable` text; Gia hạn strings removed; `locales-valid-json`, `locales-complete`,
      `android-strings`, `hardcoded-vietnamese` green.
- [ ] Cancelled orders, Vietnam civil days, role limits and installed apps (`api-compat.md`) still hold.
- [ ] Visible e2e on web (headed Chrome), iOS (Simulator in front) and Android (AVD window) with screenshots.
