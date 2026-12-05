# Spec — #1729

- `locales/<lang>/products.json` gains `public.share` in all 12 shop languages:
  `titleTail`, `countOne`, `countOther` (`{count}`), `countIn` (`{count}`, `{place}`), `booking`, `askBooking`,
  `askContact`, `cta`. vi / en / ja carry the exact sentences of #1726; the other 9 are translations.
- `share-card.ts` imports the vi / en / ja `products.json` and fills `{name}` placeholders. Number format and the
  sentence joiner (`. ` / `。`) stay in code; they hold no words.
- Output of `shareCard()` is unchanged: `tests/public-share-card.test.ts` (exact strings) stays green without edits.

## Done when
`hardcoded-vietnamese`, `public-share-card`, `shop-12-locales`, `locales-complete`, `locales-valid-json` are green
under `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`, and `next build` of the client passes. No API change, no LOG row.
