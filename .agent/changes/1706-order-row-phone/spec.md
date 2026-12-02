# Spec #1706

## Dữ liệu
`Merchant.settings.orders.showFullPhone: boolean`. Thiếu hoặc khác `true` = `false` (che). Ghi giữ mọi khoá khác (kể cả `orders.allowPastDates`).

## API (`/api/settings/orders`, cùng route #1698)
- `GET`: mọi vai trò của shop. `data: { allowPastDates, showFullPhone }`.
- `PUT`: chỉ `MERCHANT` (khác `403 INSUFFICIENT_PERMISSIONS`). Body có `allowPastDates` và/hoặc `showFullPhone` (boolean). Thiếu cả hai, sai kiểu, khoá lạ = `400 VALIDATION_ERROR`. Chỉ ghi khoá có trong body. Trả `data` như GET.
- Body cũ `{ allowPastDates }` (iOS/Android/web trên `main-real`) vẫn hợp lệ và không đụng `showFullPhone`.

| Cột `settings` trước | Body PUT | Cột sau | `GET data` |
|---|---|---|---|
| `null` | | | `{ allowPastDates: false, showFullPhone: false }` |
| `{ orders: { allowPastDates: true } }` | `{ showFullPhone: true }` | `{ orders: { allowPastDates: true, showFullPhone: true } }` | `{ true, true }` |
| `{ orders: { showFullPhone: true } }` | `{ allowPastDates: false }` (app cũ) | `{ orders: { showFullPhone: true, allowPastDates: false } }` | `{ false, true }` |
| bất kỳ | `{}` / `{ showFullPhone: "yes" }` / `{ showFullPhone: true, x: 1 }` | không ghi | `400` |

## App (iOS chuẩn, rồi Android)
- Dòng đơn có tên khách (Việc cần làm, Tất cả đơn, Đơn bán, tìm kiếm, Chưa lấy đồ, đơn của một sản phẩm, danh sách trễ hạn): sau tên, cùng dòng, số điện thoại chữ nhỏ màu xám (màu dòng `#code`).
  - Tắt (mặc định, chưa đọc được cài đặt, đọc lỗi): `09xxxx099` (hàm che có sẵn). Bật: số đầy đủ như đã lưu.
  - Không có số (rỗng/khoảng trắng): không hiện gì, dòng như hôm nay.
  - Tên dài: tên bị cắt `…`, số luôn hiện đủ; nhãn trạng thái bên phải giữ nguyên.
  - Dòng đơn trong trang một khách (hiện tên món thay cho tên khách): không thêm số.
- Đọc cài đặt cùng lần `GET /api/settings/orders` đang có (#1698); đổi công tắc thì danh sách vẽ lại khi quay về.
- Cài đặt › Đơn hàng: công tắc thứ ba "Hiện đủ số điện thoại ở danh sách đơn", mô tả "Tắt: số được che, ví dụ 09xxxx099. Chi tiết đơn vẫn hiện số đầy đủ." Chủ shop đổi; người khác thấy mờ. Lưu lạc quan, lỗi thì trả lại như hai công tắc kia.
- Chữ mới đủ mọi ngôn ngữ app đang có. Không tăng version.

## Không làm
Xem `intent.md`.
