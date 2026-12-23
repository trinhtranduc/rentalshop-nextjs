# Spec — Staff work in granted branches

Issue: #1829 · Status: accepted · Intent: ./intent.md

## Behavior
1. Grant = home `User.outletId` + extra rows in `UserOutletGrant` (table from #1763, no new migration). No row = today's single branch. Applies to `OUTLET_STAFF` and `OUTLET_INVENTORY`.
2. `MERCHANT` of the same merchant and platform `ADMIN` / `OPS` set the grant with `managedOutletIds` on user create and update, same rules as #1763 behaviors 2-4 (non-empty, outlets of that merchant, `outletId` inside the list). Omitted = unchanged.
3. `OUTLET_ADMIN` cannot send `managedOutletIds` for anyone (403 `MANAGED_OUTLETS_FORBIDDEN`, as #1763 behavior 5). An `OUTLET_ADMIN` creating staff gives grant `[outletId]`.
4. A staff user cannot change their own grant or home branch.
5. Active branch: request header `X-Active-Outlet-Id: <outlet id>`. After authentication and before `userScope` is built, if the caller is `OUTLET_STAFF` / `OUTLET_INVENTORY` and the id is in their grant (read from the database), `user.outletId` / `user.outlet` and so `userScope.outletId` become that branch for this request. Not in the grant: 403 `OUTLET_OUTSIDE_GRANT`, nothing else runs. Absent or equal to home: today's behavior. Other roles ignore the header.
6. Because scope is set in one place, every route that reads `userScope.outletId` or `user.outletId` (orders, products, availability, calendar, analytics, attendance, stock) follows the picked branch. Routes that compare the stored `User.outletId` instead are listed in plan step 2 and fixed or ruled out one by one.
7. `GET /api/users/profile`, login and user JSON add `managedOutletIds` (sorted, home included) for `OUTLET_STAFF` / `OUTLET_INVENTORY`, as #1763 does for admins. `outletId` keeps its type and meaning (home branch).
8. Web: a branch switcher in the header for a staff user with 2+ granted branches (not shown with 1). Choice kept per user in `localStorage`, default home. The web sends the header on every API call through `authenticatedFetch`. After a switch, lists reload. A draft cart is cleared after a confirm.
9. Web user form: `MERCHANT` / admins pick several branches for staff and kho users (the #1763 control for admins, extended); `OUTLET_ADMIN` still picks one branch from their grant.
10. Sales and orders created while a branch is picked carry that branch's `outletId`; reading a record of another branch the user is not granted stays "not found".

## Out of scope
- iOS and Android screens and headers.
- `OUTLET_ADMIN` working (orders, products) in several branches.
- Push notifications for a granted branch (`findActiveUserIdsForOutlet` keeps using the home branch).
- Per-branch permissions.

## API and data
- No migration. Header `X-Active-Outlet-Id` (new, optional). Additive `managedOutletIds` for staff and kho. Error `OUTLET_OUTSIDE_GRANT` already exists (#1763); `MANAGED_OUTLETS_FORBIDDEN` too. CORS allow-header list gets the new header.
- Rollback: old code ignores the table and the header.

## Acceptance
- [ ] Route tests for behaviors 1-7 and 10 (grant in, grant out, no header, other role)
- [ ] Browser check as a staff user with two branches: switch, product list, stock, create an order, order list, calendar; then as a one-branch staff (no switcher)
- [ ] Old-app proof: a request without the header returns the same as before (golden test or additive reading, `api-compat-review`)
- [ ] Strings in `locales/*` (12 languages), new error text only if a new code is added
