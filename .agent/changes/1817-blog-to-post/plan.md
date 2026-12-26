# Plan — /blog chuyển về /post

Issue: #1817 · Status: done · Spec: ./spec.md

Sửa `apps/client/next.config.js` (redirects), `lib/public-content/public-href.ts`, `app/sitemap.ts`, `app/LandingPageClient.tsx`, `app/lib/schemas.ts`, `app/page.tsx`.
Test: `tests/blog-redirects-to-post.test.ts`, `tests/public-pages-i18n.test.ts` (cập nhật). Verify: Jest hai múi giờ, `next build`, `next start` + curl.
Rollback: revert PR; không có dữ liệu.
