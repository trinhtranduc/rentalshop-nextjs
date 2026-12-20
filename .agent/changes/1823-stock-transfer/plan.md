# Plan — Chuyển kho nhiều sản phẩm (web)

Issue: #1823 · Status: accepted · Spec: ./spec.md

Skills: `api-route-standard`, `api-compat-review`, `i18n-keys`, `verify-change`.

1. Impact review (route mới, additive) trong issue; hàng mới trong `.agent/api-changes/LOG.md`.
2. Test trước: `tests/stock-transfer.test.ts` cho planner theo ví dụ 1–6 (đỏ), rồi `apps/api/lib/stock-transfer.ts`.
3. Route `apps/api/app/api/products/stock-transfer/route.ts` + zod trong `packages/validation`; ghi một `prisma.$transaction` với điều kiện `stock - renting >= q` trong câu ghi (`updateMany` kiểm số dòng).
4. Client API: `productsApi.transferStock` trong `packages/utils`; kiểu trong `packages/types`.
5. Web: `apps/client/app/products/list/transfer-model.ts` (thuần, có test) + `TransferDialog.tsx`; nút Sửa trong `SelectionBar` (`parts.tsx`) và nối trong `page.tsx`. Chiều rộng hộp 640px (memory: web dialog widths).
6. Lịch sử: câu "Chuyển kho" trong `GET /api/products/[id]/changes`.
7. i18n 12 ngôn ngữ (products + errors).
8. Verify: Jest hai múi giờ, e2e API (`scripts/e2e/business-e2e.sh`, thêm BF-XFER-01..), Chrome có đầu, `next lint`/build client.
9. Sau khi #1821 (sản phẩm con) vào dev: hộp liệt kê từng loại; test lại.

## Decision log

- 2026-12-19: hộp mở bằng nút Sửa trên thanh chọn (owner), tên hộp "Chuyển kho". Chi nhánh nhận tự hiện (mặc định, owner chưa phản đối).
