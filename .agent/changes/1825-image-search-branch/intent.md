# Intent — Tìm bằng hình chỉ hiện sản phẩm của chi nhánh mình

Issue: #1825 · Status: accepted · Owner 19/12: "user ở chi nhánh A nhưng scan tìm sp bằng hình lại thấy bên B … fix giúp tôi"

## Problem

`POST /api/products/searchByImage` lọc chi nhánh bằng "có dòng kho ở chi nhánh", mà mọi sản phẩm đều có dòng (0 cái, không hiện) ở mọi chi nhánh. Nhân viên A thấy hàng chỉ bán ở B; `stock` / `renting` / `available` cộng cả shop; `outletStock` lộ dòng chi nhánh khác.

## Outcome

Vai trò chi nhánh chỉ thấy sản phẩm chi nhánh mình **hiện**, với số và dòng kho của chi nhánh mình. Chủ shop, ADMIN, và shop một chi nhánh: không đổi.

## Constraints

- Không bỏ, đổi tên, đổi kiểu trường nào (api-compat-review); chỉ bớt sản phẩm và đổi giá trị 3 số theo chi nhánh, cùng nghĩa với `GET /api/products`.
- Cache của kết quả vector vẫn không phụ thuộc chi nhánh; lọc làm sau cache.
- Không đổi app.

## Open

Chủ shop trên app: `outletId` chi nhánh đang dùng (như danh sách #1601): cần app gửi, để riêng.
