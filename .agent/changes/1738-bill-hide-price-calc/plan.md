# Plan — Bill chỉ in tên món, số lượng và thành tiền

Issue: #1738 · Status: in-progress · Spec: ./spec.md

## Steps

1. **Web** (`apps/client/app/orders/receipt/`)
   - `receipt-model.ts`: `ReceiptItemLine` loses `calc`, gains `qty` (`"x2"`) and `total` (`"150.000đ"`). Remove
     `itemCalcText`, `ReceiptWords` and the `words` argument of `buildReceipt`, and the `@rentalshop/utils` block import.
   - `ReceiptSlip.tsx`: the item's second line shows `qty` and `total` right-aligned (`.rc-calc` with two spans).
   - `ReceiptDialog.tsx`, `../../settings/PrintPreviews.tsx`: stop building `words`.
   - Tests: `tests/web-receipt-model.test.ts`, `tests/web-block-pricing.test.ts` assert the new line (daily, fixed,
     hourly, block, sale) and that no `×`, `/ngày`, `Khối` remains in the item lines.
2. **iOS** (`apps/mobile/POS ADBD/`)
   - `Model/Order.swift` `toPrintData`: drop the block line; the right-aligned line is `BillItemLine.text(quantity:total:)`.
     `BillItemLine` (new, same file): `"x\(q)" + max(2, 13 − total.count) spaces + total`.
   - `Model/OrderShareImage.swift`: `Line.detail` = `"x\(quantity)"`; remove `Item.formula`, `Item.blockSummary`,
     `Line.formula` and their three builders (detail, order, cart).
   - `Utils/OrderShareRenderer.swift`: remove the formula drawing.
   - Tests: `POS ADBDTests/OrderShareImageTests.swift` (lines, block line, printed bill bytes: `x1` line present, no
     `1 x 1,000,000 = …`).
3. **Android** (`apps/mobile-android/app/src/main/java/com/anyrent/pos/`) — same as iOS (`mobile-parity`)
   - `print/BillItemLine.kt` (new): `text(quantity: Int, total: String)` like iOS. `print/ThermalPrinter.kt`: drop the block
     line, print `BillItemLine.text`.
   - `domain/orders/OrderShareModel.kt`: `ShareLine.quantity` = `"x$q"`; remove `ShareLine.formula` and the
     `blockFormula` / `blockSummary` arguments (order and cart). Call sites: `ui/orders/OrderReceiptShare.kt`,
     `ui/home/v2/CartV2Screen.kt`. `ui/orders/OrderShareRenderer.kt`: remove the formula drawing.
   - Tests: `OrderShareModelTest`, `DepositReceiptTest`, new `print/BillItemLineTest`.
4. Mockup tab: mark it done with the PR number.

No domain skill beyond `mobile-parity` applies: no API, no dates, no migration, no new strings (`i18n-keys`: `x` is not
translated, like the existing `×`).

## Verify

```bash
yarn --cwd tests test web-receipt-model web-block-pricing
TZ=Asia/Ho_Chi_Minh yarn --cwd tests test web-receipt-model web-block-pricing
npx tsc --noEmit -p apps/client/tsconfig.json
cd apps/mobile && xcodebuild test -workspace "POS ADBD.xcworkspace" -scheme Development \
  -destination 'platform=iOS Simulator,name=<iPhone>' -only-testing:"POS ADBDTests/OrderShareImageTests"
cd apps/mobile-android && ./gradlew :app:testDebugUnitTest --tests '*OrderShareModelTest' --tests '*DepositReceiptTest' --tests '*BillItemLineTest'
cd apps/mobile-android && ./gradlew :app:assembleDebug
```

Visible check: open a rental with a day-block item on the iOS Simulator, share the bill image and preview the print
data; web: open Hoá đơn on an order in headed Chrome.

## Files

- `apps/client/app/orders/receipt/receipt-model.ts`, `ReceiptSlip.tsx`, `ReceiptDialog.tsx` — web slip item line
- `apps/client/app/settings/PrintPreviews.tsx` — preview stops passing words
- `apps/mobile/POS ADBD/Model/Order.swift`, `Model/OrderShareImage.swift`, `Utils/OrderShareRenderer.swift` — iOS
- `apps/mobile-android/.../print/ThermalPrinter.kt`, `print/BillItemLine.kt`, `domain/orders/OrderShareModel.kt`,
  `ui/orders/OrderShareRenderer.kt`, `ui/orders/OrderReceiptShare.kt`, `ui/home/v2/CartV2Screen.kt` — Android
- tests listed above

## Risks

- Installed apps keep the old lines until the store builds; web changes on deploy. Bills from both can differ for a
  while (same totals).
- A long amount on 58 mm paper (32 characters): `x10  125,000,000` is 16 characters, fits.

## Rollback

Revert the PR. No data or API change.
