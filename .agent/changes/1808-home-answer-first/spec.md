# Spec — #1808

Status: in-progress

1. `locales/vi/landing.json` có `hero.lead` (đoạn mở đầu, có thẻ `<b>`, `<ai>`, `<overlap>`) và khối `chooseGuide` (title, intro, 7 tiêu chí, outro).
2. `LandingPageClient` vẽ `hero.lead` thành đoạn nhìn thấy được dưới `hero.subtitle`, thay đoạn `sr-only` của `hero.description`; `hero.description` vẫn dùng cho schema.
3. `LandingPageClient` vẽ mục `chooseGuide` ngay trước `<FAQ />`.
4. Cả hai chỉ hiện khi khoá có trong ngôn ngữ đang xem (`t.has`). Ngôn ngữ chưa có khoá giữ nguyên giao diện, không lỗi.
5. Đoạn mở đầu không có link (nút tải app là lời kêu gọi duy nhất). Link trong mục hướng dẫn: `/post/kiem-tra-lich-thue-san-pham`, `/post/chon-phan-mem-quan-ly-cho-thue-theo-nghiep-vu`, `/features` (đều 200 trên production).
6. Không có chữ "chặn", không có số tiền hay tên gói trong hai khối mới.

Ngoài phạm vi: bỏ chữ "Chuyên nghiệp" (`hero.subtitle`, kiểu chữ của hero, chờ chủ trang quyết); ngôn ngữ khác; sản phẩm con.
