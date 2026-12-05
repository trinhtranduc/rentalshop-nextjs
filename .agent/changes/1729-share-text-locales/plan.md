# Plan — #1729

1. Add `public.share` to the 12 `products.json` files (keep each file's formatting and final newline).
2. `share-card.ts`: replace the `TEXT` table with the imported words, a `FORMAT` table and `fill()`.
3. Run the five suites above plus `web-public-shop` and `public-outlet-picker` in both TZ, lint the file, build.
4. Same PR: set the `.agent/api-changes/LOG.md` rows already on `main-real` and the ones of release #1728
   (#1722, #1724) to `main-real`, as `release-review` asks (separate commit, Refs #1728).
