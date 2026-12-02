# Admin can correct a subscription's end date

Issue: #1704 · Author: Trinh Tran · Status: approved · Created: 2026-12-02

## Problem

The owner extended a Basic subscription to 12/04/2027 by mistake and could not set it back.
Extend → Custom Date only allows days from the current end onward (by design, the API refuses a shorter
extension). The Edit Subscription page shows an End Date field, but saving it does nothing: the form edits
`endDate` while the body still carries the old `currentPeriodEnd`, and `PUT /api/subscriptions/[id]`
writes only `currentPeriodStart` / `currentPeriodEnd` (#796). Same for Start Date.

## Proposed outcome

On `/subscriptions/[id]/edit` the Start Date and End Date shown are what Update saves. An admin who moves
End Date earlier sees the subscription end on that day.

## Affected users and systems

`ADMIN` / `OPS` in `apps/admin`; `packages/ui` SubscriptionForm. No API, no mobile, no schema.

## Constraints

- No API change: the route already accepts `currentPeriodEnd`.
- Create mode unchanged.
- Edit mode must not silently move dates: today a status / plan / start change re-derives End = Start + 1 month
  on screen (never saved). Once dates are saved, that re-derivation is switched off in edit mode.
- A Payment written by the mistaken extension stays; removing it is a separate decision.

## Decision log

- 2026-12-02 — fix the Edit page instead of letting Extend go backwards (Extend means paying for more time).
