# Branch roles delete a product no other branch holds

Issue: #1779 · Author: agent · Status: in-progress · Created: 2026-12-14

## Problem

A shop with one branch: an Outlet admin or Nhân viên kho taps Xóa on a product with 0 units and gets
"Sản phẩm này không có ở chi nhánh này." (403 `PRODUCT_NOT_AVAILABLE_AT_OUTLET`, iOS screenshot 14/12). The #825
rule lets these roles delete only a product their branch holds (units on the shelf or on rent); a 0-unit row does not
count, so nobody but the owner can delete a sold-out product, even in a one-branch shop.

## Proposed outcome

`OUTLET_ADMIN` / `OUTLET_INVENTORY` delete a product when no other branch holds it (stock, units on rent, or an open
order there). A one-branch shop can always delete (open orders still block it). Another branch that holds it still
gives 409 `PRODUCT_HELD_BY_OTHER_OUTLETS` with its name. Same for `DELETE /api/products/[id]` and batch-delete.

## Affected users and systems

`OUTLET_ADMIN`, `OUTLET_INVENTORY`; `api` only (iOS, Android and web call the same routes).

## Constraints

No migration, no response shape change. `OUTLET_STAFF` stays 403 `PRODUCT_DELETE_MERCHANT_ONLY`; `MERCHANT` unchanged;
open orders stay 409 `PRODUCT_HAS_OPEN_ORDERS`.

## Open questions

None.

## Decision log

- 2026-10-11 — Branch roles delete only products their outlet holds and no other outlet holds (owner, #825).
- 2026-12-14 — Drop "their outlet holds"; keep "no other outlet holds" (owner: "chốt").
