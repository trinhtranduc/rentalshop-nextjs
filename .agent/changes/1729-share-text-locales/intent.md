# #1729 — words of the shop share picture live in the language files

## What
The share picture and link preview of a public shop page (#1726, PR #1727) keep their vi / en / ja words in
`share-card.ts`. Move them to `locales/<lang>/products.json` → `public.share`.

## Why
`tests/hardcoded-vietnamese.test.ts` (#1554) is red on `dev`: `share-card.ts: 7 > 0`. Text a user reads belongs in the
language files. Found by the release review dev → main-real (#1728); a new red suite blocks the release.

## Constraints
- What the picture, the title and the description say does not change (owner approved them on 2026-12-04).
- Language choice stays `emailLanguageFor` (vi / ja / en).
- The keys sit in `products.public`, so every shop language (12) needs them (`shop-12-locales`, `locales-complete`).
