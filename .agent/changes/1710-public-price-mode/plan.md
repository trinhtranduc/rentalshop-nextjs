# Plan #1710

1. API: `lib/public-price-mode.ts` (read/merge), settings/merchant PUT + answer, profile, public products; Jest
   (validation, roles, keeps other settings keys, profile/public fields); `LOG.md` row.
2. Web shared rule: `apps/client/app/[tenantKey]/products/lib/public-price.ts` (pure, tested in both TZ):
   price kinds, card label, sheet price for N days, estimate, shop-side status line.
3. Web public page: thread `publicPriceMode` from page → grid → sheet / booking picker / request sheet / image search;
   stepper in the sheet (block mode); estimate.
4. Web settings: radio under Hiện giá (`bookingRequestsApi.setPublicPriceMode`, `publicPriceModeFlag`).
5. Web product detail: block rows in the Giá card, status line; drop `BlockPricingCard`.
6. iOS (reference): Settings row + screen, profile read, PUT; product detail table + line; strings; XCTest.
7. Android: same as iOS; unit tests; `assembleDebug`.
8. Verify: Jest (TZ=UTC and Asia/Ho_Chi_Minh), api-compat, locales-valid-json, client type-check, iOS tests, Android tests,
   pictures of the web public page and settings.
9. Owner added a third kind the same day ("Theo ngày", `DAILY`): API value, web rule + settings radio + strings,
   iOS / Android choice and status line; tests for each.
