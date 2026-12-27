# Spec — #1831

Status: accepted

1. `resolveActiveOutlet` accepts OUTLET_ADMIN like staff and kho: a granted outlet becomes the request outlet; an outlet outside the grant is 403 `OUTLET_OUTSIDE_GRANT`; no header keeps home. MERCHANT, ADMIN, OPS ignore the header.
2. `authenticateRequest` sets `user.homeOutletId` (the stored outlet) only when the request outlet differs from it.
3. `scopeWithGrant` builds `managedOutletIds` from `homeOutletId ?? scope.outletId` plus the extras, so an admin who picked outlet 3 still manages users of outlet 1.
4. Web: `isWorkingRole('OUTLET_ADMIN')` is true, so `authenticatedFetch` sends the saved outlet and the top-bar switcher shows for admins with 2+ outlets.
5. Sản phẩm shows a "Chi nhánh" select for those three roles with 2+ outlets (list from the profile `managedOutlets`). Choosing runs the same switch as the top bar (confirm when a draft cart exists, save, reload).
6. MERCHANT / ADMIN keep their own outlet filter (`?outlet=`); nothing changes for them.

Out of scope: iOS / Android; notifications of a granted outlet; staff detail page listing the grant.
