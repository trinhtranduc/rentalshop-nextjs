# Plan — Outlet grants for OUTLET_ADMIN

Issue: #1763 · Status: in-progress · Spec: ./spec.md

## Steps

1. `.agent/api-changes/LOG.md`: a `planned` row (skill `api-compat-review`).
2. Schema (skill `db-migration`): `UserOutletGrant` in `prisma/schema.prisma`, relations on `User` and `Outlet`. The
   migration file is hook-blocked for agents: generate the SQL with `prisma migrate diff`, dry-run it on an own local
   database, and the owner places `prisma/migrations/20261213120000_user_outlet_grants/migration.sql` before the PR.
3. `packages/database/src/user-outlet-grant.ts`: `extraOutletIds(userIds)` and `replaceExtraOutlets(userId, ids)`, on
   `db.userOutletGrants`. `db.users.search` accepts `outletIds`.
4. `apps/api/lib/outlet-grants.ts` (pure rules + loaders): grant of a user, the caller's scope with its grant,
   `planGrantChange` for create/update, `withManagedOutletIds` for answers, the `managedOutletIds` body schema.
5. `apps/api/lib/user-scope.ts`: `canAccessUser` and `isAllowedPlacement` use the caller's grant for `OUTLET_ADMIN`.
6. Routes: `users` (GET/POST/PUT), `users/[id]` (GET/PUT/DELETE), `users/[id]/permissions`, `users/[id]/change-password`,
   `users/[id]/restore`, `users/export`, `users/permissions/bulk`, `merchants/[id]/users` (GET/POST),
   `merchants/[id]/users/[userId]` (GET/PUT/DELETE), `users/profile` (GET). Skill `api-route-standard`.
7. Shop web: `apps/client/app/users/staff-form-model.ts` (grant chips, outlet choices for an outlet admin, payloads),
   `add/page.tsx`, `[id]/page.tsx`, role card copy.
8. Strings (skill `i18n-keys`): `locales/*/users.json` keys for the grant field and the role card; `MANAGED_OUTLETS_INVALID`
   in every `locales/*/errors.json`.
9. Tests: `tests/outlet-grant-rules.test.ts` (pure), `tests/api/outlet-admin-grant.test.ts` (routes), existing route tests'
   database mocks get `userOutletGrants`, `tests/web-users-form.test.ts`.

## Verify

```bash
yarn db:generate
npx tsc --noEmit -p apps/api/tsconfig.json
npx tsc --noEmit -p apps/client/tsconfig.json
yarn --cwd tests test outlet-grant outlet-admin-grant user-route-scope web-users-form locales-valid-json locales-complete no-raw-server-errors
```

Browser (headed): merchant grants an outlet admin two outlets; that admin adds a staff user on the second outlet; the form
offers no third outlet and no grant field; old flow with a one-outlet admin unchanged.

## Rollback

Revert the deploy. The table is unused without the code; `outletId` was never rewritten.
