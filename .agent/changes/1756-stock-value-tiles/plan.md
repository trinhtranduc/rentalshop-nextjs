# Plan — Vốn hàng stat tiles

Issue: #1756 · Status: in-progress · Spec: ./spec.md

## Steps

1. Web (`i18n-keys`): `apps/client/app/dashboard/overview/StatTile.tsx` (card + tile classes, `ChipPill`, `StatTile`);
   `sections.tsx` imports them (same classes); `apps/client/app/products/value/page.tsx` uses `StatTile`;
   `value-model.ts` keeps the rules; `locales/*/products.json` `web.value.productCount`, `web.value.missingChip`.
2. iOS (reference, `mobile-parity`, `i18n-keys`): `OverviewDashViews.swift` number-only `OverviewTileView` init (kind
   becomes optional; `OverviewV2ViewController.tileTapped` unwraps it); `StockValueSummaryCell` builds the grid;
   `StockValueLogic` tile texts; `StockValueLogicTests`; 12 lproj `stockValue.products`, `stockValue.missingChip`;
   UI test reads the ids from any element type.
3. Android: `OVTile` optional `valueColor`, `note`, nullable `onClick`; `StockValueScreen.SummaryBlock` grid;
   `StockValueLogic` unchanged rules; strings `stock_value_products`, `stock_value_missing_chip` in 12 values dirs.
4. Verify and screenshots on a local API (`anyrent_1744_e2e`, port 3182), web on 3186.

## Files

- Web: `apps/client/app/dashboard/overview/{StatTile.tsx,sections.tsx}`, `apps/client/app/products/value/page.tsx`,
  `locales/*/products.json`
- iOS: `Viewcontrollers/Chart/{OverviewDashViews,OverviewV2ViewController}.swift`,
  `Viewcontrollers/Settings/StockValueViewController.swift`, `Model/StockValue.swift`, `*.lproj/Localizable.strings`,
  `POS ADBDTests/StockValueLogicTests.swift`, `POS ADBDUITests/AnyRentE2ETests.swift`
- Android: `ui/overview/v2/OverviewDashViews.kt`, `ui/settings/v2/StockValueScreen.kt`, `res/values*/strings.xml`

## Verify

`yarn --cwd tests test web-stock-value stock-value web-overview locales-valid-json locales-complete hardcoded-vietnamese`
(TZ=UTC and TZ=Asia/Ho_Chi_Minh), `npx tsc --noEmit -p apps/client/tsconfig.json`, `next lint --file`, iOS build + unit
tests, Android `:app:testDebugUnitTest :app:assembleDebug`, screenshots per platform.

## Risks

- Tổng quan regressions from the shared code: same classes / same view order; checked with screenshots.

## Rollback

Revert the commits. Nothing is stored.
