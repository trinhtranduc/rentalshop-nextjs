# Plan — #1744

Status: in-progress

1. `prisma/schema.prisma`: 3 columns. Migration SQL drafted in the scratchpad (new migration files are hook-blocked);
   the owner places it before merge. Local runs use `prisma db push`. (`db-migration`)
2. `packages/database/src/order.ts`: whitelist, selects (orderSelect, findByIdDetail, findByIdOptimized,
   findManyLightweight) and mappings; list filter `itemsReceived`.
3. `packages/database/src/outlet-operations.ts`: `splitReceived` option, `itemsReceived` list.
4. `apps/api/lib/items-received.ts`: parse + check the PUT keys (pure, tested). Route `orders/[orderId]` PUT uses it;
   GET/PUT answers carry the fields. `orders/route.ts` + `ordersQuerySchema`: `itemsReceived` param.
   `analytics/outlet-operations/route.ts`: capability `items-received`. `client-capabilities.ts`: new token.
5. Error code `RETURN_NOTE_REQUIRED` in `locales/*/errors.json` and the mobile catalogs. (`i18n-keys`)
6. Tests: `tests/api/items-received.test.ts` (S2–S5), outlet-operations split (S8). (`api-compat-review`)
7. iOS: model fields, capability token, return sheet, detail, Việc cần làm group, chip, late, quick buttons. Strings
   in en / vi-VN (append safely).
8. Run locally: seed DB, db push, API, simulator; screenshot each case; publish to the mockup page.
9. Android + web parity (after the owner checks the iOS screenshots). LOG row in `.agent/api-changes/LOG.md`.

Verify: `npx tsc --noEmit -p apps/api/tsconfig.json`, `yarn --cwd tests test items-received outlet-operations`,
iOS build, Android `assembleDebug`, web type-check.
