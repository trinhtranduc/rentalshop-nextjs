# Sản phẩm con: nhiều loại trong một sản phẩm

Issue: #1305 · Author: Claude (owner chốt 15/12) · Status: accepted · Created: 2026-10-28 · Viết lại: 2026-12-15

## Problem

Tiệm cho thuê áo dài, váy, vest có một mẫu nhiều size. Hiện mỗi size phải tạo một sản phẩm rời
("Áo dài đỏ S", "Áo dài đỏ M"…): danh sách dài, nhập giá, cọc, ảnh lặp lại, khó thấy mẫu nào còn
size nào vào ngày khách cần. Owner hỏi 15/12: "cho tôi nhiều sản phẩm con của sản phẩm chính được không?".

## Proposed outcome

- Một **sản phẩm chính** có nhiều **loại** (sản phẩm con), ví dụ S, M, L.
- Mỗi loại có số lượng theo chi nhánh, mã vạch, lịch trống và đơn riêng.
- Giá, cọc, ảnh, danh mục, mô tả nhập một lần ở sản phẩm chính.
- Loại nào khác giá thì bật "Giá riêng". Cọc luôn dùng chung.
- Tạo đơn: bấm + ở sản phẩm chính rồi chọn loại. Quét mã vạch của một loại thì thêm thẳng loại đó.
- Dòng đơn, bill, ảnh chia sẻ ghi "Áo dài cưới đỏ · S".
- Sản phẩm đang có thêm được loại bất cứ lúc nào. Loại đầu tiên giữ số lượng, mã vạch và đơn cũ.
- Trang shop công khai hiện 1 sản phẩm, khách chọn size.
- Sản phẩm không có loại và mọi app đã cài chạy như hôm nay.

Mockup: tab "★ Sản phẩm con" trong https://claude.ai/artifact/9b56KwErJWiGpiyFEfyEY4 (file `sanphamcon.html`).

## Affected users and systems

- Vai trò: `MERCHANT`, `OUTLET_ADMIN`, `OUTLET_INVENTORY` tạo/sửa loại. `OUTLET_STAFF` chỉ chọn loại khi tạo đơn.
- Apps: `api`, `client` (web + trang shop công khai), iOS, Android. `admin` không đổi.
- Dữ liệu: `Product`, bảng mới `ProductGroup`. Qdrant (tìm bằng ảnh).

## Constraints

- App đã cài không ép cập nhật được: mỗi loại phải là một sản phẩm bình thường với app cũ.
  App cũ không bao giờ thấy "sản phẩm chính" như một sản phẩm.
- Chỉ thêm (additive): không đổi nghĩa field app cũ đọc, không xoá/đổi kiểu cột.
- Migration chỉ thêm. Code cũ chạy được trên schema mới. File migration mới cần owner cho phép trước PR.
- Ngày theo ngày dân sự Việt Nam. Luật #1788 (không giảm số lượng dưới số đang thuê) áp cho từng loại.
- iOS là chuẩn, Android theo.
- Làm sau #1762 (Sửa đơn đang thuê).

## Open questions

Không còn. (Giới hạn gói đã chốt 16/12, xem nhật ký quyết định.)

## Decision log

- 2026-10-28 — Bản nháp đầu (bảng `ProductVariant` + `VariantStock`, `variantId` trên dòng đơn,
  nhánh `docs/1305-product-variant-spec`). Owner chưa chốt, chưa có code.
- 2026-12-15 — Bỏ bản nháp đó. Mỗi loại là một dòng `Product` gắn `groupId`. Lý do: tồn kho, còn trống,
  trùng lịch, đơn, bill, báo cáo, mã vạch đều đã theo `productId`, nên chạy đúng cho từng loại mà không sửa.
  App cũ thấy mỗi loại là một sản phẩm và không tạo được dòng đơn "chưa chọn loại". (Claude, theo câu trả lời của owner)
- 2026-12-15 — Cọc dùng chung; giá chung, có "Giá riêng" từng loại. (owner)
- 2026-12-15 — Không có ảnh riêng từng loại. (owner)
- 2026-12-15 — Trang shop công khai làm luôn đợt này. (owner)
- 2026-12-15 — Thêm loại cho sản phẩm đang có bất cứ lúc nào; loại đầu tiên giữ số lượng, mã vạch, đơn cũ (cách A). (owner)
- 2026-12-15 — Nút "Gộp" các sản phẩm đã tạo rời: để sau, issue riêng. (owner)
- 2026-12-16 — Đã xem bảng rủi ro; owner chốt theo đề xuất: giới hạn gói tính mỗi loại 1 sản phẩm và kiểm tra `đang có + số dòng sắp tạo`;
  thêm `products/listing`, `bulk-import`, `merchants/[id]/products` vào plan; bật dần bằng cờ `productVariants`;
  ghi bảng rủi ro vào issue. (owner)
