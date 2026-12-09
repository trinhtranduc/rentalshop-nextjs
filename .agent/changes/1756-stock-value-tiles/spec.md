# Spec — Vốn hàng stat tiles

Issue: #1756 · Status: in-progress · Intent: ./intent.md

## Behavior

1. iOS: the Vốn hàng summary is built from `OverviewTileView` (a new number-only initializer: title, value, value
   colour, note, chips; not tappable). Tổng quan's initializer and look are unchanged.
2. Android: the summary is built from `OVTile` (new optional `valueColor`, `note`, nullable `onClick`). Tổng quan's call
   is unchanged.
3. Web: the tile classes and chip of `KpiTiles` move to `dashboard/overview/StatTile.tsx`; `KpiTiles` uses them with the
   same classes; Vốn hàng renders `StatTile`.
4. Phones: row 1 = "Sản phẩm" ("N mẫu" + "N cái") | "Tổng vốn" (money or "—", warn chip "N mẫu chưa có giá vốn" when
   `missingCostCount > 0` and not every product lacks a cost). Row 2 = "Đã cho thuê được" (green money + the existing
   note), full width. Web: the same three tiles, 3 in a row on a wide screen (auto-fit, 280px minimum so a cost total
   in the billions is not cut; a narrow window wraps to 2 + 1).
5. The branch picker above, the "no cost at all" notice below, the product list and the product detail box are as before.
6. Accessibility ids stay: `stockValue.summary`, `stockValue.costTotal`, `stockValue.earned` (phones), and
   `stock-value-count|cost|earned` test ids (web).

## Out of scope

Compact amounts, tapping a tile, new numbers, any API or role change.

## Strings

- Reused: "Sản phẩm", "Tổng vốn", "Đã cho thuê được", the earned note; "N cái" on the phones (iOS
  `products.calendar.qty`, Android `v2_calendar_quantity`).
- New (all languages of each platform): "N mẫu" and the chip "N mẫu chưa có giá vốn" (the existing
  "… chưa nhập giá vốn, chưa cộng vào" is too long for a chip in a half-width tile). Web also adds
  `value.unitCount` ("{count, number} cái"): the only other web "N cái" text (`availability.web.units`) is in another
  namespace and does not group thousands ("1.234 cái" today).
- Left in place, now unused: iOS `stockValue.count`, `stockValue.missingCost`; Android `stock_value_count`,
  `stock_value_missing_cost`; web `value.count`, `value.missingCost`.

## Acceptance

- [ ] iOS unit tests for the tile texts (`StockValueLogicTests`), build, simulator screenshots of Vốn hàng and Tổng quan
- [ ] Android unit tests (`StockValueTest`), `assembleDebug`, emulator screenshots
- [ ] Web `web-stock-value`, `web-overview-*`, locale tests in both time zones, tsc and lint of changed files, Chrome
      screenshots of `/products/value` and Tổng quan
