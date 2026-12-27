# Plan — #1831

Skills: api-compat-review, i18n-keys, verify-change.

1. Failing tests first (committed alone): `tests/admin-active-outlet.test.ts`, `tests/api/admin-active-outlet-auth.test.ts`.
2. `packages/auth/src/active-outlet.ts`: add OUTLET_ADMIN. `packages/auth/src/core.ts` + `types.ts`: `homeOutletId`. `apps/api/lib/outlet-grants.ts`: `scopeWithGrant` reads it.
3. `packages/utils/src/core/active-outlet.ts`: add OUTLET_ADMIN to the web working roles.
4. Web: extract the switch into `useOutletChoice`, used by the top bar and by a `BranchPicker` on Sản phẩm.
5. Update the tests that said "OUTLET_ADMIN ignores the header" (#1829) to the new rule.
6. `.agent/api-changes/LOG.md` row; locale keys if any; PR in Vietnamese with the compatibility table.
7. Verify: jest (TZ=UTC and TZ=Asia/Ho_Chi_Minh), client tsc, headed browser run on an own DB.
