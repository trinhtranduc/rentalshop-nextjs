# Một H1 mỗi trang công khai và JSON-LD cho bài viết

Issue: #1803 · Author: Claude · Status: in-progress · Created: 2026-12-18

## Problem
Đề xuất AI search 18/12: logo AnyRent render `<h1>` ở đầu và cuối trang (3 H1 mỗi trang), trang bài không có JSON-LD nên FAQ không có schema.

## Proposed outcome
Mỗi trang công khai đúng một `<h1>`. Trang bài có `Article` JSON-LD, và `FAQPage` khi bài có mục hỏi đáp.

## Affected users and systems
`apps/client` (trang công khai), `packages/ui` (`Logo`). Không đổi API, schema, app iOS/Android.

## Constraints
Không đổi giao diện (logo giữ kiểu chữ). FAQ chỉ lấy từ chữ đang hiển thị trên trang. JSON-LD phải thoát `<`.

## Open questions
- none

## Decision log
- 2026-12-18 — FAQ nhận diện bằng tiêu đề H2 chứa từ "câu hỏi thường gặp"/"FAQ" ở 12 ngôn ngữ; không đoán mọi câu có dấu hỏi. (Claude, chủ shop xem ở PR)
