# Intent

Issue: #1795 · Status: in-progress · Created: 2026-12-16

Giỏ hàng iOS báo "Hết 06/01/27" cho BOT-023 (kho 10, lịch 01/01–08/01/27, số lượng 1) trong khi Lịch trống báo 06/01 còn 2.
Đơn #247435 có 2 dòng cùng sản phẩm (1 + 1); `POST /api/products/batch-availability` đếm nó 2 × 2 = 4.

Nhãn và `conflicts` phải đếm mỗi đơn một lần cho mỗi sản phẩm: ngày đông nhất giữ 9 nên còn 1.

## Decision log

- 2026-12-16 — Sửa vào `dev` trước (nhánh `fix/1795-…`); hotfix lên `main-real` chỉ khi owner yêu cầu. (Claude)
