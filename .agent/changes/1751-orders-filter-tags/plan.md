# Plan — Lọc & sắp xếp đơn bằng tag, lọc Tình trạng, chọn ngày bằng lịch

Issue: #1751 · Status: in-progress · Spec: ./spec.md

## Steps

1. API compat review against `origin/main-real` (below) and a `planned` row in `.agent/api-changes/LOG.md`
   (`api-compat-review`).
2. Tests first: `tests/api/orders-list-ready-to-deliver.test.ts` (spec 1–5): the zod param, the `where` built by
   `simplifiedOrders.findManyLightweight` (in-memory table like `orders-list-pickup-day.test.ts`), and the route
   passing the param through (`api-route-standard`).
3. API: `packages/utils/src/core/validation-schemas.ts` (`isReadyToDeliver: z.enum(['true','false']).optional()`),
   `apps/api/app/api/orders/route.ts` (pass it on, JSDoc), `packages/database/src/order.ts` (`where.isReadyToDeliver`).
   Web client: `packages/types` `OrderFilters.isReadyToDeliver`, `packages/utils/src/api/orders.ts` `searchOrders`.
4. Web (`apps/client/app/orders/orders-model.ts`, `page.tsx`): drop `ITEMS_RECEIVED_CHIP` from `STATUS_CHIPS`; new
   `OrderStateTag` (`ready` | `received`), `parseStateTag` (old `?status=ITEMS_RECEIVED` → `received`),
   `stateChipFilter(chip, state)` (rule 6, `null` = nothing matches); tags at the end of the filter row; counts and
   export guard follow it. Strings `orders.web.state.*` in the 12 `locales/*/orders.json` (`i18n-keys`).
   Tests: `tests/web-orders-filter-tags.test.ts`; update `tests/web-items-received.test.ts` (chip gone).
5. iOS (`apps/mobile`): `RentOrdersFilter.state` (replaces `itemsReceived`), `OrdersHomeLogic.stateQuery` / `rentQuery`
   (`matchesNothing`), view model short-circuit; `OrdersFilterSheet` tags for Xếp theo / Thứ tự, Tình trạng group
   (`showsState`), "Chọn ngày" = `DatePickerViewController` range mode (`timezone-dates`: shop day ↔ device pick),
   hint removed; `OrdersViewController` chip removed, pill "<tag> ✕" under the sort line. Strings in the 12 `.lproj`.
   Tests: `OrdersFilterTagsTests` in `POS ADBDTests/OrdersHomeTests.swift` (shares its fake source); UI test `test4dOrdersFilterTags`.
6. Android (`apps/mobile-android`): same as iOS in `OrdersBoardLogic.kt` (`OrderStateTag`, `rentQuery`,
   `matchesNothing`), `OrdersHomeViewModel.kt`, `OrdersHomeScreen.kt` (`FilterSheet` tags, Tình trạng with
   `showsState`, hint removed, chip removed, pill); "Chọn ngày" already opens `AppDateRangePickerSheet` (the cart's
   calendar). Strings in the 12 `values*/strings.xml`. Tests: `OrdersFilterTagsTest.kt` (`mobile-parity`).
7. Local e2e on each platform (`mobile-e2e-local`): own DB `anyrent_1751_e2e`, API :3202, web :3206, simulator
   `AnyRent-1751`, AVD `anyrent_1751` :5574; seed ready and received orders; screenshots under `$E2E_OUT`.
8. `verify-change`.

## Spec → proof

| Spec | Proof |
|---|---|
| 1–3 | `yarn --cwd tests test orders-list-ready-to-deliver` (TZ=UTC and TZ=Asia/Ho_Chi_Minh); curl on the local API |
| 4–6 | web `web-orders-filter-tags`, iOS `OrdersFilterTagsTests`, Android `OrdersFilterTagsTest`; e2e counts vs SQL |
| 7 | existing range tests (`Phase8Tests`, `Phase8LogicTest`, `web-orders-model`); e2e "Chọn ngày" |
| 8–16 | iOS / Android unit tests for the pure parts; simulator / emulator screenshots |
| 17–22 | `web-orders-filter-tags`, `web-items-received`; headed Chrome run |

## Verify

```
yarn --cwd tests test orders-list-ready-to-deliver web-orders items-received client-capabilities   # TZ=UTC and TZ=Asia/Ho_Chi_Minh
yarn --cwd tests test locales-valid-json locales-complete android-strings mobile-error-catalog hardcoded-vietnamese no-raw-server-errors
npx tsc --noEmit -p apps/api/tsconfig.json
npx tsc --noEmit -p apps/client/tsconfig.json        # compared with a baseline on origin/dev
cd apps/client && npx next lint --file <changed files>
cd apps/mobile-android && ./gradlew :app:testDebugUnitTest :app:assembleDebug
xcodebuild … -scheme Development build; xcodebuild test -only-testing:"POS ADBDTests/OrdersFilterTagsTests" …
```

## Files

- `packages/utils/src/core/validation-schemas.ts`, `apps/api/app/api/orders/route.ts`, `packages/database/src/order.ts`
  — optional `isReadyToDeliver` filter
- `packages/types/src/entities/order.ts`, `packages/utils/src/api/orders.ts` — web client sends it
- `apps/client/app/orders/orders-model.ts`, `apps/client/app/orders/page.tsx`, `locales/*/orders.json` — web
- `apps/mobile/POS ADBD/ViewModels/OrdersHomeViewModel.swift`, `Viewcontrollers/Orders/OrdersFilterSheet.swift`,
  `Viewcontrollers/Orders/OrdersViewController.swift`, `Library/Services/OrderService.swift`, `*.lproj` — iOS
- `apps/mobile-android/.../ui/orders/v2/OrdersBoardLogic.kt`, `OrdersHomeViewModel.kt`, `OrdersHomeScreen.kt`,
  `data/ApiClient.kt`, `res/values*/strings.xml` — Android
- `.agent/api-changes/LOG.md` — planned row

## API compatibility (installed apps, compared with `origin/main-real` 2e28b57cc; last tag `release-2026-10-12.2` is older)

| Route / area | Change | Old iOS | Old Android | Web | Risk |
|---|---|---|---|---|---|
| GET /api/orders | new optional query `isReadyToDeliver=true\|false` (filter on the existing column); without it the `where` is unchanged | never sends it: `OrderService.swift:241` (`loadOrders`) on main-real builds `q, page, limit, orderType, sortBy, sortOrder, status, dateField, productId, customerId, startDate, endDate` only | never sends it: `ApiClient.kt:384-416` on main-real (`searchOrders`) | `packages/utils/src/api/orders.ts:45-85` on main-real does not send it; a stale tab sends the params it sent before, answered as before | none |

No response field, error code, default, sort or migration changes. Unknown values of the new param are rejected (400),
which no old client can hit because none sends it.

## Risks

- Both mobile apps change UI only; the chip removal changes where staff find the received list (owner decision).
- `isReadyToDeliver` stays true after pickup: the clients must send `status=RESERVED` with it (spec 4); unit tests
  on each platform pin that.

## Rollback

Revert the commits. The API param is additive: reverting the clients alone leaves it unused.
