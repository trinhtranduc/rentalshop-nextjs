# Intent — trang chủ trả lời thẳng (#1808)

Status: in-progress

## Vấn đề
AI search không thấy trên `/` câu trả lời "AnyRent là gì, cho ai, làm được gì" và không có mục giúp chọn phần mềm quản lý cho thuê. Đoạn mô tả đầu trang đang `sr-only`.

## Kết quả kiểm chứng được
Trên HTML của `/` (tiếng Việt): một đoạn nhìn thấy được dưới H1 có "AnyRent là phần mềm quản lý cửa hàng cho thuê trên iOS, Android và web", hai link; một H2 "Cách chọn phần mềm quản lý cho thuê" trước H2 "Câu hỏi thường gặp…". Các trang ngôn ngữ khác không đổi.

## Ràng buộc
Không giá, gói, sản phẩm con. Chỉ nói "tự động kiểm tra đơn trùng lịch". Không API, DB, app. Hotfix từ `main-real`.

## Nguồn
`sua-bai-da-dang_anyrent_2026-12-18 (1).csv` dòng 6 và 8, đã kiểm trong `docs/content/ai-search-fixes-2026-12-18/KIEM-TRA-CSV-sua-bai-2026-12-18.md`.
