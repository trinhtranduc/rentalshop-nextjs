# Plan — Product export has every price type

Issue: #1784 · Status: in-progress · Spec: ./spec.md

## Steps

1. `apps/api/lib/product-export-prices.ts`: pure `exportPrices(product, canViewCostPrice)` and `dayBlockText(option)`.
2. `apps/api/app/api/products/export/route.ts`: `hasPermission(user, 'products.manage')`, new row fields and columns
   (Excel and CSV).
3. `tests/api/product-export-prices.test.ts`.
4. `.agent/api-changes/LOG.md` row (skill `api-compat-review`; the compat table is in the issue).

## Verify

```bash
yarn --cwd tests test api/product-export-prices
npx tsc --noEmit -p apps/api/tsconfig.json   # changed files only
```

## Rollback

Revert the commit.
