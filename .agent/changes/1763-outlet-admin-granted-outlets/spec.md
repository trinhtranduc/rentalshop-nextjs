# Spec — Outlet grants for OUTLET_ADMIN

Issue: #1763 · Status: in-progress · Intent: ./intent.md

The grant of an `OUTLET_ADMIN` = their home `outletId` plus the extra outlets stored for them (`UserOutletGrant`).
Users of other roles have no grant.

## Behavior

1. No migration backfill. An `OUTLET_ADMIN` with no stored rows has the grant `[outletId]`, so create, update, list,
   and every other user route behave as they do today until a merchant grants more.
2. `MERCHANT` of the same merchant, and platform `ADMIN` / `OPS`, set an `OUTLET_ADMIN`'s grant by sending
   `managedOutletIds` (whole list) on create or update. The list is 1–50 outlet ids, every one belongs to the user's
   merchant, and the user's (new or kept) `outletId` is in it; otherwise 400 `MANAGED_OUTLETS_INVALID`. The stored rows
   become the list minus the home outlet.
3. `managedOutletIds` is optional. Omitted, the stored rows stay. A request that only moves `outletId` keeps the extra
   outlets; the new home outlet is part of the grant by definition.
4. `managedOutletIds` sent for a user whose role (after the request) is not `OUTLET_ADMIN` is 400
   `MANAGED_OUTLETS_INVALID`. When a user stops being `OUTLET_ADMIN`, or moves to another merchant, the stored rows are
   removed.
5. An `OUTLET_ADMIN` who sends `managedOutletIds` (for any user, including themselves) gets 403 `FORBIDDEN`. They cannot
   widen their own grant or hand out one.
6. An `OUTLET_ADMIN` creates a user only on an outlet in their own grant; any other outlet is 403 `FORBIDDEN`. Omitting
   `outletId` on create still uses the actor's home `outletId`. On update an `OUTLET_ADMIN` never moves a user: an
   `outletId` in the grant is ignored (the user keeps their outlet), one outside it is 403 as today. Installed Android
   builds send the caller's own `outletId` on every edit and lock (`SettingsScreens.kt:326`, `SettingsParity.kt:730` on
   `main-real`); without this rule they would pull a granted outlet's staff to the home outlet.
7. An `OUTLET_ADMIN` who creates another `OUTLET_ADMIN` gives them no extra outlets (behavior 5 makes that automatic).
8. `OUTLET_STAFF` and `OUTLET_INVENTORY` stay on one `outletId`. Their own routes are unchanged.
9. For an `OUTLET_ADMIN` caller, every user route that compared the target's outlet with the caller's outlet now checks
   it against the caller's grant: list (`GET /api/users`, `GET /api/merchants/[id]/users`, export), read, update,
   delete, restore, password change, permissions. With a one-outlet grant the result is today's.
10. `GET /api/users?outletId=` from an `OUTLET_ADMIN` filters to that outlet when it is in the grant, else the whole grant.
11. User JSON keeps `outletId` (number). An `OUTLET_ADMIN` user object also carries `managedOutletIds` (sorted ids, home
    included) in list, read, create, and update answers. `GET /api/users/profile` for a signed-in `OUTLET_ADMIN` also
    carries `managedOutlets: [{ id, name }]`. Other roles get neither field.
12. The caller's grant is read from the database on each request; nothing in the token can widen it.

### Shop web

13. A `MERCHANT` adding or editing an `OUTLET_ADMIN` sees "Chi nhánh được quản lý" with every outlet as a chip; the home
    outlet is always selected and cannot be unselected; saving sends `managedOutletIds`. For other roles the field is
    hidden and nothing is sent.
14. An `OUTLET_ADMIN` adding a user picks the outlet among their grant (`managedOutlets` from the profile) when it has
    more than one outlet; with one outlet the form stays as today. The edit dialog shows the outlet as fixed (behavior 6).
    They never see the grant field.
15. The Quản lý chi nhánh role card says they add staff at the branches the owner gives them, not that they run every
    branch's orders.

## Out of scope

- Orders, products, calendar, analytics, and the mobile branch switcher. They stay on `user.outletId`.
- iOS and Android screens. Installed apps send `outletId` only and never `managedOutletIds`.
- The admin app's user form (the API enforces the rules for it).
- A new role, or grants for `OUTLET_STAFF` / `OUTLET_INVENTORY`.

## API and data

- Table `UserOutletGrant` (`userId`, `outletId`, `createdAt`), primary key the pair, index on `outletId`, both foreign keys
  cascade on delete. Integer ids as `User` and `Outlet` use.
- Request: optional `managedOutletIds: number[]` on `POST /api/users`, `PUT /api/users`, `PUT /api/users/[id]`,
  `POST /api/merchants/[id]/users`, `PUT /api/merchants/[id]/users/[userId]`. It is read apart from the shared zod
  schemas, so it never reaches `db.users.create` / `update`.
- Response: additive `managedOutletIds` (OUTLET_ADMIN users) and `managedOutlets` (profile of an OUTLET_ADMIN).
- New error code `MANAGED_OUTLETS_INVALID` (400), web only: installed apps never send the field. Outlet-admin refusals
  reuse `FORBIDDEN`.

## Acceptance

- [ ] Behaviors 1–12 have tests in `tests/api/outlet-admin-grant.test.ts` and `tests/outlet-grant-rules.test.ts`
- [ ] Behaviors 13–15 have pure form tests in `tests/web-users-form.test.ts` and a browser check of add and edit
- [ ] iOS and Android unchanged; old bodies (no `managedOutletIds`) give today's answers
- [ ] New strings in every web locale; `MANAGED_OUTLETS_INVALID` in every `errors.json`
