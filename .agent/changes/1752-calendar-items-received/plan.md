# Plan — Calendar: an order whose items came back is not late

Issue: #1752 · Status: in-progress · Spec: ./spec.md

## Steps

1. Docs, api-compat review, LOG row (planned).
2. Failing tests, committed first: `tests/api/calendar-by-date-balance.test.ts`, `tests/web-calendar-model.test.ts`,
   iOS `OrdersHomeTests.swift` (calendar rows), Android `CalendarLogicTest.kt`.
3. API: `apps/api/app/api/calendar/orders/by-date/route.ts` adds `itemsReceivedAt` (from `itemsReceivedJson`,
   `apps/api/lib/items-received.ts`); `searchWithItems` uses `include`, so the column is already read.
   `packages/utils/src/api/calendar.ts`: optional field on `CalendarOrderSummary`.
4. Web: `apps/client/app/calendar/calendar-model.ts` (`DayOrderLike.itemsReceivedAt`, sub `received`, action `settle`),
   `CalendarView.tsx` (line 2 and the settle link).
5. iOS: `Model/CalendarV2.swift` (decode, `isItemsReceived`, `rows`, `rowState`), `OrdersHomeViewModel.swift`
   (`calendarChips`), `CalendarV2ViewController.swift` (settle button "Thu tiền" / "Hoàn tiền").
6. Android: `domain/calendar/CalendarLogic.kt` (parse, `isItemsReceived`, `rows`, `rowState`, chip kind RECEIVED),
   `ui/calendar/v2/CalendarV2Screen.kt` (chip, settle button).
7. Gates, local e2e (web headed, iOS Simulator, Android emulator), commit `fix(availability)…` with `Refs #1752`.

Domain skills: `api-compat-review`, `mobile-parity`, `timezone-dates` (received day via `getLocalDateKey`), `i18n-keys`
(no new keys).

## Verify

- `yarn --cwd tests test calendar-by-date web-calendar-model calendar-routes web-row-actions web-items-received` in both TZ
- gates `locales-valid-json locales-complete android-strings mobile-error-catalog hardcoded-vietnamese no-raw-server-errors`
- API and web tsc vs origin/dev baseline; `next lint --file` on changed web files
- Android `:app:testDebugUnitTest :app:assembleDebug`; iOS build + `OrdersHomeTests`

## Risks

- An old app reads the field: none (unknown key ignored, see api-compat).
- The settle button on a received row opens the return dialog in settle mode (already the rule of `?act=settle` and of the
  apps' `.settle` → `.takeReturn`).

## Rollback

Revert the commits; the field is additive, no data to undo.
