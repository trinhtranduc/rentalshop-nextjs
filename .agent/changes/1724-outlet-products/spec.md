# Spec #1724

1. `GET /api/public/[tenantKey]/products?outletId=N`: when N is an active outlet of this shop, only products with an
   `OutletStock` row at N (stock 0 included) — `db.products.search({ outletId })`. `pagination.total` counts the same set.
   N missing, not a positive integer, inactive, or another shop's: ignored, same answer as before.
   Response fields unchanged.
2. Server page `/[tenantKey]/products`: sends `?outlet=` as `outletId`. With 2+ branches, the branch the header shows is
   `pickOutlet(orderOutlets(outlets), ?outlet)` (main branch when absent or unknown); if the first answer was not for
   that branch, fetch again with it (`listOutletId`). One branch: no `outletId` (as today).
3. Switching branch (header picker, cart "Đổi", saved cart's branch on load): `router.replace` to the same path with
   `?outlet=` (main branch drops it, as #1643) and without `page`; category and search stay; no scroll jump. While the
   new list loads the grid is dimmed (`useTransition`).
4. Unchanged: cart, "Còn n" (already per branch, #1722), image search, iOS / Android.
