# Plan — Admin corrects a subscription end date back

Issue: #1741 · Status: in-progress · Spec: ./spec.md

## Steps

1. `apps/api/lib/subscription-end-correction.ts`: pure `endCorrection(row, newEnd, now)` → `{ ok, data, daysRemoved }`
   or `{ ok: false, code: 'INVALID_DATE_RANGE' }` (spec 2, 4, 5, 6), reusing `isRunningStoreSubscription` / `creditMs`
   from `lib/plan-renewal.ts` and `civilDaysBetween`.
2. `apps/api/app/api/subscriptions/[id]/extend/route.ts`: branch on `body.correction === true` before the
   "must be in the future" check; update row, write the activity, answer (spec 3, 7). The old path is untouched.
3. `packages/ui/.../subscription-dates.ts`: `isEndCorrection(key, currentPeriodEnd, now)` and `correctionDaysRemoved`.
4. `SubscriptionExtendDialogEnhanced.tsx`: drop `min`, correction box, hide price / method / email, button text,
   `onConfirm` data gets `correction` (spec 8).
5. Callers: `apps/admin/app/subscriptions/[id]/page.tsx`, `apps/admin/app/subscriptions/page.tsx`,
   `MerchantPlanManagement.tsx` + `apps/admin/app/merchants/[id]/page.tsx`; `subscriptionsApi.extend` type (spec 9).
6. Shop web history: `apps/client/app/settings/subscription-model.ts` case `subscription_end_corrected` (spec 10).
7. Tests: `tests/api/subscription-end-correction.test.ts`, a case in `tests/web-subscription-model.test.ts`.
8. `.agent/api-changes/LOG.md` row.

Skills: `api-route-standard`, `timezone-dates`, `api-compat-review`.

## Verify

- `cd tests && TZ=UTC npx jest subscription-end-correction subscription-dates admin-subscription web-subscription-model` and the same with `TZ=Asia/Ho_Chi_Minh`.
- `npx eslint` on changed files; `npx tsc --noEmit -p apps/api/tsconfig.json`, `-p apps/admin/tsconfig.json`, `-p packages/ui/tsconfig.json` (compare with dev baseline).
- Admin on a local API + own DB copy, headed Chrome: correct a future end to a past day.

## Files

- `apps/api/lib/subscription-end-correction.ts` — new pure rules
- `apps/api/app/api/subscriptions/[id]/extend/route.ts` — correction branch
- `packages/ui/src/components/features/Subscriptions/components/subscription-dates.ts` — day helpers
- `packages/ui/src/components/features/Subscriptions/components/SubscriptionExtendDialogEnhanced.tsx` — UI
- `packages/ui/src/components/features/Merchants/components/MerchantPlanManagement.tsx`, `apps/admin/app/**` — pass the flag
- `packages/utils/src/api/subscriptions.ts` — request type
- `apps/client/app/settings/subscription-model.ts` — shop history line
- `tests/api/subscription-end-correction.test.ts`, `tests/web-subscription-model.test.ts`, `.agent/api-changes/LOG.md`

## Risks

- Admin-only route; old apps never call it. Without the flag nothing changes.
- A correction into the past cuts the shop's access at once (intended; the dialog says so).

## Rollback

Revert the PR. Corrected rows keep their dates (they are plain dates); no schema change.
