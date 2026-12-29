# Plan: Đơn bán chỉ bán phần không bị đơn thuê sắp tới giữ

Issue: #1856 · Status: in-progress · Spec: ./spec.md

## Steps

1. **Tests first** (`tests/`): the pure check, cases a–f, plus a route test for POST SALE (409, nothing written),
   PUT on a COMPLETED sale, and batch-availability `forSale`. Commit them failing.
2. **Pure check** in `apps/api/lib/schedule-conflict.ts`: `findSaleReservationConflicts` and `saleAvailableFor`,
   built on `findScheduleConflicts` / `calendarDayAvailability`. The window runs from today to the last day any
   holder holds; overdue PICKUPED orders hold today.
3. **DB side** in `apps/api/lib/schedule-conflict-check.ts`: `loadSaleReservation(client, { outletId, items, now,
   addBack? })` loads stock and the holders (RENT, RESERVED/PICKUPED, not deleted, `returnPlanAt ≥ today start` OR
   PICKUPED), with no merchant setting read. Add `findEditSaleConflicts` for the PUT.
4. **Routes** (`api-route-standard`):
   - `apps/api/app/api/orders/route.ts`: SALE runs the check in `beforeInsert` of `createOnce` (the same
     transaction as #518), then answers 409 with `scheduleConflictBody`.
   - `apps/api/app/api/orders/[orderId]/route.ts`: a COMPLETED sale with grown lines or a new outlet → the check
     before any write.
   - `apps/api/app/api/products/batch-availability/route.ts`: `forSale` in the zod schema; add `saleAvailable` /
     `saleConflict` per result.
5. **iOS** (`mobile-parity`, iOS first): `OrderService.loadBatchProductAvailability(… forSale:)`, the result model,
   `CartV2ViewController.fetchAvailability` (sale path), `ScheduleConflictLogic` (a sale conflict always blocks),
   `CartV2Logic.availabilityNote`, and the 409 text on a sale. Unit tests in `POS ADBDTests`.
6. **Android**, the same as iOS: `DefaultAvailabilityRepository`, `CartV2Screen`, `OverlapWarnings`, the 409 text, unit tests.
7. **Web**: `apps/client/app/orders/create` (`OrderEditor.tsx`, `schedule-model.ts`), the sale path and the 409 text.
8. **Strings** (`i18n-keys`): a line tag and a notice in the 12 languages on web, iOS and Android.
9. `.agent/api-changes/LOG.md` row (`api-compat-review`).

## Verify

- `yarn --cwd tests test schedule-conflict sale-reserv batch-availability` under TZ=UTC and TZ=Asia/Ho_Chi_Minh, then the whole suite
- `npx tsc --noEmit -p apps/api/tsconfig.json`, `npx tsc --noEmit -p apps/client/tsconfig.json`, `yarn lint`
- `yarn --cwd tests test locales-complete hardcoded-vietnamese locales-valid-json mobile-error-catalog`
- iOS build + unit tests, `./gradlew :app:assembleDebug` + unit tests
- Visible e2e against a local API on its own DB: create a rental for a future day, then try to sell the same
  product on iOS (Simulator), Android (emulator window) and the web (headed Chrome): the tag shows and the
  button is locked; selling within the number left goes through

## Files

- `apps/api/lib/schedule-conflict.ts`, `apps/api/lib/schedule-conflict-check.ts`: the rule
- `apps/api/app/api/orders/route.ts`, `apps/api/app/api/orders/[orderId]/route.ts`: enforcement
- `apps/api/app/api/products/batch-availability/route.ts`: what the carts read
- iOS, Android and web cart files above; locale files on the three platforms
- `tests/…`: new tests

## Risks

- A shop whose overdue rentals were never marked returned is suddenly unable to sell: the message names the order numbers and days.
- Old apps show the existing rental sentence for a refused sale: understandable, and no update is needed.
- One extra query set per sale create (stock + holders of the products in the order). Small, and indexed by outlet.

## Rollback

Revert the PR. Nothing is stored and there is no migration.
