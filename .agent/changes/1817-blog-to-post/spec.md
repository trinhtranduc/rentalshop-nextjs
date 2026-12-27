# Spec — /blog chuyển về /post

Issue: #1817 · Status: done

1. `/blog` trả 308 về `/post`, giữ query (`/blog?q=ao` → `/post?q=ao`).
2. `/vi/blog` → `/post`; `/en|zh|ko|ja/blog` → `/{locale}/post` (một bước, không chuỗi).
3. Link "Tài liệu" của tiếng Việt (`publicHref('vi','blog')`) là `/post`; sơ đồ trang không còn `/blog`; breadcrumb và SearchAction của trang chủ trỏ `/post`.
4. `/blog/[slug]` giữ nguyên (không đụng).
Ngoài phạm vi: bỏ code `BlogClient`; redirect bài `/blog/[slug]`.
API: không đổi.
