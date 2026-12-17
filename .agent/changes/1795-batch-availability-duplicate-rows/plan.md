# Plan

Status: in-progress

1. Test đỏ trước: `tests/api/batch-availability-multi-row.test.ts` (đã commit, 4 ca đỏ).
2. Sửa `conflictsByProduct` trong `apps/api/app/api/products/batch-availability/route.ts` (dedupe theo đơn + sản phẩm).
3. E2E API thật `tests/e2e/business/availability-multi-row.e2e.test.js` (BF-AV-08..10), đỏ khi bỏ bản sửa, xanh khi có.
4. Dòng LOG `.agent/api-changes/LOG.md`; một dòng trong AGENTS.md "Things agents get wrong".

Verify: `cd tests && TZ=UTC yarn test api/batch-availability-multi-row` và `TZ=Asia/Ho_Chi_Minh`; `scripts/e2e/business-e2e.sh -- availability`; Jest toàn bộ hai múi giờ không thêm suite đỏ.
