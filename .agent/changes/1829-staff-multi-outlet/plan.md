# Plan — #1829

Skills: api-compat-review, api-route-standard, i18n-keys, verify-change.

1. Spec accepted by the owner (open questions 1-3).
2. Inventory: `git grep` direct reads of the stored user's outlet (`user.outletId` in `apps/api/app` and `apps/api/lib`: about 18 reads in 8 files on dev). For each: follows the request user (fine after step 4) or reads the database user (fix). Write the list into this file.
3. Failing tests first (committed alone): active-branch resolution in `packages/auth` (granted, not granted, no header, other role, grant read from DB), user create/update with `managedOutletIds` for staff.
4. `packages/auth/src/unified-auth.ts` (both wrappers) + a small pure helper `resolveActiveOutlet(user, header, grant)`; the grant store is the one from `apps/api/lib/outlet-grants.ts` (move the pure part to a shared place only if the auth package needs it).
5. `outlet-grants.ts` / user routes: allow `managedOutletIds` for staff and kho roles; add the field to profile, login, user JSON.
6. Web: `useActiveOutlet`, header switcher, header in `authenticatedFetch`, reload after switch, cart confirm; staff form multi-select.
7. CORS allow-headers, `.agent/api-changes/LOG.md` row, compat table in the PR.
8. Verify: `cd tests && yarn test` (TZ=UTC and TZ=Asia/Ho_Chi_Minh), `yarn type-check`, headed browser run on an own DB (`mobile-e2e-local` seed), screenshots.

## Inventory result (step 2, done)

Direct reads of the stored outlet, `git grep` on dev (18 reads in 8 files):
- `user.outletId` in `attendance/punch`, `attendance/settings`, `attendance/context`, `attendance/outlets`, `categories`, `settings/outlet`: `user` is the request user from `authenticateRequest`, so they follow the picked outlet (attendance is ruled in: it is the picked outlet, owner decision 2).
- `build-auth-login-response.ts`, `auth/verify`, `refresh-access-token.ts`, `auth.ts`: login, token and refresh stay on the home outlet on purpose (the picked outlet is per request, never in a token).
- `users/profile`: loads the stored user, so `outlet` is home; it lists `managedOutlets` for the switcher.

Decision log
- 2026-12-23 owner agreed the 3 defaults (staff + kho, attendance follows the picked outlet, switching clears the web draft after a confirm).
- One choke point: `authenticateRequest`. No per-route change.
- A disabled outlet is not offered (switcher) and not accepted (header): `workOutletIds` reads enabled outlets only.
