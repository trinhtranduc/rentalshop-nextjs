# Spec — #1849

Status: in-progress

1. `PUT /api/products/[id]` by OUTLET_ADMIN or OUTLET_INVENTORY changes shared fields (name, prices, photos, category, …)
   of a product of its merchant whatever the stock or listing at its outlet (was 403 `PRODUCT_NOT_AVAILABLE_AT_OUTLET`
   unless the outlet held or listed it). Stock is still written only at its own outlet.
2. OUTLET_STAFF is unchanged: only its own branch stock (`sharedFieldsLockedFor`).
3. Delete is unchanged (#1779: 409 `PRODUCT_HELD_BY_OTHER_OUTLETS` when another outlet holds it).
4. The web form is locked only for OUTLET_STAFF (no "Chi nhánh của bạn chưa có sản phẩm này" for admin / kho).
5. `validateForm` with `isEdit: true` accepts 0 units; create keeps `stockRequired`; a negative branch quantity stays an error.

Out of scope: the other outlet-row check in the PUT route (a product with no row at the outlet and no stock sent for it),
the apps, removing the now unused `form.branchNotHeld` locale key.
