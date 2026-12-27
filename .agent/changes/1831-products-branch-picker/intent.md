# Intent — #1831

Status: accepted

## Problem
The Sản phẩm page lets only MERCHANT and ADMIN pick a branch. An OUTLET_ADMIN granted several outlets (#1763) always sees the home outlet's products. Staff and kho (#1829) pick the outlet in the top bar, not on the page that needs it.

## Outcome
- Sản phẩm has a "Chi nhánh" select for OUTLET_ADMIN, OUTLET_STAFF and OUTLET_INVENTORY who hold two or more outlets.
- Picking is the same as the top-bar switch (#1829): the whole web session works in that outlet.
- An OUTLET_ADMIN uses the same `X-Active-Outlet-Id` header, limited to the grant read from the database.
- User management of an admin still reaches every granted outlet, home included.

## Constraints
- Web only. Installed apps send no header and stay on the home outlet.
- Additive API: no field removed or retyped. No schema change, no migration.
- Built on #1829 (PR #1830).

## Owner answers
- 2026-12-25: "Cả outlet admin và nhân viên, ngay trên trang Sản phẩm".

## Added 2026-12-25 (same issue)
- The branch picker moved from the top bar into the shop card of the sidebar (whole card, chevron centred); the top-bar select is gone (it was a duplicate).
- Screens that filtered by the stored branch now read the picked one (`asWorkingUser` / `useWorkingUser`): product detail stock table, product form (a stock save at the picked branch was refused by the API), import, attendance outlets, sidebar branch name.
- Nhân viên list shows every branch a user works in (`managedOutletIds`), one per line.
