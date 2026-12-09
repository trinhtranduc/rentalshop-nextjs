# Vốn hàng uses the Tổng quan stat tiles

Issue: #1756 · Author: agent with owner · Status: in-progress · Created: 2026-12-09

## Problem

The summary at the top of Vốn hàng (#1745: products · units, cost total, earned from rentals) has its own look on each
platform (one grey card on the phones, plain cards on the web). It does not match the number tiles of Tổng quan.

## Proposed outcome

The three numbers use the Tổng quan tile on every platform (iOS `OverviewTileView`, Android `OVTile`, web the
`KpiTiles` tile): white surface, line border and corners as Tổng quan, small label on top, big value, note or chip at
the bottom.

- Phones: a 2-column grid. "Sản phẩm" (value "N mẫu", a line "N cái") and "Tổng vốn" (value money, an orange chip
  "N mẫu chưa có giá vốn" when some products lack a cost). "Đã cho thuê được" (green value, its note) on the next row.
- Web: the same three tiles in one row of 3 columns.

## Affected users and systems

MERCHANT and OUTLET_ADMIN (the only roles that see Vốn hàng). iOS, Android, web client. No API change.

## Constraints

- UI only: numbers, rules, roles, the product list below, the Chi tiết sản phẩm box and the API stay as they are.
- Tổng quan must look exactly as before.
- Reuse strings; a new key only where no existing text fits, in every language of that platform.

## Open questions

None.

## Decision log

- 2026-12-09 Owner: "phần UI vốn hàng nên dùng stats để đồng bộ", picked "Ô số như Tổng quan".
- 2026-12-09 Agent: the first tile keeps the existing label "Sản phẩm" (already the web tile label) instead of a new
  "Số mẫu" text; its value says "N mẫu". The missing-cost chip keeps today's rule: shown when some (not all) products
  lack a cost; when none has a cost the value is "—" and the orange "Chưa có sản phẩm nào có giá vốn" box explains.
