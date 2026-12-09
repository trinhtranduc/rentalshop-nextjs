# Spec — stock value stat tiles

Issue: #1756 · Status: in-progress · Intent: ./intent.md

## Behavior

1. iOS: the stock value summary is built from `OverviewTileView` (a number-only initializer: title, value, value
   colour, note, chips; not tappable). Tổng quan's initializer and look are unchanged.
2. Android: the summary is built from `OVTile` (optional `valueColor`, `note`, nullable `onClick`). Tổng quan's call is
   unchanged.
3. Web: the tile classes and chip of `KpiTiles` live in `dashboard/overview/StatTile.tsx`; `KpiTiles` uses them with the
   same classes; `StatTile` is the number-only tile.
4. Phones: row 1 = "Số mẫu" ("N mẫu" + "N cái") | "Tổng vốn" (money or "—", warn chip "N mẫu chưa có giá vốn" when
   `missingCostCount > 0` and not every product lacks a cost). Row 2 = "Đã cho thuê được" (green money + the existing
   note), full width. The branch picker above, the "no cost at all" notice below and the product list stay.
5. Phones: the Cài đặt › Quản lý row is "Sản phẩm" (same place, same roles: MERCHANT, OUTLET_ADMIN) and the screen title
   is "Sản phẩm" (existing key `stockValue.list.products` / `stock_value_list_products`).
6. Chi tiết sản phẩm on iOS, Android and web shows no Vốn hàng box and makes no stock-value request.
7. Web Sản phẩm › Tất cả sản phẩm: for MERCHANT and OUTLET_ADMIN only, the three tiles above the list (3 in a row on a
   wide screen, auto-fit with a 280px minimum, wrapping to 2 + 1). They follow the list's branch: the owner's
   `?outlet=` (none = the whole shop); a branch manager sends none and the API scopes them. Loading = 3 skeleton tiles;
   an error or a shop with no products = no tiles; the list is not affected. Staff and inventory staff see no tiles.
8. Web: no "Vốn hàng" tab; `/products/value` redirects to `/products` (keeping a valid `?outlet=`); no per-product money
   table; no `shell.crumbs.value` breadcrumb word.
9. Accessibility ids stay: `stockValue.summary`, `stockValue.count`, `stockValue.costTotal`, `stockValue.earned`
   (phones); web test ids `stock-value-tiles`, `stock-value-count|cost|earned`.

## Out of scope

Compact amounts, tapping a tile, new numbers, any API or role change, a per-product money list on the web.

## Strings

- Reused: "Sản phẩm" (row and screen title on the phones), "Tổng vốn", "Đã cho thuê được", the earned notes; "N cái" on
  the phones (iOS `products.calendar.qty`, Android `v2_calendar_quantity`).
- New in every language of each platform: "Số mẫu", "N mẫu", the chip "N mẫu chưa có giá vốn" (the old
  "… chưa nhập giá vốn, chưa cộng vào" is too long for a chip in a half-width tile); web also `value.unitCount`
  ("{count, number} cái", grouped thousands).
- Removed (no longer used): iOS `settings.v2.stockValue`, `stockValue.title`, `stockValue.count`,
  `stockValue.missingCost`, `stockValue.detail.noCost`, `stockValue.detail.note`; Android `stock_value_title`,
  `stock_value_count`, `stock_value_missing_cost`, `stock_value_detail_no_cost`, `stock_value_detail_note`; web
  `products.web.tabs.value`, every `products.web.value.*` key except scope, productsTitle, productCount, unitCount,
  costTotal, missingChip, earned, earnedNote, noCostTitle; `common.shell.crumbs.value`.

## Acceptance

- [ ] iOS unit tests (`StockValueLogicTests`, Overview), build, simulator screenshots: Settings row, Sản phẩm screen,
      product detail without the box, Tổng quan
- [ ] Android unit tests (`StockValueTest`, Overview), `assembleDebug`, emulator screenshots of the same
- [x] Web `web-stock-value`, `web-overview-*`, `web-shell-breadcrumb`, locale tests in both time zones, tsc and lint of
      changed files, Chrome: Sản phẩm with tiles (owner, branch, branch manager), staff without tiles, tab row without
      Vốn hàng, `/products/value` redirect, product detail without the box, Tổng quan
