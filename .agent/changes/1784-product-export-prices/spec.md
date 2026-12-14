# Spec — Product export has every price type

Issue: #1784 · Status: in-progress · Intent: ./intent.md

## Behavior

1. Columns: `[Merchant] Name, Barcode, Category, Description, [Outlet], Stock, Renting, Available, Rent Price,
   Per-rental Price, Per-day Price, Day-block Price, Default Pricing, Sale Price, [Cost Price], Deposit, Created At,
   Updated At`. Merchant and Outlet as today; Cost Price only with `products.manage`.
2. With pricing options: Per-rental = active FIXED option price, Per-day = active DAILY option price, Day-block = the
   BLOCK option as text, Default Pricing = the default option's type (`Per rental`, `Per day`, `Day block`).
3. Without options (old products): `pricingType` DAILY puts `rentPrice` in Per-day, otherwise in Per-rental (missing type
   = FIXED); Default Pricing follows it.
4. Day-block text: `1 day: 80000; 2 days: 100000; 3 days: 120000; +20000 per extra day`. A start day N > 1 makes the
   first entry `1-N days`. HOLD_LAST ends with `same price after`. No tiers = empty.
5. Sale Price empty when the product is not for sale (null); 0 is written.
6. CSV has the same headers and values; text cells that can hold commas are quoted.

## Out of scope

Import, header translation, the old "Rent Price" column (unchanged).

## Acceptance

- [ ] `tests/api/product-export-prices.test.ts` green (real route and Excel builder, xlsx parsed back)
