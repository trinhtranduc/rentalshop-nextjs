# Plan — hero.lead và chooseGuide cho mọi ngôn ngữ

Issue: #1819 · Status: done · Spec: ./spec.md

Dịch 11 file `landing.json` (theo `locales/GLOSSARY.md`); `ChooseGuide` nhận `publicLocale` và chỉ link bài tiếng Việt khi là `vi`; `tests/landing-answer-first.test.ts` thay "ngôn ngữ khác không đổi" bằng kiểm khoá và thẻ.
Verify: `locales-complete`, `locales-valid-json`, `hardcoded-vietnamese`, `landing-answer-first`, `public-pages-i18n` hai múi giờ; `next build`; `next start` + curl `/ /en /de /ja /es`.
Rollback: revert PR. Ngôn ngữ khác quay về phụ đề cũ.
