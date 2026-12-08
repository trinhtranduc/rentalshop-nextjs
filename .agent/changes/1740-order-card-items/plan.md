# Plan — Order rows show their items, quick hand-over / return, a compact calendar

Issue: #1740 · Status: accepted · Spec: ./spec.md

## Steps

1. iOS models: decode item `notes` in `TodayWorkRow` (items), `CalendarDayOrder.Item` (+ outlet-operations items) and
   `pickedUpAt` / `returnedAt` / `status` on `CalendarDayOrder`; keep `Order.orderItems` (already has `notes`).
2. iOS logic (`Model/OrderRowItems.swift`, unit tested): `RowItem`, items of each payload, chip text, expansion set,
   real-time date chips, calendar quick-action state, calendar filter + counts, week grid and week moves.
3. iOS views: `OrderRowItemsView` (chip + box) used by `OrderRowCell` and `CalendarDayRowCell`; quick-action button and
   tappable ready label; `OrderDetailViewController(orderId:startAction:)` opens the sheet and pops back.
4. iOS screens: `OrdersViewController`, `CalendarV2ViewController` (chips, collapsed week, row actions),
   `RentedOutOrdersViewController`, `OverviewRankingOrdersViewController`, product / customer detail order lists.
5. iOS strings in every `*.lproj` (append safely: `cat >>`, check `wc -l`).
6. iOS tests (`POS ADBDTests/OrderRowItemsTests.swift`), build, unit tests.
7. Android: the same models (`data/model`), logic (`domain/orders`), Compose rows in `ui/orders/v2` and `ui/calendar/v2`,
   detail start action, strings in every `values*/strings.xml`, unit tests.
8. Visible run: local API + seeded DB, iOS Simulator and Android emulator; screenshots of each behavior.
9. Update the mockup tab "★ Ô đơn hàng" to "Đã chốt 07/12 · PR #…".

Domain skills: `mobile-parity` (both apps), `i18n-keys` (app strings), `timezone-dates` (week, today, times).

## Files

- iOS: `Model/TodayWork.swift`, `Model/CalendarV2.swift`, `Model/OrderRowItems.swift` (new),
  `Viewcontrollers/Orders/OrderRowCell.swift`, `Viewcontrollers/Orders/OrdersViewController.swift`,
  `Viewcontrollers/Calendar/CalendarV2ViewController.swift`, `Viewcontrollers/OrderDetail/OrderDetailViewController.swift`,
  `Viewcontrollers/OrderDetail/OrderHandOverSheetViewController.swift`, other `OrderRowCell` users, `*.lproj/Localizable.strings`,
  `POS ADBDTests/OrderRowItemsTests.swift` (new).
- Android: matching files under `apps/mobile-android/app/src/main/java/com/anyrent/pos/{data,domain,ui}` and `res/values*/strings.xml`.

## Verify

- `xcodebuild test -only-testing:"POS ADBDTests/OrderRowItemsTests"` + the calendar / orders home tests.
- `./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- Visible device run (`mobile-e2e-local`).

## Risks

- Row height changes inside table views (expand animation, reuse): state lives in the screen, keyed by order id.
- The detail start action must not fire twice (reload after a change) and must not fire for an order whose status moved.
- No API or data risk; installed apps are unchanged until the store build.

## Rollback

Revert the PR; no data or API to undo.
