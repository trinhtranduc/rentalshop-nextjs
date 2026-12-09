# Spec — Lọc & sắp xếp đơn bằng tag, lọc Tình trạng, chọn ngày bằng lịch

Issue: #1751 · Status: in-progress · Intent: ./intent.md

## Behavior

### API

1. `GET /api/orders?isReadyToDeliver=true` lists only orders with `isReadyToDeliver = true`; `false` only those with
   `false`. Without the param the `where`, the rows and `total` are exactly as before.
2. Any other value (`yes`, `1`, empty) → `400 VALIDATION_ERROR`, like `itemsReceived`.
3. The filter combines (AND) with `status`, `itemsReceived`, `orderType`, the date range, search, the merchant /
   outlet scope and pagination; `total` counts the filtered rows.

### Rule (all clients)

4. **"Đã soạn đồ"** = a rental not handed over yet that is marked ready: `status = RESERVED` and
   `isReadyToDeliver = true`. Clients send `status=RESERVED&isReadyToDeliver=true`. (`isReadyToDeliver` is never
   cleared on pickup, so the status is needed: a PICKUPED or RETURNED order that was prepared is not listed.)
5. **"Đã nhận đồ, chưa hoàn tiền"** = the #1744 state: `status = PICKUPED` and `itemsReceivedAt` set. Clients send
   `status=PICKUPED&itemsReceived=true`.
6. Tình trạng combines with the status chip: chip "Tất cả" or the chip of the same status (Đã đặt for 4, Đang thuê
   for 5) gives the list of 4 / 5; any other chip gives 0 orders and sends no request. Tình trạng "Tất cả" adds
   nothing.
7. The day range (Hôm nay / 7 ngày tới / Tháng này / Chọn ngày) is whole Vietnam civil days of the sort date, as
   before; order times change nothing.

### iOS and Android (Tất cả đơn)

8. Sheet "Lọc & sắp xếp": Xếp theo (Ngày lấy / Ngày trả / Ngày tạo) and Thứ tự (Mới nhất trước / Cũ nhất trước) are
   single-tap tags like Khoảng ngày; the chosen tag is dark with white text. No segmented control.
9. New group **TÌNH TRẠNG** after Khoảng ngày: Tất cả / Đã soạn đồ / Đã nhận đồ, chưa hoàn tiền; one is chosen,
   default Tất cả. Shown only on Tất cả đơn (not on a product's orders sort sheet).
10. "Xem N đơn" counts with the chosen tags, including rule 6 (a conflicting chip → "Xem 0 đơn").
11. "Đặt lại" resets Xếp theo, Thứ tự, Khoảng ngày and Tình trạng; the status chip stays.
12. "Chọn ngày" opens the cart's range calendar (iOS `DatePickerViewController` range mode, Android
    `AppDateRangePickerSheet`): tap the first day, then the last; past days allowed; no time. After confirming the tag
    shows the two days in the format each app already used (iOS dd/mm/yy – dd/mm/yy, Android dd/mm – dd/mm; unchanged)
    and the list covers those Vietnam days. One day tapped and confirmed = that day.
13. The hint line "Sắp xếp và khoảng ngày cùng tính theo …" is gone.
14. Top chip row: Tất cả / Đã đặt / Đang thuê / Đã trả / Đã huỷ. No "Đã nhận đồ" chip.
15. While Tình trạng is not Tất cả, a green pill "<tag> ✕" (mockup colours #ECFDF5 / #047857) sits under the
    "Xếp theo …" line; tapping it sets Tình trạng back to Tất cả and reloads.
16. Tapping a status chip keeps Tình trạng (rule 6 applies).

### Web (Đơn hàng › Tất cả đơn)

17. Status chips: Tất cả / Đã đặt / Đang thuê / Đã trả / Hoàn thành / Đã huỷ. No "Đã nhận đồ" chip.
18. Two tags at the end of the filter row (after Sắp xếp): "Đã soạn đồ", "Đã nhận đồ, chưa hoàn tiền". One tap turns a
    tag on (dark) and filters; a tap on the dark tag turns it off; at most one is on. URL `?state=ready|received`.
19. The chip counts follow the tag that is on (rule 6: a conflicting chip shows 0).
20. An old link `?status=ITEMS_RECEIVED` opens the list with "Đã nhận đồ, chưa hoàn tiền" on and chip Tất cả.
21. Export: "Chọn cả N đơn theo bộ lọc" is not offered while a tag is on (the export has no such filter), as #1744 did
    for its chip.
22. "Chọn ngày" on the web (DateRangeField) is unchanged.

## Out of scope

"Chưa soạn đồ" and "Còn thu tiền" tags; times on order rows; multi-choice Tình trạng; the old (non-v2) orders screens;
the export filter for the new tags.

## API and data

- New optional query param `isReadyToDeliver=true|false` on `GET /api/orders` (`ordersQuerySchema`,
  `simplifiedOrders.findManyLightweight`). No new field, no change to existing fields, no migration.
- Auth and scope unchanged (`orders.view`; merchant / outlet scope applied as before).

## Acceptance

- [x] Each behavior line has a test, a command, or a UI check named in `plan.md`
- [x] iOS and Android called out (UI only; the API shape change is one optional param they send)
- [x] New user-facing strings listed for every language each platform ships
- [x] Cancelled orders, Vietnam civil days, and role limits still hold where they apply
