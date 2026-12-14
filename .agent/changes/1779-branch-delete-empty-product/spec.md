# Spec — Branch roles delete a product no other branch holds

Issue: #1779 · Status: in-progress · Intent: ./intent.md

## Behavior

1. `DELETE /api/products/[id]` by `OUTLET_ADMIN` / `OUTLET_INVENTORY`: allowed when no outlet other than the caller's
   has stock > 0, units on rent, or an open (RESERVED / PICKUPED) order line of the product. The caller's own row may be
   0, missing, or unlisted.
2. Otherwise 409 `PRODUCT_HELD_BY_OTHER_OUTLETS` with `data.outlets` and `data.messageParams.outlets`, as today.
3. `POST /api/products/batch-delete`: the same rule per product; products held elsewhere are reported per product
   (409 when every product is), as today.
4. Unchanged: `OUTLET_STAFF` 403 `PRODUCT_DELETE_MERCHANT_ONLY`; another merchant's product 403; open orders 409
   `PRODUCT_HAS_OPEN_ORDERS`; `MERCHANT` / `ADMIN` delete as before.

## Out of scope

Edit rules (`holdsOrListsAt`, #1341), the app screens, the error text.

## Acceptance

- [ ] `tests/api/product-branch-rules.test.ts` (#1779 cases) reproduces the one-branch 0-unit case and passes after the fix
- [ ] The two #825 tests that pinned the 403 now expect the new answers (owner decision 2026-12-14)
