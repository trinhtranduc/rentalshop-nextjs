# Plan — Vốn hàng

Issue: #1745 · Status: in-progress · Spec: ./spec.md

## Steps

1. API (`api-route-standard`, `api-compat-review`):
   - `apps/api/lib/stock-value.ts`: a pure `buildStockValue(stockRows, earnedRows, products)` (rules 2–7) and a
     `loadStockValue(prisma, filter, productId)` that runs the three queries.
   - `apps/api/app/api/analytics/stock-value/route.ts`: `withPermissions(['analytics.view.products'])`, roles MERCHANT /
     OUTLET_ADMIN, `resolveAnalyticsOutletFilter` + `narrowAnalyticsOutletFilter`, zod query, paging,
     `ResponseBuilder`.
   - `tests/api/stock-value.test.ts`.
   - Row in `.agent/api-changes/LOG.md` (planned).
2. iOS (reference, `mobile-parity`, `i18n-keys`):
   - `SettingsV2.swift` item `.stockValue`; `SettingsV2ViewController` title, icon and open.
   - New `StockValueViewController` and `StockValueLogic` (texts, sort, visibility).
   - API call in `AnalyticsAPIService`.
   - `ProductDetailViewController`: the box under `stockLabel`.
   - Strings in 12 lproj (append safely, check `wc -l`). Unit tests.
3. Run locally on its own DB and API port, simulator screenshots, publish to the mockup page for the owner.
4. Android: settings row, screen, product detail box, strings, unit tests, `assembleDebug`.
5. Web: Sản phẩm tab row + `/products/value` page + product detail box; `locales/*/products.json`.
   Done 09/12: shared `list/ProductsTabs.tsx`, `value/{page.tsx,StockValueBox.tsx,value-model.ts}`,
   `analyticsApi.getStockValue`, breadcrumb word `value` (it showed "#value"). Rows per page are cut to the API cap 200.

## Files

- `apps/api/lib/stock-value.ts`, `apps/api/app/api/analytics/stock-value/route.ts`: new
- `tests/api/stock-value.test.ts`: new
- iOS: `Model/SettingsV2.swift`, `Viewcontrollers/Settings/SettingsV2ViewController.swift`,
  `Viewcontrollers/Products/v2/ProductDetailViewController.swift`, new `StockValue*`, `*.lproj/Localizable.strings`
- Android: settings, product detail, new screen, `res/values*/strings.xml`
- Web: `apps/client/app/products/page.tsx`, new `apps/client/app/products/value/`, `apps/client/app/products/[id]/page.tsx`,
  `locales/*/products.json`

## Verify

`npx tsc --noEmit -p apps/api/tsconfig.json`, `yarn --cwd tests test stock-value`, `yarn lint`, iOS unit tests + build,
Android `:app:testDebugUnitTest :app:assembleDebug`, client type-check, real runs with screenshots.

## Risks

- A large shop (1,000+ products): three grouped queries, sorting in memory. Fine at that size.
- Money meaning: earned ≠ Tổng quan revenue (that one is by period and counts reserved orders and sales). The screen
  says "từ trước tới nay · đơn đã giao đồ".

## Rollback

Revert the PR. Nothing is stored, and old apps never call the route.
