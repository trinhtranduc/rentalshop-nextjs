# Spec — Order search without Customer joins

Issue: #1852 · Status: in-progress · Intent: ./intent.md

## Behavior

1. The customer query matches, within the merchant when one is given: accent-insensitive first / last / full name
   (`unaccent`, live customers only, as before) **or** phone / first name / last name containing the typed text
   (any customer, as the old relation filters did, case-insensitive).
2. When that query succeeds with at most 5000 customers, the conditions are the order number match plus
   `customerId IN (ids)` (no `customer` relation filter at all); with no customer match, only the order number.
3. When the query fails (no `unaccent`) the conditions are the order number match plus **one** `customer` relation
   filter whose `OR` holds phone, first name and last name for the typed and the accent-free text.
4. When more than 5000 customers match, behavior 3 applies, plus `customerId IN` the first 5000 ids (the old code
   also capped the accent-insensitive list at 5000).
5. Item and product names are still not searched.

## Out of scope

- Trigram indexes, search ranking, pool size (`PRISMA_CONNECTION_LIMIT`), Postgres settings.

## API and data

No field, parameter or schema change. Scope unchanged: the order query keeps its outlet / merchant filters.

## Acceptance

- [ ] Behaviors 1–5 covered in `tests/packages/database/order-search-products.test.ts`
- [ ] Same order ids as the old conditions on a local database for a set of terms (script output in the PR)
- [ ] No mobile change (shape unchanged)
