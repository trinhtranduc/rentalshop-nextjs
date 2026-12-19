# Intent — Chuyển kho nhiều sản phẩm giữa các chi nhánh (web)

Issue: #1823 · Status: accepted · Owner ask 19/12: "cho nhiều sản phẩm cùng lúc để chuyển kho … chỉ có web thôi, khi chọn nhiều sản phẩm thì bấm Sửa sẽ cho chuyển kho"

## Problem

Chủ shop nhiều chi nhánh phải chuyển hàng giữa chi nhánh bằng hai lần sửa tay trên từng sản phẩm (giảm ở chi nhánh gửi, tăng ở chi nhánh nhận). Chậm, dễ sai, và không có dấu vết nào nối hai lần sửa thành một lần chuyển.

## Outcome (verifiable)

Trong danh sách sản phẩm trên web, chọn nhiều sản phẩm, bấm **Sửa** trên thanh chọn: hộp **Chuyển kho** (chi nhánh gửi, chi nhánh nhận, số lượng từng sản phẩm). Bấm Chuyển: tồn kho hai chi nhánh đổi đúng, một lần, tất cả hoặc không gì; mỗi sản phẩm có một dòng lịch sử "Chuyển từ A sang B".

## Users and systems

- Chủ shop (`MERCHANT`) và `ADMIN`, shop có từ 2 chi nhánh. Vai trò chi nhánh không thấy nút.
- `apps/client` (web) + một route mới `apps/api`. Không đổi iOS, Android, không migration.

## Constraints

- Không chuyển quá phần còn lại sau khi trừ đồ đang cho thuê (cùng tinh thần #1788).
- Chi nhánh nhận tự "Hiện ở chi nhánh" (#1341) để hàng không biến khỏi danh sách bán.
- Route mới thuần additive; app cài sẵn không gọi (`api-compat-review`).
- Đơn giản: không duyệt hai bước, không phiếu chuyển, không trạng thái "đang chuyển".

## Open questions

- Sản phẩm con (#1305, PR #1821 chưa merge): dòng chính chọn thì chuyển từng loại thế nào. Mặc định: hộp liệt kê từng loại như một dòng. Làm sau khi #1821 vào dev.
