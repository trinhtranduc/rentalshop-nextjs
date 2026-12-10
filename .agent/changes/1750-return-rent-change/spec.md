# Spec — Nhận trả và bill tính cả tiền thuê thay đổi (#1750)

Issue: #1750 · Status: in-progress · Intent: ./intent.md

## Behavior

Inputs of a rental: `totalAmount` (T), `pickupTotalAmount` (P, may be null), `depositAmount` (D), `securityDeposit`
(collateral money, C), `lateFee` (L), `damageFee` (S), completed RETURN_ADJUSTMENT payments (R).

1. **Rule.** rent change `Δ = T − P` when P is set, else 0. Excess deposit `X = max(0, D − (P ?? T))`.
   At return `net = L + S + Δ − C − R − X`; collect `max(0, net)`, give back `max(0, −net)`. iOS `OrderDetailLogic`,
   Android `OrderDetailLogic`, web `orders-model` return exactly `computeOrderBalance` (`apps/api/lib/order-balance.ts`)
   for a PICKUPED rental.
2. **Null P.** With P null every amount, row, button and bill is what it was before this change.
3. **Nhận trả sheet / dialog** (iOS, Android, web): a row "Tiền thuê thay đổi" right after "Phụ thu" with `+Δ` or `−|Δ|`
   when `Δ ≠ 0`; the total row and the confirm button ("Trả khách X" / "Thu thêm X" / "Nhận trả") use `net` with the
   typed surcharge.
4. **#1744 settle button** of a received order: "Hoàn tiền X" / "Thu tiền X" from the same `net`.
5. **Detail money rows** of a PICKUPED rental: the same row (signed) after Phí trễ / Phụ thu; "Khi nhận trả / Khi hoàn
   tiền / Khi thu tiền" shows `net`. Web: the Thanh toán card row and the next-step amount. Other statuses unchanged.
6. **Bills** ("Khi nhận trả" block of the share image and printed bill on iOS / Android, web slip): rows Thế chân, Cọc dư
   (now `X`), Phí trễ, Phụ thu, Tiền thuê thay đổi (signed, only when `Δ ≠ 0`); result "Thu thêm" when
   `L + S + Δ − C − X > 0`, else "Trả khách |…|". The block shows when `L + S > 0` **or** `Δ ≠ 0`. Cancelled orders keep the
   #1491 block; sales and drafts have none. P (and so Δ) counts only once the order was handed over (PICKUPED, RETURNED).
   On the share image of a handed-over order "Thu khi giao" is `(P ?? T) − D` (the plan's stages instead of D when it has
   one), so deposit + Thu khi giao + the return block add up to the new total (R1: 200.000 + 300.000 + 200.000 = 700.000).
   A booked order and an order with P null keep `T − D`.
7. **Words.** "Tiền thuê thay đổi" / "Rent change" in all 12 app and web languages (vi, en, ja, ko, zh, zh-TW, fr, de, ru,
   th, id, es): iOS `order.rentChange`, Android `detail_rent_change`, web `orders.web.detail.pay.rentChange`,
   `orders.web.detail.dialog.rows.rentChange`, `orders.web.receipt.return.rentChange`.

### Cases (T 700.000 after a Gia hạn of +200.000, P 500.000, D 200.000 unless said)

| # | C | L+S | R | P | Server `amountDue` / `refundDue` | Sheet / bill |
|---|---|---|---|---|---|---|
| R1 | 0 | 0 | 0 | 500.000 | 200.000 / 0 | Tiền thuê thay đổi +200.000 → Thu thêm 200.000 (bill: block shows) |
| R2 | 1.000.000 | 50.000 | 0 | 500.000 | 0 / 750.000 | Thế chân, Phụ thu 50.000, +200.000 → Trả khách 750.000 |
| R3 | 0 | 0 | 0 | T = 400.000, P 500.000 | 0 / 100.000 | −100.000 → Trả khách 100.000 |
| R4 | 0 | 50.000 | 0 | null | 50.000 / 0 | as today: Phụ thu 50.000 → Thu thêm 50.000, no rent row |
| R5 | 0 | 0 | 0 | 500.000, D 600.000 | 100.000 / 0 | +200.000, Cọc dư 100.000 → Thu thêm 100.000 (today: 0) |
| R6 | 0 | 0 | 200.000 | 500.000 | 0 / 0 | sheet: Đã thanh toán trước 200.000 → nothing to settle |
| R7 | R2 received (#1744) | | | | | button "Hoàn tiền 750.000"; R1 received: "Thu tiền 200.000" |

## Out of scope

- The API, the schema, `amountDue` of the detail route (it stays `calculateAmountDue`).
- The legacy payment screen (`OrderViewModel.calculateReturnPayment`, iOS flag-off path).
- "Sửa đơn đang thuê" (L2+).

## API and data

None. Clients read `pickupTotalAmount` (number or null), already sent by `GET /api/orders/{id}` and
`GET /api/orders/by-number/{n}`. iOS: optional `Double?` on `OrderDetail` and `Order`; Android: `Double?` on
`OrderDetail` (absent or null = null).

## Acceptance

- [ ] Jest `tests/return-rent-change.test.ts`: web rule = `computeOrderBalance` for R1–R6 and the #1490 cases; pay card,
      dialog rows and slip block for R1–R5; null P unchanged.
- [ ] iOS `OrderDetailLogicTests` / `OrderShareImageTests` and Android `ReturnRentChangeTest`: R1–R7 and bills.
- [ ] Strings in 12 languages; `locales-complete`, `android-strings`, `locales-valid-json` green.
- [ ] iOS and Android build; web tsc has no new errors; e2e on web, iOS, Android with screenshots.
