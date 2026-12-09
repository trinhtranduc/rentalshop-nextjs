# Spec — Vốn hàng

Issue: #1745 · Status: in-progress · Intent: ./intent.md

## Behavior

1. `GET /api/analytics/stock-value` answers for MERCHANT (all outlets of the shop, or `outletIds=1,3` of its own) and
   OUTLET_ADMIN (own outlet; `outletIds` ignored). Every other role gets 403.
2. Units of a product = Σ `OutletStock.stock` over the outlets in scope (rented units included).
3. Cost of a product = `costPrice` when > 0, else "missing" (`null`). Cost total = cost × units. A product with a
   missing cost is not added to the total and is counted in `missingCostCount`.
4. Earned = Σ `OrderItem.totalPrice` over orders with `orderType = RENT`, `status ∈ {PICKUPED, RETURNED}`,
   `deletedAt = null`, at an outlet in scope, from the shop's start (no date range). A RESERVED, CANCELLED or SALE order
   adds nothing. Deposit, collateral and fees are not item totals, so they are not counted.
5. Products with `deletedAt` are left out. Hidden products (`isActive = false`) count. A product with 0 units and 0
   earned in scope is left out.
6. Rows sort by cost total, high first. Products with a missing cost come last, by earned (high first), then by name.
7. `summary` covers every row, not only the page: `productCount`, `unitCount`, `costTotal`, `missingCostCount`,
   `rentEarned`.
8. `productId=<id>` returns that product only (the product detail box). It returns no row when the product is outside
   the scope or has no units and no earned money.
9. iOS and Android: Cài đặt › Quản lý shows "Vốn hàng" as the last row for MERCHANT and OUTLET_ADMIN only. The screen
   shows the summary and the rows, as in the mockup. The owner of a shop with 2 or more outlets gets a branch picker.
   Tapping a row opens Chi tiết sản phẩm.
10. Product detail on iOS, Android and web: under the stock line, a box with "Tổng vốn" ("n cái × cost", total, or
    "chưa nhập giá vốn") and "Đã cho thuê được". It is shown for the same roles, with the same scope as the stock line.
11. Web: the Sản phẩm page tab row gets "Vốn hàng" for the same roles. It has 3 tiles and a table (Sản phẩm, Số cái, Giá
    vốn 1 cái, Tổng vốn, Đã cho thuê được) with a totals row and a branch picker for the owner. There is no new menu item.

## Out of scope

Date ranges, export, charts, sale revenue, cost of sold goods, per-outlet cost prices, admin (system) view.

## API and data

New route only (additive). Response `data`:
`{ summary: { productCount, unitCount, costTotal, missingCostCount, rentEarned }, items: [{ id, name, image, category,
units, costPrice, costTotal, rentEarned }], page, limit, total, totalPages }`. Numeric product `id`. `costPrice` and
`costTotal` are `null` when the cost is missing. Query: `outletIds`, `productId`, `page` (1), `limit` (50, max 200).

## Acceptance

- [x] Behaviors 1–8: `tests/api/stock-value.test.ts` (pure computation + route roles)
- [x] 9–10: iOS unit tests (`StockValueLogic`), UI screenshots; Android unit tests; web model test (`tests/web-stock-value.test.ts`), web run in Chrome for owner, branch manager and staff
- [x] Strings: iOS 12 lproj, Android values + values-*, web locales (`products.web.value`, `common.shell.crumbs.value`)
- [x] Cancelled orders excluded (behavior 4); role limits hold (behavior 1)
