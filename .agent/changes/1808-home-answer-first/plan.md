# Plan — #1808

Status: in-progress

1. `locales/vi/landing.json`: thêm `hero.lead`, `chooseGuide`, `sections.chooseGuide`.
2. `apps/client/app/LandingPageClient.tsx`: đoạn lead (t.rich) thay `sr-only`; component `ChooseGuide` trước `<FAQ />`.
3. Test `tests/landing-answer-first.test.ts`: JSON hợp lệ, khoá vi có đủ, thẻ rich khớp, không "chặn", không số tiền, mã nguồn bảo vệ bằng `t.has`.
4. Verify: Jest hai múi giờ, build client, chạy client và đọc HTML của `/`.
5. Hotfix PR vào `main-real`; sau đó cherry-pick vào `dev` (PR riêng).
Skill: i18n-keys (khoá mới chỉ vi, ghi lý do), api-compat-review (không áp dụng: không đụng API).
