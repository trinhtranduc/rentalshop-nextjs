# Stock value as the Tổng quan stat tiles; no Vốn hàng box on product detail

Issue: #1756 · Author: agent with owner · Status: in-progress · Created: 2026-12-09

## Problem

The summary at the top of Vốn hàng (#1745: products · units, cost total, earned from rentals) has its own look on each
platform (one grey card on the phones, plain cards on the web). It does not match the number tiles of Tổng quan.
The owner also finds the stock value out of place on product detail, and on the web wants it on the product list, not
in a tab of its own.

## Proposed outcome

The three numbers use the Tổng quan tile on every platform (iOS `OverviewTileView`, Android `OVTile`, web the
`KpiTiles` tile, now `StatTile`): white surface, line border and corners as Tổng quan, small label on top, big value,
note or chip at the bottom.

- Phones: Cài đặt › Quản lý row "Sản phẩm" (was "Vốn hàng") opens a screen titled "Sản phẩm": a 2-column grid "Số mẫu"
  (value "N mẫu", a line "N cái") and "Tổng vốn" (money, orange chip "N mẫu chưa có giá vốn" when some products lack a
  cost); "Đã cho thuê được" (green value, its note) on the next row; then the product list as before.
- Web: the same three tiles on top of Sản phẩm › Tất cả sản phẩm, above the list, following the branch of the list.
  The Vốn hàng tab and its per-product table are gone; `/products/value` goes to `/products` (same `?outlet=`).
- Chi tiết sản phẩm (iOS, Android, web) no longer shows the Vốn hàng box.

## Affected users and systems

MERCHANT and OUTLET_ADMIN (the only roles that see stock value). iOS, Android, web client. No API change.

## Constraints

- Numbers, rules, roles and the API stay as they are.
- Tổng quan must look exactly as before.
- Reuse strings; a new key only where no existing text fits, in every language of that platform. Strings only the
  removed parts used are deleted.

## Open questions

None.

## Decision log

- 2026-12-09 Owner: "phần UI vốn hàng nên dùng stats để đồng bộ", picked "Ô số như Tổng quan".
- 2026-12-09 Owner: "product detail không cần hiện vốn, ở setting phần vốn nên đổi lại sản phẩm" → no box on product
  detail; the Settings row and the screen are called "Sản phẩm".
- 2026-12-09 Owner: "ở web thì chuyển stats vào trong sản phẩm, bỏ phần vốn hàng" → tiles on the web Sản phẩm page,
  no Vốn hàng tab or per-product money table on the web.
- 2026-12-09 Agent: the first tile is labelled "Số mẫu" (new key): "Sản phẩm" is now the screen / page name. The
  missing-cost chip keeps today's rule: shown when some (not all) products lack a cost; when none has a cost the value
  is "—" (phones: the orange "Chưa có sản phẩm nào có giá vốn" box under the tiles; web: that sentence as the tile note).
- 2026-12-09 Agent: web tiles hide on an error and for a shop with no products, so the list is never held up; they ask
  the API for one row (the summary covers every row).
