# Plan — Admin can correct a subscription's end date

Issue: #1704 · Status: approved · Spec: ./spec.md

## Steps

1. Extract what `SubscriptionForm.handleSubmit` sends into `subscriptionFormSubmitData(form, mode)` in
   `subscription-dates.ts`, same behavior (refactor).
2. Failing test: edit-mode form with End Date moved earlier → `pickEditableSubscriptionFields` writes the new end.
   Commit alone, then `FIX_MODE=1`.
3. Fix: edit mode maps `startDate` / `endDate` to `currentPeriodStart` / `currentPeriodEnd`; edit mode stops
   re-deriving dates on status / plan / start change.
4. Verify: `yarn --cwd tests test subscription-dates subscription-update-fields`, full `tests` suite,
   `yarn lint`, type-check `packages/ui` and `apps/admin`.

## Files

- `packages/ui/src/components/features/Subscriptions/components/subscription-dates.ts` — helper
- `packages/ui/src/components/features/Subscriptions/components/SubscriptionForm.tsx` — use helper, no auto dates in edit
- `tests/packages/ui/subscription-dates.test.ts` — cases

## Risks

- An admin who changes status on Edit now keeps the stored dates instead of a (never-saved) +1 month preview.

## Rollback

Revert the PR; the API is untouched.
