# Spec — #1849

Status: in-progress

1. `branchMayEditShared(product, outletId)` in `apps/client/app/products/form/form-model.ts` returns the same answer as the
   API's `holdsOrListsAt(outletStock, outletId)` (`apps/api/lib/product-branch-rules.ts`) for every row shape:
   - no outlet id → false; no row at the branch → false;
   - stock > 0 or renting > 0 → true (whatever `isListed`);
   - stock 0, renting 0 → true unless `isListed === false` (a missing `isListed` counts as listed, as in the API).
2. `ProductFormPage` locks an edit for a branch role (OUTLET_ADMIN, OUTLET_INVENTORY) when `branchMayEditShared` is false,
   instead of `branchHoldsProduct`. OUTLET_STAFF stays locked (`sharedFieldsLockedFor`).
3. `branchHoldsProduct` keeps its meaning (other callers, delete).
4. Found in the browser check 27/12: `validateForm` refused a total of 0 units for everyone ("Số lượng phải lớn hơn 0"),
   so nobody could save a sold-out product on the web. The API (`totalStock` min 0), iOS and Android accept 0. On edit
   (`isEdit: true`) 0 units is valid; create keeps asking for a quantity; a negative branch quantity stays an error.

Out of scope: the API rule, the apps, delete, "no other branch holds it" (#1779 style) for edit.
