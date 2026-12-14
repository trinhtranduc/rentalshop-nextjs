# OUTLET_ADMIN creates users on outlets the merchant granted

Issue: #1763 · Author: agent · Status: in-progress · Created: 2026-12-10

## Problem

Each user has one `User.outletId`. An `OUTLET_ADMIN` may create users, but `isAllowedPlacement` in `apps/api/lib/user-scope.ts` accepts only that one outlet. The shop web form does the same: `canPickOutlet` is true only for `MERCHANT` and `ADMIN`, so an outlet admin's new staff are fixed to their own outlet (`apps/client/app/users/add/page.tsx`). A shop owner cannot grant one outlet admin several branches. There is no place to store that grant.

## Proposed outcome

A merchant grants each `OUTLET_ADMIN` a list of outlets. That admin can create and assign users only on those outlets. They cannot add an outlet to their own list. The merchant is who changes the list. The role stays `OUTLET_ADMIN`. Existing admins keep today's single outlet until the merchant edits the list. A test can show a second outlet rejected for the admin and accepted for the merchant.

## Affected users and systems

- `MERCHANT` grants and edits the list.
- `ADMIN` and `OPS` keep the user-edit access they already have, so the admin app can set the same list.
- `OUTLET_ADMIN` creates `OUTLET_ADMIN`, `OUTLET_STAFF`, and `OUTLET_INVENTORY` (the roles `canAssignRole` already allows) on a granted outlet.
- `OUTLET_STAFF` and `OUTLET_INVENTORY` stay on one outlet.
- Apps: `api`, `client`, `packages/database`. The admin app keeps its form (decision log).
- Installed iOS and Android keep calling the user routes with `outletId` only.

## Constraints

- No new role.
- `User.outletId` stays a number and keeps its meaning: the home outlet installed apps already read (`CurrentOutlet.swift:92` on `release-2026-10-12.2`). The grant is a new field.
- Orders, products, calendar, and analytics stay scoped to `outletId` until the open question below is answered.
- Migration is additive: one new table, no backfill. Do not edit an applied migration.
- Role checks stay on the server. The UI only hides controls.

## Open questions

None. Answered 2026-12-13 (option A): the grant covers users only.

## Decision log

- 2026-12-10 — Owner locked the flow: an `OUTLET_ADMIN` creates users for the outlets they manage; they cannot add an outlet to their own scope or assign a user outside it; the `MERCHANT` grants and changes that list; the role stays `OUTLET_ADMIN` (owner).
- 2026-12-10 — The grant is stored per user and enforced in the user API and the user screens. Orders, products, calendar, and analytics are out of scope until the owner answers the question above (agent).
- 2026-12-13 — Option A: the grant is for creating, editing, and listing users only. Orders, products, calendar, and reports stay on `outletId`; operating every granted outlet would be a separate issue (owner: "theo A").
- 2026-12-13 — Simpler storage: the new table holds only the outlets granted beyond the home `outletId`. The grant is the home outlet plus those rows. No backfill: an admin with no rows has exactly today's single outlet (agent).
- 2026-12-13 — The admin app's user form is not changed in this issue. The API enforces the rules for every caller, so that form cannot bypass them (agent, keep it small).
- 2026-12-13 — `managedOutletIds` is read by the user routes outside the shared zod schemas, so it never reaches `db.users.create` / `update` (agent).
- 2026-12-13 — An `OUTLET_ADMIN` never moves a user on update; moving staff between outlets stays with the merchant. Old Android sends the caller's own `outletId` on every edit and lock, which would otherwise move a granted outlet's staff (agent, api-compat).
- 2026-12-13 — Found, not changed here: `DELETE /api/users` (body id) and `POST /api/users/[id]/restore` check the merchant only, not the outlet, for outlet roles. Pre-existing; a separate issue (agent).
- 2026-12-14 — A granted `OUTLET_ADMIN` sees and edits the other outlet's `OUTLET_ADMIN` too, the same as two admins of one outlet today (`canAssignRole`, `canAccessUser`). A stricter "an admin does not edit another admin" rule would apply to every outlet, as its own issue (owner: "đồng ý").
