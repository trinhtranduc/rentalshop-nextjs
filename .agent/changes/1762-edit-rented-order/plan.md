# Plan — Sửa đơn đang thuê như lúc mới cọc, bỏ Gia hạn (#1762)

Issue: #1762 · Status: in-progress · Spec: ./spec.md · API review: ./api-compat.md

Line numbers are on `origin/dev` 90fa34208 unless marked "1750" (`origin/fix/1750-return-rent-change` d6c656cd2).
Paths: iOS under `apps/mobile/POS ADBD/`, Android under `apps/mobile-android/app/src/main/java/com/anyrent/pos/`
(tests `…/src/test/java/com/anyrent/pos/`), web under `apps/client/app/`.

## Steps

### 0. Before any code

1. #1750 (PR #1758) merged into `dev`; rebase this branch on it. Everything below uses its `pickupTotalAmount` decoding,
   `returnMoney(…, pickupTotal:)` and the "Tiền thuê thay đổi" rows.
2. Owner answers Q1–Q4 (`intent.md`). Q1 decides the role gate in steps 3a / 4a / 5a; Q2 the load rule in 3d / 4d / 5b;
   Q3 the customer row; Q4 the availability window. Record the answers in the decision log.
3. `api-compat.md` goes on the issue as a comment (posted by the coordinating session, not from this branch); the `planned` LOG row is in the first commit of this branch.

### 1. API — hand-over total for old orders (skills `api-compat-review`, `bug-fix-tdd`)

1. Failing test first, committed alone: `tests/packages/database/order-update-pickup-total.test.ts` (in-memory Prisma
   mock, same pattern as `tests/packages/database/order-update-sale-stock.test.ts`). Cases: PICKUPED + `P` null + total
   changed → `pickupTotalAmount` = old total (M10); `P` set → untouched (behaviour 22); same total → untouched; RESERVED →
   untouched; PICKUPED → RETURNED with a total → untouched; RESERVED → PICKUPED → #505 rule unchanged; SALE → untouched.
   Commit `test(api): reproduce a rented order without hand-over total losing the change of an edit (#1762)`.
2. Fix in `packages/database/src/order.ts` `updateOrder`: add `pickupTotalAmount: true` to the `oldOrder` select
   (`:557-575`); next to the #505 block (`:688-691`) set `updateData.pickupTotalAmount = oldOrder.totalAmount` when
   `orderType` RENT, `oldStatus` PICKUPED, `newStatus` unset or PICKUPED, `oldOrder.pickupTotalAmount == null`,
   `updateData.totalAmount != null` and it differs from `oldOrder.totalAmount`. Keep the condition in a small exported
   pure helper so the test can call it too.
3. Server money table: add M1–M12 to `tests/api/order-balance.test.ts` (`computeOrderBalance`), so the apps' numbers
   have one reference.
4. Business e2e (API only, background): `tests/e2e/business/order-edit.e2e.test.js` BF-EDIT-16 (rented order, return
   +2 days: `pickupTotalAmount` unchanged, `amountDue` 200.000), BF-EDIT-17 (add / remove / swap: `OutletStock.renting`
   per M4–M6), BF-EDIT-18 (order with `pickupTotalAmount` set to null in the seed: first edit stores it, second keeps
   it, M10–M11), BF-EDIT-19 (M8 then RETURNED: pickup day collected stays, return day gets Δ + phụ thu), BF-EDIT-20
   (old Gia hạn body `{returnPlanAt, rentalDuration, totalAmount}` on a null-`P` order stores `P`). Add the rows to
   `tests/e2e/TEST_CASES.md`.
5. LOG row: status `dev` when merged; PR body `## API compatibility` redone on the real diff.

### 2. One money rule per platform (pure functions, tested first)

- iOS: `EditOrderSheetLogic.atReturn(cart:)` in `Model/ProductsV2.swift` next to `collectAtHandOver` (`:1054-1059`),
  built on `OrderDetailLogic.returnMoney(…, pickupTotal:)` (1750 `:466-478`). `CartEditOriginal`
  (`Model/Cart.swift:1289-1324`) gains `totalAmount`, `pickupTotal`, `depositAmount`, `securityDeposit`, `lateFee`,
  `damageFee`, `loyaltyPointsRedeemed`, `pickupPlanAt` (as loaded).
- Android: `EditOrderSheet.atReturn` in `domain/orders/EditOrderSheet.kt` (next to `collectAtHandOver` `:136-139`) on
  `OrderDetailLogic.returnMoney(…, pickupTotal)` (1750 `:409-428`); `Original` (`:33-44`) gains the same fields, plus its
  JSON save / restore (`data/CartStore.kt:1112-1168`).
- Web: `rentedEditMoney` in `orders/create/create-model.ts` on `returnMoney` (1750 `orders-model.ts:544-558`).
- Rule of behaviour 14: `P' = P ?? loaded total`, label by sign. Tests: M1–M12, X1 on each platform.

### 3. iOS (reference)

a. Entry: `ViewModels/OrderDetailLogic.swift:222` adds `(.rent, .pickuped)` to `editable`; keep `canManageOrders` at
   `:227` [Q1]. Remove `.extend` from `sheetActions` (`:265`) and the action enum (`:29`).
b. Remove Gia hạn: `Model/RentalExtension.swift`, `Viewcontrollers/OrderDetail/OrderExtendSheetViewController.swift`,
   the wiring in `Viewcontrollers/OrderDetail/OrderDetailViewController.swift` (`:240-243`, `:1165-1166`, `:1179`,
   `:1261-1272`, `:1816`, `:1831`), `.extend` mode in `Viewcontrollers/DatePicker/DatePickerViewController.swift` only if
   step c does not reuse it, and the `order.extend.*` strings (12 lproj). Same commit as a.
c. Calendar: a return-only range mode in `DatePickerViewController.swift` (start fixed and grey, floor
   `max(today, pickup)` in `Date.shopTimeZone`, any tap sets the end, shortening allowed); base it on the extend mode
   (`:275-286`, rules `:483-495`), which today allows only days after the current return. `CartV2ViewController.swift`
   `pickDates` (`:1180-1196`) uses it when `cart.editOriginal?.status == .pickuped`.
d. Cart for a rented order (`Viewcontrollers/Products/v2/CartV2ViewController.swift`, `Model/Cart.swift`):
   - date row: pickup part grey;
   - deposit row (`:365-376`) `editable: false`, grey, no pencil;
   - customer row grey when `loyaltyPointsRedeemed > 0` [Q3];
   - `setDates` (`:1595-1600`) keeps the loaded `pickupPlanAt` instant (today it moves it to the start of the shop day);
   - `Cart.validate` (`:787-803`): a newly picked return day must be ≥ today (Vietnam);
   - `Cart.fromOrder` (`:633-706`): day and block lines take the order's days for a handed-over order [Q2];
   - `fetchAvailability` (`:935-990`): window from `max(today, pickup)` [Q4].
e. Save sheet: `EditOrderConfirmSheet` (`Viewcontrollers/Products/v2/ProductsV2Views.swift:683-695`) shows the
   `atReturn` row instead of "Thu khi giao" for a rented order. `Cart.toUpdateOrderRequest` (`Model/Cart.swift:853-936`)
   keeps `status: nil`; for a rented order `pickupPlanAt` / `depositAmount` are the loaded values.
f. Nhận trả: link under the money box in `Viewcontrollers/OrderDetail/OrderHandOverSheetViewController.swift` (1750 rows
   `:291-310`); tap → dismiss → `editOrderTapped` (`OrderDetailViewController.swift:1254-1259`). Hidden when `canEdit`
   is false.
g. Strings (12 `*.lproj/Localizable.strings`, append with `cat >>`, check `wc -l`, `plutil -lint`):
   `products.cart.edit.collectAtReturn` "Thu thêm khi nhận trả", `products.cart.edit.refundAtReturn`
   "Trả khách khi nhận trả", `products.cart.edit.atReturnNothing` "Khi nhận trả" (value: the existing key
   "Nothing to settle" = "Không phát sinh", vi lproj `:1746`), `order.return.editLink`
   "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›".
h. Unit tests (`POS ADBDTests/`): flip `OrderDetailLogicTests.swift:22`; `ChangeHistoryTests.swift:456-527` (no
   `.extend`, `.edit` for a rented order); remove the extend part of `Phase8Tests.swift:203-311`; replace
   `ProductsV2Tests.swift:1556` with M1–M12, X1; new `EditRentedOrderTests` for locks, D1–D9 (non-VN default zone), the
   request body (no status, same `pickupPlanAt`, same `depositAmount`), the link visibility. Keep
   `ShopTimeZoneTests.swift:440-480` (booked edits) green.
i. UI test (`POS ADBDUITests/AnyRentE2ETests.swift`): drop Gia hạn from `test5bOrderExtendEditPrint` (`:2363`, part
   `:2383-2394`) and flip `test5cOrderActionSheet` (`:3405-3411`); add `test5jEditRentedOrder` (M1, M3, M5, M8 via the
   Nhận trả link, screenshots).

### 4. Android (matches iOS)

a. Entry: `domain/orders/OrderDetailLogic.kt:170` adds RENT PICKUPED; keep `canManageOrders` [Q1].
   `domain/orders/OrderActionSheet.kt:36` drops EXTEND.
b. Remove Gia hạn: `domain/orders/RentalExtension.kt`, `ui/orders/v2/OrderExtendSheet.kt`, `ApiParity.extendOrder`
   (`data/ApiParity.kt:381-384`), wiring in `ui/orders/v2/OrderDetailV2Screen.kt` (`:342-344`, `:369`, `:582`,
   `:715-726`), `OrderDetailV2ViewModel.extended()` (`:341-344`), strings `order_sheet_extend*`,
   `order_sheet_title_extend`, `extend_rental*` (12 `values*/strings.xml`). Same commit as a.
c. Calendar: `ui/common/AppDateRangePickerSheet.kt` (`:51-172`; `BoundedSelectableDates` `:220-235` has only min / max)
   gets a fixed start and a floor `max(ShopTime.today(), pickup)`; reuse the extend sheet pattern
   (`OrderExtendSheet.kt:77-98`, `disabledSelectedDayContainerColor` `AppDateRangePickerSheet.kt:189-191`) before
   deleting it. `ui/home/v2/CartV2Screen.kt` picker (`:841-857`) uses it for a rented order; booked edits keep
   `CartStore.minPickupDay()` (`data/CartStore.kt:287-288`, `domain/orders/PickupDayRule.kt:17-18`).
d. Cart (`CartV2Screen.kt`, `data/CartStore.kt`):
   - date row pickup grey (`:552-582`);
   - deposit row (`:657-663`) plain tone (`CartMoneyTone.PLAIN`, `domain/products/ProductRules.kt:437-449`), not tappable;
   - customer row [Q3];
   - `loadFromOrderDetail` (`CartStore.kt:718-839`) [Q2] and the new `Original` fields;
   - `setPickup` / `setReturn` (`:268-280`): the pickup cannot change for a rented order; `isoPickup()` sends the
     loaded instant.
e. Save: `data/CartOrderSubmit.kt` `update` (`:106-137`) stops appending "Collateral: …" to notes (`:119-122`,
   behaviour 13); `editAvailabilityError` (`:85-103`) window [Q4]. `ApiClient.updateOrder` (`data/ApiClient.kt:698-778`)
   sends no status (already).
f. Save sheet: `ui/home/v2/CreateOrderSheets.kt` `EditOrderConfirmSheet` (`:199-222`) last row from `atReturn`; data at
   `CartV2Screen.kt:699-712`.
g. Nhận trả: `ui/orders/v2/OrderDetailV2Sheets.kt` `ReturnSheet` (`:167`; 1750 money rows `:225-240`) gets an
   `onEdit: (() -> Unit)?` link; call site `OrderDetailV2Screen.kt:643` passes the EDIT handler (`:571-581`) when
   `canEdit`.
h. Strings (12 `values*/strings.xml`, `xmllint --noout`): `v2_edit_confirm_collect_at_return`,
   `v2_edit_confirm_refund_at_return`, `v2_edit_confirm_at_return_nothing`, `detail_return_edit_link`.
i. Unit tests: flip `domain/orders/OrderDetailLogicTest.kt:51-56`; `OrderActionSheetTest.kt:57-66` (no EXTEND);
   remove the extend part of `Phase8LogicTest.kt:150-232`; `EditOrderSheetTest.kt:181-187` → M1–M12, X1; keep
   `data/CartPastPickupTest.kt:60` and `PickupDayRuleTest.kt:70` (booked) green; new `EditRentedOrderTest.kt` (locks,
   D1–D9 with a non-VN default zone, body, notes not growing, link visibility).

### 5. Web

a. Entry: `orders/create/create-model.ts:781-782` `canEditOrder` adds RENT PICKUPED; `orders/[id]/page.tsx:256` uses
   `canEditOrder` instead of its inline rule [Q1: today no role check on web]; `orders/[id]/edit/page.tsx:42-56` guard
   text; `locales/*/orders.json` `editor.notEditable` (vi `:605`).
b. Load: `draftFromOrder` (`create-model.ts:809-838`) and `OrderLike` (`:755-779`) read `status`, `totalAmount`,
   `pickupTotalAmount`, `depositAmount`, `securityDeposit`, `lateFee`, `damageFee`, `payments`,
   `loyaltyPointsRedeemed`; [Q2] line days for a rented order.
c. Dates: `DaysDialog` (`create/parts.tsx:91-187`) and `RangeCalendar` (`components/date-range/RangeCalendar.tsx:43`)
   get a fixed-start mode and a floor; `components/date-range/range-model.ts` `pickDay` (`:45-49`) / `dayAllowed` (`:79-83`) honour it; quick
   picks (`parts.tsx:145-162`) hidden; `checkDays` (`create-model.ts:509-515`) and `firstMissing`
   (`OrderEditor.tsx:646-662`) do not flag the past pickup of a rented order; `minPickupDay` (`create-model.ts:852-854`)
   unchanged for booked edits. Today from `useShopToday()` (`OrderEditor.tsx:281`).
d. Editor (`create/OrderEditor.tsx`): "Cọc" `MoneyInput` (`:1252-1255`) read-only and grey; "Còn thu khi giao"
   (`:1256-1268`) → the return row from `rentedEditMoney`; customer [Q3]; availability (`:535`) [Q4]. `buildPayload`
   (`create-model.ts:705-747`) already keeps the saved pickup instant (`planInstantFor`) and sends no status.
e. Return dialog: `orders/detail/dialogs.tsx` `MoneyBox` (`:118-136`) gets an optional link under the rows;
   `ReturnDialog` (`:266`, `<MoneyBox>` `:396`) passes `/orders/{orderNumber}/edit` when `canEdit`;
   `orders/[id]/page.tsx:621-636` passes it.
f. Locales (12 `locales/*/orders.json`): `editor.collectAtReturn`, `editor.refundAtReturn`, `editor.atReturnNothing`,
   `detail.dialog.editLink`, new `editor.notEditable` text.
g. Tests: `tests/web-create-order-model.test.ts` (`:380` flip; `buildPayload` edit cases `:280-332` for a rented order;
   `:740-741` unchanged); new `tests/web-edit-rented-order.test.ts` (M1–M12, X1 against `computeOrderBalance`, D1–D9,
   locks, payload); `tests/web-orders-actions.test.ts` (link visibility); `tests/web-date-range-model.test.ts` (fixed start);
   the text-reading tests (`web-cart-layout`, `web-create-order-days-aside`, `web-cart-tabs-wiring`,
   `web-create-order-other-outlets`, `web-note-photo-limit`) stay green. Web e2e `tests/e2e/web/ui-orders.web.js`: a
   WEB-UI-ORD case for editing a rented order.

### 6. Permissions [Q1]

- (B, recommended): no code beyond steps 3a / 4a / 5a; write in the PR that staff can no longer change a return day on
  the phone.
- (A): apps gate Sửa đơn of a rented order on `orders.update`, and hide line price / price type for
  `isStaffLikeRole` in the cart (iOS `CartPricingSheetViewController`, Android `CartPricingSheet` / `CartV2Screen.kt:869`,
  web `LinePriceInput` `parts.tsx:614-621`); API unchanged; tests per role.

### 7. Skills

`api-compat-review` (step 1, PR), `bug-fix-tdd` (step 1), `timezone-dates` (calendar floor, day counts, D1–D9),
`mobile-parity` (iOS + Android in one PR, iOS reference), `i18n-keys` (12 languages), `implement-issue`, `verify-change`.

### 8. Verify

- `TZ=UTC yarn --cwd tests test order-update-pickup-total order-balance web-edit-rented-order web-create-order-model web-orders-actions web-date-range-model return-rent-change`
  and the same with `TZ=Asia/Ho_Chi_Minh`; results identical.
- `yarn --cwd tests test locales-valid-json locales-complete android-strings mobile-error-catalog hardcoded-vietnamese no-raw-server-errors`.
- `npx tsc --noEmit -p apps/api/tsconfig.json`, `npx tsc --noEmit -p apps/client/tsconfig.json` (no new errors against a
  `dev` baseline); `yarn lint` on changed files; `SKIP_ENV_VALIDATION=true yarn build` for api and client.
- Android `cd apps/mobile-android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- iOS `xcodebuild … -scheme Development build` and `OrderDetailLogicTests`, `ProductsV2Tests`, `ChangeHistoryTests`,
  `EditRentedOrderTests`.
- Grep the diff for `toISOString().split`, `setHours(`, `getDate()`, `new Date(y, m, d)`, `TimeZone.current`,
  `ZoneId.systemDefault()` in day logic.
- Business e2e BF-EDIT-16…20 in the background (`scripts/e2e/business-e2e.sh`); report the numbers.

### 9. Visible e2e (skill `mobile-e2e-local`; headed Chrome, Simulator in front, AVD with a window)

Local stack on a cloned e2e DB. Seed rented orders: R, R + thế chân 1.000.000, R + Vest B, R with `D = 500.000`,
R with `pickupTotalAmount` null, R extended with the old Gia hạn body (curl `PUT`), a #1744 received order.
Per platform: ⋯ has Sửa đơn and no Gia hạn; cart with grey pickup and grey Cọc; calendar floor; M1, M2, M3, M5 save
step; detail "Đã lưu đơn #n" and "Tiền thuê thay đổi"; Nhận trả → "Sửa đơn ›" → discount 50.000 → Nhận trả with phụ thu
30.000 (M8); product stock after M5; X1. Screenshots into the PR.

## Files

- API: `packages/database/src/order.ts`; tests `tests/packages/database/order-update-pickup-total.test.ts`,
  `tests/api/order-balance.test.ts`, `tests/e2e/business/order-edit.e2e.test.js`, `tests/e2e/TEST_CASES.md`;
  `.agent/api-changes/LOG.md`.
- iOS: `ViewModels/OrderDetailLogic.swift`, `Model/Cart.swift`, `Model/ProductsV2.swift`,
  `Viewcontrollers/Products/v2/CartV2ViewController.swift`, `Viewcontrollers/Products/v2/ProductsV2Views.swift`,
  `Viewcontrollers/DatePicker/DatePickerViewController.swift`, `Viewcontrollers/OrderDetail/OrderDetailViewController.swift`,
  `Viewcontrollers/OrderDetail/OrderHandOverSheetViewController.swift`; removed `Model/RentalExtension.swift`,
  `Viewcontrollers/OrderDetail/OrderExtendSheetViewController.swift`; 12 lproj; tests above.
- Android: `domain/orders/OrderDetailLogic.kt`, `domain/orders/OrderActionSheet.kt`, `domain/orders/EditOrderSheet.kt`,
  `data/CartStore.kt`, `data/CartOrderSubmit.kt`, `data/ApiParity.kt`, `ui/common/AppDateRangePickerSheet.kt`,
  `ui/home/v2/CartV2Screen.kt`, `ui/home/v2/CreateOrderSheets.kt`, `ui/orders/v2/OrderDetailV2Screen.kt`,
  `ui/orders/v2/OrderDetailV2ViewModel.kt`, `ui/orders/v2/OrderDetailV2Sheets.kt`; removed
  `domain/orders/RentalExtension.kt`, `ui/orders/v2/OrderExtendSheet.kt`; 12 `strings.xml`; tests above.
- Web: `orders/create/create-model.ts`, `orders/create/OrderEditor.tsx`, `orders/create/parts.tsx`,
  `components/date-range/range-model.ts`, `components/date-range/RangeCalendar.tsx`,
  `orders/[id]/page.tsx`, `orders/[id]/edit/page.tsx`, `orders/detail/dialogs.tsx`; 12 `locales/*/orders.json`; tests above.

## Risks

- **Old apps return an edited order with the wrong money** (they ignore Δ; a lowered total is not given back, a raised
  one is not asked for). Accepted by the owner (blocking is out of scope). Lists and Việc cần làm on old Android already
  show the server amount, so the row and the return screen disagree there, as after any Gia hạn since #505.
- **Old Gia hạn keeps writing totals that the lines do not explain** (Q2). Without the load rule, a new-app Sửa đơn on such
  an order silently drops the typed extra rent.
- **Staff lose Gia hạn** (Q1). Releasing the apps before the owner answers takes a daily action away from staff.
- **Stock while out**: an added item counts as rented at once, a removed one as back at once (#504); a wrong tap shows up
  on the product's stock immediately. Same as for a completed sale edit.
- **API rule on old orders**: from the release on, the first total change of an order handed over before 10/10/2026
  fixes its hand-over total. Pickup-day revenue of those orders stops moving; the change lands on the return day. The
  revert route (`POST /api/orders/[id]/revert`) also passes through it.
- Both mobile apps must ship the feature and the Gia hạn removal in the same store builds; the API change must be on
  production before those builds reach customers (it goes with the next `dev` → `main-real` release).

## Rollback

- Apps: a store build cannot be pulled back. The API accepts both the old Gia hạn body and the edit body, so a later
  build can bring Gia hạn back if needed; no server switch is involved.
- Web: revert the web commits (deploys with the API).
- API: revert the `updateOrder` rule. Orders whose `pickupTotalAmount` was stored by it keep the value; that is the
  same state as an order handed over after #505, so nothing else needs repair.
