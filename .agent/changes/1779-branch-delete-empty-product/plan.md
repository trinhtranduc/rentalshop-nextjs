# Plan — Branch roles delete a product no other branch holds

Issue: #1779 · Status: in-progress · Spec: ./spec.md

## Steps

1. Test first (skill `bug-fix-tdd`): #1779 cases in `tests/api/product-branch-rules.test.ts` (DELETE and batch-delete,
   one-branch shop, own row 0 units). Update the #825 expectations in `tests/api/product-branch-rules.test.ts` and
   `tests/api/product-soft-delete.test.ts` that pinned 403. Commit alone, then `FIX_MODE=1`.
2. `apps/api/app/api/products/[id]/route.ts` DELETE and `apps/api/app/api/products/batch-delete/route.ts`: drop the
   `holdsStockAt` own-outlet check; keep `otherOutletsHolding`.
3. `.agent/api-changes/LOG.md` row (skill `api-compat-review`); the compat table is in the issue.

## Verify

```bash
yarn --cwd tests test product-branch product-soft-delete product-listing-rules products-auto-list
npx tsc --noEmit -p apps/api/tsconfig.json   # changed files only; dev has older errors
```

## Rollback

Revert the commit.
