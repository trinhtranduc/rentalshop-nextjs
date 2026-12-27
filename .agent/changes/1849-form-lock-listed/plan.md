# Plan — #1849

Status: in-progress

1. Failing test in `tests/web-products-form.test.ts`: `branchMayEditShared` matches `holdsOrListsAt` for each case in the
   spec, including the reported one (one branch, stock 0, listed). Commit it (bug-fix-tdd).
2. Add `branchMayEditShared` to `form-model.ts`; use it for `locked` in `ProductFormPage.tsx`.
2b. Second failing test, then `validateForm(form, { …, isEdit })`: no `stockRequired` on edit (spec 4).
3. Verify: `yarn --cwd tests test web-products-form product-branch`, client type-check of the changed files, and a headed
   Chrome check on a local stack as OUTLET_ADMIN (product with 0 units at the branch, listed: the form opens unlocked and
   a name change saves).
