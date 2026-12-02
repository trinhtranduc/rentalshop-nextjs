# Spec — Admin can correct a subscription's end date

Issue: #1704 · Status: approved · Intent: ./intent.md

## Behavior

1. In edit mode the form submits `currentPeriodStart = startDate` and `currentPeriodEnd = endDate` (the dates
   on screen). Passed through `pickEditableSubscriptionFields`, an End Date moved earlier is the end written.
2. Saving the edit form without touching the dates writes the stored instants unchanged.
3. In edit mode, changing status, plan or start date does not change End Date / Next Billing Date on screen.
4. Create mode submits what it submits today.

## Out of scope

- Extend dialog (stays forward-only), payments / refunds, activity log for edits, Next Billing Date column.

## API and data

None. `PUT /api/subscriptions/[id]` unchanged.

## Acceptance

- [ ] 1, 2, 4: `tests/packages/ui/subscription-dates.test.ts` (`subscriptionFormSubmitData`)
- [ ] 3: code review of `SubscriptionForm.tsx` (no React test harness in `tests/`)
- [ ] No API shape or business rule change, no mobile work, no new user-facing strings
