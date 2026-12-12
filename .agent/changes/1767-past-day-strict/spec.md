# Spec #1767: ngày giao quá khứ bị chặn ở API cho mọi client, cả khi sửa đơn

Issue: #1767 · Status: accepted · Intent: ./intent.md

Ví dụ: hôm nay = **12/12/2026** giờ Việt Nam (UTC+7), "bây giờ" = 12/12 10:00 VN = 12/12 03:00Z.
"Tắt" = `Merchant.settings.orders.allowPastDates` khác `true` (thiếu khoá, thiếu `orders`, `false`, sai kiểu).
Một ngày là ngày VN của `pickupPlanAt` (`toAvailabilityCivilDateKey`); `YYYY-MM-DD` được đọc như ngày đó.

## API: tạo đơn `POST /api/orders`

| # | Cài đặt | Client | Đơn | Ngày giao gửi lên | Kết quả |
|---|---|---|---|---|---|
| 1 | tắt | không header capability (app cũ, gọi tay) | RENT | 11/12 10:00 VN (`11/12T03:00Z`) | `400 PICKUP_DATE_IN_PAST`, không lưu đơn |
| 2 | tắt | có `no-past-orders` | RENT | 11/12 10:00 VN | `400 PICKUP_DATE_IN_PAST` (như #1684) |
| 3 | tắt | header chỉ có capability khác (`installments,block-pricing,branch-listing`) | RENT | 11/12 | `400 PICKUP_DATE_IN_PAST` |
| 4 | tắt | bất kỳ | RENT | 11/12 23:30 VN (`11/12T16:30Z`) | `400` (vẫn là hôm qua theo VN) |
| 5 | tắt | bất kỳ | RENT | 12/12 00:10 VN (`11/12T17:10Z`, ngày UTC còn là 11/12) | tạo được (hôm nay theo VN) |
| 6 | tắt | bất kỳ | RENT | `12/12T00:00Z` (nửa đêm UTC = 07:00 VN hôm nay) | tạo được |
| 7 | tắt | bất kỳ | RENT | `11/12T00:00Z` (nửa đêm UTC = 07:00 VN hôm qua) | `400` |
| 8 | tắt | bất kỳ | RENT | hôm nay 08:00 VN khi bây giờ là 15:00 VN (giờ đã qua) | tạo được |
| 9 | tắt | bất kỳ | RENT | giao và trả cùng hôm nay | tạo được |
| 10 | tắt | bất kỳ | RENT | 13/12 | tạo được |
| 11 | tắt | bất kỳ | SALE | (không có / quá khứ) | tạo được, không xét ngày |
| 12 | bật | không header | RENT | 05/12 | tạo được |
| 13 | `settings` có khoá khác nhưng không có `orders` | không header | RENT | 11/12 | `400` |

Settings chỉ được đọc (`select: { settings: true }`) khi đơn sẽ bị chặn; ngày hôm nay / tương lai / đơn bán không thêm truy vấn.

## API: sửa đơn `PUT /api/orders/[orderId]`

Đơn A: RENT, `RESERVED`, giao 05/12 10:00 VN (`05/12T03:00Z`), trả 08/12. Đơn B: RENT, giao 14/12, trả 16/12.

| # | Cài đặt | Đơn | Body | Kết quả |
|---|---|---|---|---|
| 14 | tắt | A | không có `pickupPlanAt` (ghi chú, món, `returnPlanAt` 14/12) | `200` |
| 15 | tắt | A | `pickupPlanAt` = 05/12 00:00 VN (`04/12T17:00Z`, iOS ghi lại đầu ngày) | `200` (cùng ngày VN, không đổi) |
| 16 | tắt | A | `pickupPlanAt` = 05/12 10:00 VN (y như cũ) hoặc `"2026-12-05"` | `200` |
| 17 | tắt | A | `pickupPlanAt` = 06/12 | `400 PICKUP_DATE_IN_PAST`, không ghi gì |
| 18 | tắt | A | `pickupPlanAt` = 12/12 (hôm nay, kể cả 12/12 00:10 VN) | `200` |
| 19 | tắt | A | `pickupPlanAt` = 13/12 | `200` |
| 20 | tắt | B | `pickupPlanAt` = 11/12 23:30 VN (`11/12T16:30Z`) | `400` |
| 21 | tắt | B | `pickupPlanAt` = 12/12 00:10 VN (`11/12T17:10Z`) | `200` |
| 22 | tắt | A | Gia hạn `{ returnPlanAt, rentalDuration, totalAmount }` | `200`, không đọc settings |
| 23 | tắt | A | `{ status: 'PICKUPED' }` (Giao đồ) | `200` |
| 24 | tắt | đơn SALE | `pickupPlanAt` = 06/12 | `200`, không xét |
| 25 | bật | A | `pickupPlanAt` = 06/12 | `200` |
| 26 | tắt | A | `pickupPlanAt: null` | không coi là quá khứ (route xử lý như trước) |

Kiểm tra chạy sau phân quyền và phạm vi (403 giữ nguyên thứ tự), sau `normalizeLegacyPlanDays` (#577), trước mọi ghi
(huỷ, loyalty, cập nhật). `PATCH /api/orders/[orderId]/status` không đổi.

## Web (`apps/client`)

27. Tạo đơn, cài đặt tắt: lịch tắt mọi ngày trước hôm nay (như #1684). Bật: không giới hạn.
28. Sửa đơn A, cài đặt tắt: lịch mở với 05/12 → 08/12; 05/12 bấm được; 06/12–11/12 bị tắt; từ 12/12 bấm được.
    Áp dụng mà không đổi ngày: được. `checkDays('2026-12-06', …, min '2026-12-12', keep '2026-12-05')` = `past`;
    với `2026-12-05` = không lỗi. `firstMissing` không báo `days` cho đơn A giữ nguyên ngày.
29. Sửa đơn B, cài đặt tắt: ngày trước hôm nay bị tắt (ngày giao cũ ở tương lai nên không có ngày giữ thêm).
30. Sửa đơn, cài đặt bật: không giới hạn (như trước #1767).
31. Màn sửa đơn đọc `GET /api/settings/orders` (trước đây chỉ màn tạo đọc). Chưa đọc xong = tắt.
32. API trả `PICKUP_DATE_IN_PAST` khi lưu: hiện câu `errors.PICKUP_DATE_IN_PAST` đã có (xử lý lỗi chung).

## iOS (chuẩn) và Android

33. Tạo đơn: không đổi (#1685 / #1698).
34. Sửa đơn thuê, cài đặt tắt: ngày đầu của lịch = ngày giao cũ của đơn nếu nó trước hôm nay, không thì hôm nay; các ngày
    giữa ngày giao cũ và hôm nay hiện mờ và không bấm được; từ hôm nay bấm được. Bật, hoặc đơn bán: lùi một năm như trước.
35. Ngày VN, không theo múi giờ điện thoại: điện thoại ở Tokyo / Los Angeles / UTC cho cùng kết quả.
36. Lưu bị từ chối: hiện câu `PICKUP_DATE_IN_PAST` đã có (iOS `Localizable.strings`, Android `ApiErrorMessages.kt`).
37. Giỏ nháp tạo mới có ngày đã qua vẫn hỏi lại ngày như #1685; giỏ sửa đơn không bao giờ bị xoá ngày.

## Không làm

`PATCH /status`; route admin (`/api/merchants/[id]/orders`, import, sync-standalone); đặt online (`booking-requests`) và lịch
tồn kho công khai; ngày trả (chỉ ngày giao bị xét); mã lỗi / field / migration mới; câu dịch mới; chặn theo phiên bản app.

## Acceptance

- [x] Mỗi dòng có test / lệnh / kiểm tra UI trong `plan.md`
- [x] iOS và Android: quy tắc nghiệp vụ đổi, có ghi
- [x] Không chữ mới cho người dùng (dùng lại `PICKUP_DATE_IN_PAST`, `editor.days.past`)
- [x] Ngày VN; đơn bán không xét
