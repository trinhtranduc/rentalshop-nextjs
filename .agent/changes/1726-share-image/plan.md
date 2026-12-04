# Plan #1726

1. Tests first: `tests/public-share-card.test.ts` (texts per language, place, count, booking, photos, cut description,
   empty / broken data, `imageKind`).
2. `lib/share-card.ts`: pure `shareCard(data)` + `imageKind(bytes)`.
3. `opengraph-image.tsx`: edge, Inter bold + medium (copied from the iOS app fonts, OFL), photo download with timeout.
4. `page.tsx` `generateMetadata`: title / description from `shareCard`, drop the old image.
5. Check: Jest both TZ, client type-check, PNGs for the three cases on a local API (headed Chrome), og tags in the HTML.
