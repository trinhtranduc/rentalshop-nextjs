# Spec — Public product sheet: days from the calendar

Issue: #1718

## Price card at the top of the sheet
| State | Card |
|---|---|
| Mode BLOCK, no dates | "Giá thuê", first tier big ("300.000đ / 3 ngày đầu"), the other tiers on one line ("4 ngày 380.000đ · …"), then "Mỗi ngày thêm 100.000đ" (EXTRA_PER_DAY) or "Thuê quá N ngày vẫn tính X" (HOLD_LAST); "Chọn ngày lấy – trả để xem giá" when bookable |
| Mode DAILY, no dates | "Giá thuê", "100.000đ / ngày", same hint |
| FIXED, Liên hệ, mode not chosen, no dates | no card; the price rows as today |
| Picking, both dates chosen (any mode) | "09/12 → 17/12" and "9 ngày"; one unit's price for those days (or "Liên hệ"); the explanation: block breakdown / "giá cho N ngày", "X / ngày × N ngày", "/ lần" |

Days = `nightsBetween(pickup, return)` (both ends). One unit's price = `priceForDays(bookingPrice(...), days)`, where
`bookingPrice` is the mode price, or for a shop that has not chosen a mode the legacy main price (per day → daily,
per rental → once), and "Liên hệ" when prices are hidden or missing.

## Booking picker
- Reports the chosen range up (`onRangeChange`), so the card follows the calendar; a half-picked range clears it.
- Drops the "N ngày · Tạm tính X" line.
- The button reads "Thêm vào yêu cầu · X" with X = unit price × quantity, or "Thêm vào yêu cầu" without a price.

## Buttons
- Bookable shop: "Đặt thuê" only; no Call / Zalo in the sheet.
- Not bookable: Call / Zalo as today.

## i18n (12 languages, `products.public`)
New: `firstDays`, `tierPrice`, `extraEachDay`, `holdLast`, `pickToSeePrice`, `booking.addWithTotal`.
Removed (unused): `daysLabel`, `lessDay`, `moreDay`.
