# Spec #1698

## Dữ liệu
`Merchant.settings.orders = { allowPastDates: boolean }`. Thiếu khoá = `false`. Các khoá khác của `settings` (payment, blockPricing, ...) giữ nguyên khi ghi.

## API
- `GET /api/settings/orders`: mọi vai trò của shop đã đăng nhập. `data: { allowPastDates: boolean }`. Code `ORDER_SETTINGS_SUCCESS`.
- `PUT /api/settings/orders`: chỉ `MERCHANT` (vai trò khác `403 INSUFFICIENT_PERMISSIONS`, không ghi). Body `{ allowPastDates: boolean }`; sai kiểu hoặc thiếu = `400 VALIDATION_ERROR`. Trả `data` như GET, code `ORDER_SETTINGS_UPDATED`. Giữ các khoá khác của `settings`.
- `POST /api/orders`: `rejectsPastPickup` chỉ từ chối khi shop **không** bật `allowPastDates`. Shop bật: đơn thuê ở ngày quá khứ tạo được cho mọi client. Shop tắt: như #1684 (client có `no-past-orders` bị `400 PICKUP_DATE_IN_PAST`, app cũ vẫn tạo được).
- Đơn bán, sửa đơn: không đổi.

## Ví dụ (hôm nay = 29/11/2026)

| Shop | Client | Ngày lấy hàng | Kết quả |
|---|---|---|---|
| tắt (mặc định) | web / app mới | 20/11 | `400 PICKUP_DATE_IN_PAST` |
| tắt | app cũ (không capability) | 20/11 | tạo được như cũ |
| bật | web / app mới | 20/11 | tạo được |
| bật | web / app mới | 29/11 | tạo được |
| bật | web / app mới, đơn bán | không có ngày | không đổi |
| bất kỳ | MERCHANT `PUT` bật | | `200`, `GET` trả `true` |
| bất kỳ | OUTLET_ADMIN / STAFF `PUT` | | `403`, không ghi |

## Web (`apps/client`)
- Cài đặt tách lại: tab mới `orders` ("Đơn hàng", chủ shop, nhóm Cửa hàng, sau "Chi nhánh") chứa "Cho đặt trùng lịch" (chuyển từ Thông tin cửa hàng, giữ nguyên dữ liệu/API/quyền) và "Cho chọn ngày quá khứ khi tạo đơn" (mới).
- "Nhận đặt online" chuyển sang tab `public-page`, đổi tên tab thành "Trang công khai & đặt online". "Thông tin cửa hàng" còn tên, địa chỉ, tiền tệ... (các trường shop hiện có). `?tab=merchant` vẫn mở "Thông tin cửa hàng".
- Mô tả công tắc mới: "Mặc định tắt: tạo đơn thuê mới chỉ cho chọn từ hôm nay. Bật để nhập lại các đơn đã xảy ra (ví dụ nhập hàng). Không đổi gì với đơn bán và với sửa đơn."
- Màn tạo đơn: đọc `GET /api/settings/orders`; bật thì `minDay` bỏ (như khi sửa đơn), tắt thì như #1684. Chưa tải xong: coi như tắt.
- Không lịch minh hoạ trong màn cài đặt.

## Mobile (iOS chuẩn, rồi Android)
- Đọc `GET /api/settings/orders` khi mở màn tạo đơn (hoặc cùng chỗ nạp cài đặt shop); bật thì lịch không tắt ngày quá khứ, và không chặn ở bước kiểm tra ngày; tắt/không đọc được = như #1687.
- Cài đặt: nhóm ĐƠN HÀNG hiện một dòng "Đơn hàng" mở màn "Đơn hàng" có hai công tắc: "Cho đặt trùng lịch" (dùng API cũ) và "Cho chọn ngày quá khứ" (mới). Chủ shop đổi được; người khác thấy công tắc mờ.
- Không tăng version (chủ shop tự làm).

## i18n
`ORDER_SETTINGS_SUCCESS`, `ORDER_SETTINGS_UPDATED` (`errors.json` mọi ngôn ngữ, `response-builder.ts`). Chữ mới của web (`settings.json`) và của app (iOS `Localizable.strings`, Android `strings.xml`) đủ ngôn ngữ đang có.

## Không làm
Xem `intent.md`.
