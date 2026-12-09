# Plan — stock value stat tiles

Issue: #1756 · Status: in-progress · Spec: ./spec.md

## Steps

1. Web tiles (`i18n-keys`): `apps/client/app/dashboard/overview/StatTile.tsx` (card + tile classes, `ChipPill`,
   `StatTile`); `sections.tsx` imports them (same classes). Done in the first web commit.
2. iOS tiles (reference, `mobile-parity`, `i18n-keys`): `OverviewDashViews.swift` number-only `OverviewTileView` init
   (kind optional; `OverviewV2ViewController.tileTapped` unwraps it); `StockValueSummaryCell` grid; `StockValueLogic`
   tile texts; tests. Done.
3. Android tiles: `OVTile` optional `valueColor`, `note`, nullable `onClick`; `StockValueScreen.SummaryBlock` grid. Done.
4. Scope change 1 (phones): remove the product detail box (iOS `ProductDetailViewController`, Android
   `ProductDetailScreen` + `ProductStockValueBox`), the `productId` query plumbing and `detailOutletId` / `detailCost`;
   rename the Settings row and the screen title to "Sản phẩm"; tile label "Số mẫu"; strings; tests; UI test
   `test7rStockValue` (row "Sản phẩm", no box on product detail).
5. Scope change 2 (web): `products/list/stock-value-model.ts` (moved from `value/value-model.ts`, summary only),
   `products/list/StockValueTiles.tsx` on `products/page.tsx`; `ProductsTabs` without Vốn hàng; `products/value/page.tsx`
   = server redirect; delete `value/StockValueBox.tsx` and the box on `products/[id]/page.tsx`; breadcrumb word;
   locales; `tests/web-stock-value.test.ts`, `tests/web-shell-breadcrumb.test.ts`.
6. Verify and screenshots on a local API (`anyrent_1744_e2e`, port 3182), web on 3186.

## Files

- Web: `apps/client/app/dashboard/overview/{StatTile.tsx,sections.tsx}`, `apps/client/app/products/page.tsx`,
  `apps/client/app/products/list/{ProductsTabs.tsx,StockValueTiles.tsx,stock-value-model.ts}`,
  `apps/client/app/products/value/page.tsx`, `apps/client/app/products/[id]/page.tsx`,
  `apps/client/app/components/shell/breadcrumb.ts`, `locales/*/{products,common}.json`, `tests/web-stock-value.test.ts`,
  `tests/web-shell-breadcrumb.test.ts`
- iOS: `Viewcontrollers/Chart/{OverviewDashViews,OverviewV2ViewController}.swift`,
  `Viewcontrollers/Settings/{StockValueViewController,SettingsV2ViewController}.swift`,
  `Viewcontrollers/Products/v2/ProductDetailViewController.swift`, `Library/Services/AnalyticsAPIService.swift`,
  `Model/StockValue.swift`, `*.lproj/Localizable.strings`, `POS ADBDTests/StockValueLogicTests.swift`,
  `POS ADBDUITests/AnyRentE2ETests.swift`
- Android: `ui/overview/v2/OverviewDashViews.kt`, `ui/settings/v2/{StockValueScreen,SettingsV2Screen}.kt`,
  `ui/home/v2/ProductDetailScreen.kt`, `domain/products/StockValue.kt`, `res/values*/strings.xml`,
  `test/.../StockValueTest.kt`

## Verify

`yarn --cwd tests test web-stock-value stock-value web-overview web-shell-breadcrumb locales-valid-json locales-complete
hardcoded-vietnamese` (TZ=UTC and TZ=Asia/Ho_Chi_Minh), `npx tsc --noEmit -p apps/client/tsconfig.json`,
`next lint --file`, iOS build + unit tests, Android `:app:testDebugUnitTest :app:assembleDebug`, screenshots per
platform.

## Risks

- Tổng quan regressions from the shared code: same classes / same view order; checked with screenshots.
- Old links to `/products/value`: redirected.
- Old installed apps keep their Vốn hàng screen and box; the API is unchanged, so they keep working.

## Rollback

Revert the commits. Nothing is stored.
