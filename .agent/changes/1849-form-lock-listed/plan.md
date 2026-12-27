# Plan — #1849

Status: in-progress

1. Tests first: the route tests (`tests/api/product-branch-rules.test.ts`, `tests/api/products-auto-list.test.ts`) and
   BF-BRANCH-26 (`tests/e2e/business/branches.e2e.test.js`, catalogue row) expect 200 for a product the branch neither
   holds nor lists; drop the `holdsOrListsAt` unit block; web `validateForm` 0-unit tests. Commit them failing.
2. API: remove the hold / list refusal in `apps/api/app/api/products/[id]/route.ts` and `holdsOrListsAt` in
   `apps/api/lib/product-branch-rules.ts`. LOG row in `.agent/api-changes/LOG.md`.
3. Web: `locked = sharedLocked` in `ProductFormPage.tsx`; drop `branchMayEditShared`; `validateForm(…, { isEdit })`.
4. Verify: the four Jest files, `yarn --cwd tests test product`, client and API type-check of the changed files, headed
   Chrome as OUTLET_ADMIN on a local stack (a 0-unit product hidden at the branch: unlocked, a rename saves).
