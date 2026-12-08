# Spec — Admin corrects a subscription end date back

Issue: #1741 · Status: in-progress · Intent: ./intent.md

## Behavior

Base instant = the later of the stored `currentPeriodEnd` and now (the instant an extension counts from, #779).

1. `POST /api/subscriptions/[id]/extend` without `correction: true` behaves exactly as before (same checks, codes, payment, email).
2. With `correction: true` and a valid `newEndDate` that is **at or before** the base instant and **after**
   `currentPeriodStart`, the API sets `currentPeriodEnd = newEndDate` and answers 200 with the subscription and
   `correctionDetails { previousEndDate, newEndDate, daysRemoved }`.
3. A correction never creates a Payment, never sends an email, never touches add-ons, ignores `amount`, `method`, `sendEmail`.
4. A correction whose new end is at or before now sets `status = 'EXPIRED'`; otherwise the status is kept.
5. A correction of an App Store / Google Play / Polar plan still running keeps the store fields and lowers
   `storeBonusMs` by the time removed (stored end − new end), never below 0. Other plans keep their billing fields.
6. With `correction: true`, a new end after the base instant, or at / before `currentPeriodStart`, answers
   400 `INVALID_DATE_RANGE` and changes nothing.
7. Each correction writes one `subscription_end_corrected` activity: description
   `Subscription end date corrected from <old VN day> to <new VN day> (<N> day(s) earlier)`, metadata with the previous
   and new end, `daysRemoved` (Vietnam civil days), the note, who did it.
8. Admin dialog, Custom Date: no minimum day. A day before the base day (Vietnam key) shows the correction box instead
   of the price ("End date moves from X to Y · N days earlier · No payment, no email"; "This day has passed: the plan
   ends now." when Y is before today), hides Method and "Send email", and the button reads "Correct End Date".
   Quick Extend and a day on / after the base day are unchanged.
9. The three admin callers (subscription page, subscription list, merchant page) send `correction` and show
   "End Date Corrected" on success.

10. The shop's web history (Settings › Gói dịch vụ) lists a correction as "Cập nhật gói" with "đến <new end day>" (existing keys).

## Out of scope

- Removing the Payment a mistaken extension recorded; the "Refund" button; add-on changes a mistaken extension made.
- Calling App Store / Google Play / Polar.
- A shop whose plan is already expired cannot load its history (403 from `/activities` and `/payments`, as before).

## API and data

- Request: optional boolean `correction` on `POST /api/subscriptions/[id]/extend`. Admin / OPS only (unchanged).
- Response (correction): `ResponseBuilder.success('SUBSCRIPTION_END_CORRECTED', { ...subscription, correctionDetails })`.
- Data: `Subscription.currentPeriodEnd`, `status`, `storeBonusMs`; one `SubscriptionActivity` row. No migration.

## Acceptance

- Jest: `tests/api/subscription-end-correction.test.ts` (pure rules + route with mocked db) and `tests/web-subscription-model.test.ts` green under both time zones.
- Admin in a headed browser: a subscription ending in the future corrected to a past day shows the new end, "Expired",
  the history line, and no new payment row.
