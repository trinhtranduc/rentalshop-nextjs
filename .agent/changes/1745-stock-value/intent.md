# Vốn hàng: số sản phẩm, tổng giá vốn, tiền đã cho thuê

Issue: #1745 · Author: agent with owner · Status: in-progress · Created: 2026-12-09

## Problem

A customer asked where to see "1,000 products, 500 million in cost, 200 million earned from rentals". No screen shows it.
The cost price (giá vốn) is entered on the product form and shown on one product's detail, but nothing adds it up.
Web › Sản phẩm shows the number of products, not units. Tổng quan shows revenue for a date range only, and its product
ranking mixes rent and sale lines.

## Proposed outcome

- Phone: Cài đặt › Quản lý gets a last row "Vốn hàng" that opens a screen with the number of products and units, the
  total cost, the products without a cost, and the money earned from rentals, then one row per product. The owner can
  pick a branch.
- Product detail (app and web): a box under the stock line, "Tổng vốn (n cái × giá vốn)" and "Đã cho thuê được".
- Web: a third tab "Vốn hàng" on the Sản phẩm page, after "Tất cả sản phẩm · N" and "Danh mục · M".

## Affected users and systems

MERCHANT (whole shop, branch picker) and OUTLET_ADMIN (own branch). Staff and inventory staff see nothing, as with the
cost price today. api (one new read route), iOS, Android, web. No schema change.

## Constraints

- Additive only: a new GET route; no existing field, rule or route changes. No migration.
- Keep it simple: no date range, no export, no charts.

## Open questions

None. Owner 09/12: placement option A, and "ok" to the 3 rules in spec.md.

## Decision log

- 09/12 Owner: on the phone, a row in Cài đặt › Quản lý, not on Trang chủ (Trang chủ is the selling screen). Product
  detail gets the per-product box. On the web, a tab in the Sản phẩm page, with no new menu item.
- 09/12 Owner "ok": the cost total is cost × units including rented units; money comes only from rentals that were
  handed over, over the shop's whole life; the owner can pick a branch, a branch manager sees only their own branch,
  and staff see nothing.
