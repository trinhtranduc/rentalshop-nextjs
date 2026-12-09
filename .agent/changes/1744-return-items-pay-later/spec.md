# Spec — #1744 Nhận đồ trước, trả tiền sau

Status: in-progress

## Data

S1. `Order.itemsReceivedAt DateTime?`, `Order.itemsReceivedByName String?`, `Order.itemsComplete Boolean?` (null until received).

## API

S2. `PUT /api/orders/{id}` with `itemsReceived: true` on a PICKUPED rental sets `itemsReceivedAt` = now,
    `itemsReceivedByName` = caller's name, `itemsComplete` = body `itemsComplete` (default true). `returnNotes` and
    `damageFee` in the same body are saved as today. Status and `returnedAt` do not change.
S3. `itemsReceived: true` with `itemsComplete: false` and an empty `returnNotes` (sent or stored) → 400 `RETURN_NOTE_REQUIRED`.
S4. `itemsReceived: true` on an order that is not a PICKUPED rental → 400 `INVALID_ORDER_STATUS`.
S5. `itemsReceived: false` clears the three columns (undo). Sending neither key changes nothing (old apps).
S6. The three fields are in GET /api/orders/{id}, the PUT answer, GET /api/orders rows and outlet-operations rows
    (dates as ISO strings, null when not received).
S7. `GET /api/orders?itemsReceived=true` lists orders with `itemsReceivedAt` set; `false` those without.
S8. `GET /api/analytics/outlet-operations` with capability `items-received`: `overdueReturns`, `returnsToday`,
    `returnsSoon`, `tomorrowReturns` exclude received orders, and a new `itemsReceived` { count, orders } lists PICKUPED
    rentals with `itemsReceivedAt` (oldest receive first). Without the capability the answer is as today.
S9. PICKUPED → RETURNED after a receive works as today; `returnedAt` = settle time; the received columns stay.

## iOS

S10. Return sheet ("Nhận trả đồ"): tick "Đã nhận đủ đồ" (on), note field (placeholder "Ghi chú (không bắt buộc)" /
     "Thiếu gì? (bắt buộc)"), red hint when off and empty, button "Nhận đồ, trả sau" above Huỷ | Trả khách, disabled
     while the tick is off and the note is empty.
S11. On a received order the sheet shows a green line "✓ Đã nhận đồ · <name> · <day time>" + "Đủ đồ · note" instead of
     the tick and note, and no "Nhận đồ, trả sau".
S12. Detail of a received order: step 3 label "Đã nhận đồ" with the receive day and time; an orange row
     "Đã nhận đồ · chờ trả tiền" under the status box; no late banner; bottom primary "Trả tiền"; ⋯ sheet without Huỷ đơn;
     "Khi nhận trả" money row reads "Khi trả tiền".
S13. Việc cần làm: group "Đã nhận đồ · chờ trả tiền · N" after Trễ hạn; rows show "Đủ đồ"/"Thiếu đồ · note" and a
     "Trả tiền" button; such orders are not in Trễ hạn / Hôm nay / Ngày mai.
S14. Tất cả đơn: chip "Đã nhận đồ" (`itemsReceived=true`).
S15. Order rows and detail: a received order is never shown as late.
S16. Quick buttons Đặt lại / Chia sẻ / Ghi chú without a border.

## Out of scope

Freeing stock at receive time; photos at receive time; reports by receive day; Android and web land in the same PR
after the owner checks the iOS screenshots.
