# Spec — Tìm bằng hình theo chi nhánh

Issue: #1825 · Status: accepted · Intent: ./intent.md

Ví dụ: sản phẩm P6 có dòng A (kho 0, không hiện) và dòng B (kho 5, hiện). P7 có A (kho 3, đang thuê 1, hiện) và B (kho 5, đang thuê 2, hiện), `totalStock` 8.

## Behavior

1. Vai trò chi nhánh (có `userScope.outletId`): kết quả chỉ gồm sản phẩm có dòng ở chi nhánh đó với `isListed !== false`. P6 không hiện cho nhân viên A, hiện cho nhân viên B.
2. Cùng vai trò: `stock`, `renting`, `available` là của dòng chi nhánh (P7 cho A: stock 3, renting 1, available 2); `outletStock` chỉ có dòng chi nhánh đó; `totalStock` giữ nguyên (8).
3. Shop chỉ có một chi nhánh đang mở: không lọc, không thu hẹp (như `GET /api/products`).
4. MERCHANT và ADMIN: kết quả như hôm nay (mọi chi nhánh, số cộng cả shop).
5. Dòng chưa có cột `isListed` (undefined) đọc là hiện.
6. Cache vector hit không đổi; hai nhân viên hai chi nhánh dùng chung một ảnh vẫn mỗi người một danh sách.

## Out of scope

Chủ shop gửi `outletId`; app; tìm ảnh công khai (`/api/public/{tenantKey}/search-by-image`, đã có luật riêng).

## Acceptance

- [ ] Mỗi dòng có test trong `tests/api/image-search-scope.test.ts` (mục e), cả hai múi giờ
- [ ] Các test cũ của file vẫn xanh
- [ ] LOG.md có dòng
