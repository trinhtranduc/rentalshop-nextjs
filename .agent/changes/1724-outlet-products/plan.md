# Plan #1724

1. Tests first: `tests/api/public-products-outlet-filter.test.ts` (route passes / ignores `outletId`);
   `tests/public-outlet-picker.test.ts` (`listOutletId`, `outletSearch` drops `page`).
2. API route: read `outletId`, load outlets before products, pass the filter only for an outlet of the list.
3. `lib/outlet-picker.ts`: `listOutletId`; `outletSearch` deletes `page`.
4. `products/page.tsx`: `outletId` in the fetch, second fetch when the header branch differs.
5. `PublicShop.tsx`: `router.replace` in a transition; `PublicProductGrid` gets `loading` to dim the list.
6. LOG.md row, PR with `## API compatibility`, headed Chrome check on a local API with two branches.
