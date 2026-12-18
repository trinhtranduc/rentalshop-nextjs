# Plan

1. Test trước: `tests/public-post-schema.test.ts` (FAQ, Article, thoát `<`) và `tests/logo-single-h1.test.ts`.
2. `apps/client/lib/public-content/post-schema.ts` (thuần, không import `@rentalshop`).
3. Nhúng vào `post/[slug]/page.tsx`.
4. `packages/ui/src/components/ui/logo.tsx`: `<h1>` thành `<div>`.
Verify: `cd tests && yarn test public-post-schema logo-single-h1 public-post`, kiểm trang local có đúng 1 `<h1>`. Skills: `verify-change`, `api-compat-review` (không đổi API).
