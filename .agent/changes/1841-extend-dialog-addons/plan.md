# Plan — Extend dialog: each add-on's price and whether it renews

Issue: #1841 · Status: implemented · Spec: ./spec.md

## Steps

1. `packages/utils/src/core/addon-pricing.ts`: pure `addonExtensionLines({ items, catalog, now, periodStart,
   oldPeriodEnd, extensionDays, selectedIntervalDays, interval })` built on `addonRenewalLines`; export it.
2. `apps/api/app/api/subscriptions/[id]/extend/calculate/route.ts`: read the shop's add-on rows, add `addonLines`.
   Nothing else in the response changes.
3. `packages/ui/.../Subscriptions/components/extend-addon-lines.ts`: pure text helpers (label, status, note, formula
   lines).
4. `SubscriptionExtendDialogEnhanced.tsx`: rows from `calculation.addonLines`, header subtotal, true note, formula
   steps 3–4; drop the separate add-on fetch.
5. Tests: utils helper, UI helpers, route (new key present, old keys unchanged). TZ=UTC and TZ=Asia/Ho_Chi_Minh.
6. `.agent/api-changes/LOG.md` row (status `dev`).
7. Verify: `yarn --cwd tests test ...`, `npx tsc --noEmit` for api, admin, ui, utils; headed Chrome on a local copy
   of the DB with a renewed paid add-on, a paused-row add-on, and an old add-on without a row.

Skills: `api-compat-review`, `timezone-dates` (no new day logic), `api-route-standard` (route already follows it).

## Files

- `packages/utils/src/core/addon-pricing.ts` — helper (already exported through `core/index.ts`)
- `packages/utils/src/api/subscriptions.ts` — optional `addonPrice`, `addonLines` on the client's response type
- `apps/api/app/api/subscriptions/[id]/extend/calculate/route.ts` — new field
- `packages/ui/src/components/features/Subscriptions/components/extend-addon-lines.ts` — text helpers
- `packages/ui/src/components/features/Subscriptions/components/SubscriptionExtendDialogEnhanced.tsx` — dialog
- `tests/packages/utils/addon-extension-lines.test.ts`, `tests/packages/ui/extend-addon-lines.test.ts`,
  `tests/api/addon-renewal-rules-routes.test.ts` — tests
- `.agent/api-changes/LOG.md` — row

## Risks

- None expected for installed apps (admin-only route, additive key). A stale admin tab ignores the key.
- Display only: if a line price and the subtotal differ by rounding, the subtotal (the charged number) is shown.

## Rollback

Revert the PR. No data or schema change.
