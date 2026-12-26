# Plan

Issue: #1827 · Status: accepted · Spec: ./spec.md

1. `apps/client/app/products/page.tsx`: bỏ In tem, Xuất Excel, Nhập khỏi hàng nút; thêm vào menu ⋯ (link In tem, link Nhập); nút ⋯ hiện cho mọi vai trò (In tem).
2. `tests/web-products-header-menu.test.ts`: kiểm các điểm 1–4 trên mã nguồn (cùng kiểu các test wiring khác).
3. Verify: Jest hai múi giờ, `next lint`, Chrome có đầu (chủ shop, nhân viên chi nhánh).
