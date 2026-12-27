# Plan

Issue: #1825 · Status: accepted · Spec: ./spec.md · Skill: bug-fix-tdd, api-compat-review

1. Test đỏ (mục e trong `tests/api/image-search-scope.test.ts`, thêm mock `prisma.outlet.count`), commit riêng.
2. `apps/api/lib/image-search-branch.ts`: hàm thuần `scopeProductToBranch(product, outletId)` → sản phẩm thu hẹp hoặc null.
3. Route: với `userScope.outletId` và shop ≥ 2 chi nhánh mở, dùng hàm trên; còn lại giữ nguyên.
4. `.agent/api-changes/LOG.md`.
5. Verify: Jest hai múi giờ (`image-search-scope`, `image-search-timeout`, `no-raw-server-errors`), e2e API nếu rẻ.
