# Intent — #1836

> Superseded by #1838: the owner chose "main · loại" on every platform (25/12/2026).

Status: accepted

## Problem
A loại (child product, #1305) is named "main · loại". The web Tạo đơn cart line showed the full text.

## Outcome
The cart line of a loại shows its own name (`variantName`); plain products keep their name. Display only: the order payload does not use the line name.

## Spec
`cartNameOf(p)` in `apps/client/app/orders/create/create-model.ts`: trimmed `variantName`, else `name`. `lineFromProduct` uses it.

## Out of scope
Editing an existing order (the order item API does not select `variantName`), iOS, Android, the public shop cart.
