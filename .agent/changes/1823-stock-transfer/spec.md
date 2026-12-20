# Spec — Chuyển kho nhiều sản phẩm (web)

Issue: #1823 · Status: accepted · Intent: ./intent.md

## Ví dụ số (đã dùng để viết luật)

Shop có chi nhánh A (Quận 1) và B (Thủ Đức). "Áo dài đỏ": A stock 10, renting 3 (chuyển được tối đa 7); B stock 2, renting 0. "Vest đen": A stock 4, renting 0; B chưa có dòng kho.

| # | Chuyển A → B | Kết quả |
|---|---|---|
| 1 | Áo dài đỏ 5 | A: stock 5, renting 3, available 2. B: stock 7, available 7. Một dòng lịch sử |
| 2 | Áo dài đỏ 8 (hơn 7) | Từ chối `STOCK_TRANSFER_INSUFFICIENT`, **không gì đổi** |
| 3 | Áo dài đỏ 2 + Vest đen 4 cùng lần | Cả hai thành công; B tạo dòng Vest đen stock 4, available 4, hiện ở B |
| 4 | Áo dài đỏ 2 + Vest đen 5 (Vest chỉ có 4) | Từ chối cả lần: Áo dài đỏ cũng không đổi |
| 5 | Vest đen 4 rồi A còn 0 | A stock 0 (dòng giữ lại), vẫn hiện ở A |
| 6 | A → A | Từ chối `STOCK_TRANSFER_SAME_OUTLET` |

## Behavior

1. `POST /api/products/stock-transfer` body `{ fromOutletId, toOutletId, items: [{ productId, quantity }] }`, id ngoài là số (`publicId`). Chỉ `MERCHANT` và `ADMIN`; vai trò khác 403.
2. Hai chi nhánh phải khác nhau, cùng thuộc shop của người gọi (ADMIN: shop của sản phẩm); `items` 1..200 dòng, `quantity` nguyên ≥ 1, không trùng `productId`. Sai thì `STOCK_TRANSFER_INVALID` / `STOCK_TRANSFER_SAME_OUTLET`.
3. Mỗi sản phẩm thuộc shop, chưa xoá. Chi nhánh gửi phải có dòng kho với `stock - renting >= quantity`; không thì `STOCK_TRANSFER_INSUFFICIENT` (kèm tên sản phẩm và số chuyển được trong `data`).
4. Cả lần là một giao dịch: một dòng lỗi thì không dòng nào đổi. Hai lần bấm đồng thời không làm kho âm (kiểm điều kiện trong chính câu ghi).
5. Ghi: gửi `stock -= q`, `available = max(0, stock - renting)`; nhận `stock += q`, `available = max(0, stock - renting)`, tạo dòng nếu chưa có, `isListed = true`. `renting` không đổi. Tổng kho các chi nhánh không đổi.
6. Mỗi sản phẩm một dòng `AuditLog` (`entityType: 'Product'`, `action: 'STOCK_TRANSFER'`, `details` JSON: từ, đến, số lượng, trước và sau của cả hai chi nhánh); hiện trong lịch sử thay đổi của sản phẩm bằng câu "Chuyển kho từ A sang B: N".
7. Không đổi đơn hàng, giá, mã vạch, hay sản phẩm khác. Lịch còn trống tính lại từ kho mới.
8. Web: thanh chọn của danh sách sản phẩm có nút **Sửa** khi người dùng là chủ shop/ADMIN và shop có ≥ 2 chi nhánh; bấm mở hộp **Chuyển kho**.
9. Hộp: chọn chi nhánh gửi và nhận (khác nhau); bảng các sản phẩm đã chọn: tên, "Chuyển được" ở chi nhánh gửi (stock − renting), ô số lượng (trống = không chuyển, ≤ chuyển được); nút **Chuyển** tắt khi chưa có dòng hợp lệ; hiện tổng "N sản phẩm, M cái". Đổi chi nhánh gửi thì tính lại "Chuyển được" và xoá số vượt.
10. Thành công: toast, đóng hộp, danh sách tải lại, giữ chọn trống. Lỗi API: câu từ danh mục lỗi (`translateError`), hộp ở lại, số đã nhập giữ nguyên.
11. Chọn quá 200 sản phẩm: nút Sửa báo "chọn tối đa 200 sản phẩm".
12. Chuỗi mới vào `locales/{vi,en,de,es,fr,id,ja,ko,ru,th,zh,zh-TW}` (products + errors); mã lỗi mới có trong `errors.json` cả 12.

## Out of scope

iOS, Android (không có màn này), phiếu chuyển / duyệt / "đang chuyển", chuyển giữa hai shop, xuất Excel của lần chuyển, sản phẩm con (xem intent).

## API and data

Không migration. Route mới `apps/api/app/api/products/stock-transfer/route.ts` (`withManagementAuth`-loại wrapper cho MERCHANT/ADMIN, zod, `ResponseBuilder`, `handleApiError`). Pure planner `apps/api/lib/stock-transfer.ts` (kiểm và tính hai dòng kho) dùng chung `availableStock`. Response `{ transferred: n, items: [{ productId, from: {stock, available}, to: {stock, available} }] }`.

## Acceptance

- [ ] Mỗi ví dụ 1–6 có test (planner + route), cả `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh`
- [ ] e2e API thật: chuyển, vượt số, cùng lần nhiều sản phẩm, vai trò chi nhánh bị chặn
- [ ] Web: Chrome có đầu: chọn 3 sản phẩm, Sửa, Chuyển, kiểm tồn kho hai chi nhánh và lịch sử
- [ ] 12 ngôn ngữ cho chuỗi và mã lỗi; `locales-complete`, `locales-valid-json` xanh
- [ ] Không đổi iOS/Android (route mới, app cũ không gọi); dòng trong `.agent/api-changes/LOG.md`
