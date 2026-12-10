# Plan — Nhận trả và bill tính cả tiền thuê thay đổi (#1750)

Issue: #1750 · Status: in-progress · Spec: ./spec.md

## Steps

1. **Failing tests, committed alone** (`bug-fix-tdd`):
   - `tests/return-rent-change.test.ts` (Jest): web `orderBalance` / `returnMoney` against `computeOrderBalance`,
     `buildPaySummary`, `returnView`, `billReturnBlock` for cases R1–R6 and null P.
   - iOS `POS ADBDTests/OrderDetailLogicTests.swift` (new class `ReturnRentChangeTests`) and
     `POS ADBDTests/OrderShareImageTests.swift` (`BillReturnRuleTests`): rule, sheet button, moneyBlock, bill block, share
     image, decoding of `pickupTotalAmount`.
   - Android `app/src/test/.../domain/orders/ReturnRentChangeTest.kt`: rule, moneyBlock, settle button, bill block,
     detail JSON parse.
   - Commit `test(orders): reproduce return money without the rent change of a gia han`, then `FIX_MODE=1`.
2. **iOS** (reference):
   - `Model/Order.swift`: `pickupTotalAmount: Double?` on `OrderDetail` and `Order` (decode, `from(detail:)`), pass it to
     `BillReturnRule` on the printed bill.
   - `ViewModels/OrderDetailLogic.swift`: `ReturnMoney.rentChange`, `returnMoney(…, pickupTotal:)`, `balance`, `moneyBlock`
     (`.rentChange` line), `OrderMoneyLine.rentChange`.
   - `Viewcontrollers/OrderDetail/OrderDetailViewController.swift`: the row, the settle button.
   - `Viewcontrollers/OrderDetail/OrderHandOverSheetViewController.swift`: the row in the Nhận trả sheet.
   - `Model/OrderShareImage.swift`: `BillReturnRule` (rent row, excess at hand-over, guard), `OrderShareSource.pickupTotal`,
     signed rows on the image and the printer; "Thu khi giao" of a handed-over order from the hand-over total (e2e finding).
   - Strings `order.rentChange` in 12 `*.lproj/Localizable.strings` (append, check `wc -l`, `plutil -lint`).
3. **Android** (matches iOS):
   - `data/model/Models.kt` `OrderDetail.pickupTotalAmount`; `data/ApiClient.kt` `parseOrderDetail`.
   - `domain/orders/OrderDetailLogic.kt`: `ReturnMoney.rentChange`, `returnMoney`, `balance`, `moneyBlock`,
     `OrderMoneyLine.RentChange`.
   - `ui/orders/v2/OrderDetailV2Screen.kt` (row, settle button), `ui/orders/v2/OrderDetailV2Sheets.kt` (sheet row).
   - `domain/orders/OrderShareModel.kt` `BillReturnRule` (+ image row, "Thu khi giao" from the hand-over total),
     `print/ThermalPrinter.kt` (signed row).
   - Strings `detail_rent_change` in 12 `values*/strings.xml` (`xmllint --noout`).
4. **Web**:
   - `apps/client/app/orders/orders-model.ts`: `OrderDetailLike.pickupTotalAmount`, `ReturnMoney.rentChange`,
     `returnMoney`, `buildPaySummary` row `rentChange`.
   - `apps/client/app/orders/detail/actions-model.ts` `returnView` row; `detail/dialogs.tsx`, `detail/sections.tsx` signed
     display of that row.
   - `apps/client/app/orders/receipt/receipt-model.ts` `billReturnBlock`.
   - `locales/*/orders.json` (12): `web.detail.pay.rentChange`, `web.detail.dialog.rows.rentChange`,
     `web.receipt.return.rentChange`.
5. Skills: `bug-fix-tdd`, `mobile-parity` (business rule on both apps), `i18n-keys`. No `api-compat-review` (no API
   change), no `timezone-dates` (no day logic).
6. Verify:
   - `TZ=UTC yarn --cwd tests test return-rent-change web-orders-model web-receipt-model web-items-received` and the same
     with `TZ=Asia/Ho_Chi_Minh`; `yarn --cwd tests test locales-valid-json locales-complete android-strings
     mobile-error-catalog hardcoded-vietnamese no-raw-server-errors`.
   - `npx tsc --noEmit -p apps/client/tsconfig.json` against a baseline from `origin/dev`; `next lint --file` on changed
     web files.
   - Android `./gradlew :app:testDebugUnitTest :app:assembleDebug`; iOS build + `OrderDetailLogicTests`,
     `OrderShareImageTests`.
   - E2E on a local stack (DB `anyrent_1750_e2e`, API :3192, web :3196): rental → Giao đồ → Gia hạn with Tiền thuê thêm →
     Nhận trả on web, iOS, Android, plus print / share; an order with `pickupTotalAmount` null as before.

## Files

- iOS: `Model/Order.swift`, `Model/OrderShareImage.swift`, `ViewModels/OrderDetailLogic.swift`,
  `Viewcontrollers/OrderDetail/OrderDetailViewController.swift`, `OrderHandOverSheetViewController.swift`, 12 lproj.
- Android: `Models.kt`, `ApiClient.kt`, `OrderDetailLogic.kt`, `OrderDetailV2Screen.kt`, `OrderDetailV2Sheets.kt`,
  `OrderShareModel.kt`, `ThermalPrinter.kt`, 12 `strings.xml`.
- Web: `orders-model.ts`, `detail/actions-model.ts`, `detail/dialogs.tsx`, `detail/sections.tsx`,
  `receipt/receipt-model.ts`, 12 `locales/*/orders.json`.

## Risks

- A wrong sign makes staff hand back money they should collect: every case is asserted against the server rule.
- Old bills for orders with `pickupTotalAmount` set and fees: the "Cọc dư" now uses the hand-over rent (same as the server).
- Installed apps are unaffected (no API change); the fix reaches customers with the next store builds.

## Rollback

Revert the fix commit; the API is untouched, so old and new clients keep working.
