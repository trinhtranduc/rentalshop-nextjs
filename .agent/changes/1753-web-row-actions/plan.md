# Plan — Web order rows: "↗ Giao đồ" / "↩ Nhận trả" buttons

Issue: #1753 · Status: in-progress · Spec: ./spec.md

## Steps

1. `apps/client/app/orders/row-actions-model.ts` (new, pure): `todoRowAction`, `dayRowAction`, `rowActionHref`,
   `rowActionDialog`, `consumesAct`.
2. `tests/web-row-actions.test.ts` (new): spec 1, 4, 5, 6, 7.
3. `apps/client/app/orders/list/parts.tsx`: `RowActionButton` (link, stopPropagation, settle look); the row's action slot
   renders nothing when a row has no button.
4. `apps/client/app/orders/page.tsx`: `action` on the Việc cần làm table only.
5. `apps/client/app/calendar/calendar-model.ts`: `status` / `orderType` on `DayOrderLike`, `action` on `DayRow`.
   `apps/client/app/calendar/CalendarView.tsx`: the button next to the row link (not inside it).
6. `apps/client/app/orders/[id]/page.tsx`: one effect for `act` (settle, pickup, return), drops the param once loaded.
7. Verify, visible web run, commit `feat(client): …` with `Refs #1753`.

Domain skills: `i18n-keys` (reused keys, no new string), `timezone-dates` (no day logic added).

## Files

- `apps/client/app/orders/row-actions-model.ts` — rules
- `apps/client/app/orders/list/parts.tsx` — button, empty slot
- `apps/client/app/orders/page.tsx` — Việc cần làm buttons
- `apps/client/app/calendar/calendar-model.ts`, `CalendarView.tsx` — Lịch buttons
- `apps/client/app/orders/[id]/page.tsx` — `?act=pickup|return`
- `tests/web-row-actions.test.ts` — tests

## Verify

- `TZ=UTC yarn --cwd tests test web-row-actions web-orders web-calendar web-items-received locales-valid-json locales-complete hardcoded-vietnamese`, and with `TZ=Asia/Ho_Chi_Minh`
- `npx tsc --noEmit -p apps/client/tsconfig.json` (no error in a changed file), `npx next lint --file …`
- Headed Chrome run against a local seeded API (ports 3212 / 3216)

## Risks

- A stale `?act=` opening a dialog later: dropped once the order has loaded.
- Nested links on Lịch rows: the button sits next to the row link.

## Rollback

Revert the commit; no data or API to undo.
