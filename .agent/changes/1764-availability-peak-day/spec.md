# Spec

`effectivelyAvailable`, `available` và `totalAvailableStock` của một lịch thuê bằng kho trừ số cái bị giữ vào ngày đông nhất trong lịch. Ngày giao và ngày trả đều tính.

Không cộng số lượng mọi đơn chỉ cần đụng một ngày trong lịch. Kiểm tra đúng một ngày giữ nguyên, vì ngày đó vừa là tổng vừa là ngày đông nhất.

Áp dụng cho:

- `GET /api/products/[id]/availability`
- `POST /api/products/batch-availability` (đơn thuê)
- `POST /api/products/other-outlets-availability` (đơn thuê)

Đơn bán vẫn trừ tổng các dòng bán đang mở. Tên field không đổi.
