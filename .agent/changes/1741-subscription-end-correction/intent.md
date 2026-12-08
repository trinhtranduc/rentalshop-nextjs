# Admin corrects a subscription end date back (past included) from the Extend dialog

Issue: #1741 · Author: Claude (for the owner) · Status: in-progress · Created: 2026-12-08

## Problem

An admin who extends a subscription by mistake (end 12/03/2027, extended 30 days to 12/04/2027) cannot undo it from the
**Extend Subscription** dialog:

- **Custom Date** greys out every day before the current end (`min={minEndKey}`, `SubscriptionExtendDialogEnhanced.tsx`).
- `POST /api/subscriptions/[id]/extend` refuses an earlier end with `INVALID_EXTENSION_DURATION` and a past end with
  `INVALID_END_DATE`.

The Edit page can move the end since #1704, but leaves no history line, and admins look for it in Extend.

## Proposed outcome

- Custom Date accepts any day. A day before the day an extension counts from (the current end, or today when the plan
  has already ended) switches the dialog to a **correction**: button "Correct End Date", no price, no method, no email,
  and a line saying the end moves from X to Y (N days earlier), plus "the plan ends now" when Y is already past.
- The API takes `correction: true`: it sets `currentPeriodEnd` to 23:59:59.999 Vietnam time of the chosen day, writes
  no Payment, sends no email, leaves add-ons alone and logs a `subscription_end_corrected` activity.
- A corrected end in the past leaves the subscription exactly like one that ran out: `status = EXPIRED`, as
  `packages/middleware/src/subscription-manager.ts` writes when it sees a lapsed end. Everything still reads
  `currentPeriodEnd` for access.
- Without the flag the route is unchanged.

## Affected users and systems

`ADMIN`, `OPS` (admin app: subscription page, subscription list, merchant page). API route
`POST /api/subscriptions/[id]/extend`. Subscription row and `SubscriptionActivity`. Mobile apps only read
`GET /api/subscriptions/status` (unchanged; a past end shows as expired, as for any lapsed plan).

## Constraints

- No migration, no new error code (reuse `INVALID_DATE_RANGE`).
- Store / Polar plan still running: subtract the removed time from the credit (`storeBonusMs`, floor 0); never call
  the store. Leave the fake "Refund" button and the money a mistaken extension recorded alone.
- Vietnam civil days (`timezone-dates`), tests under `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`.

## Open questions

- None.

## Decision log

- 2026-12-04 — Proposed: let Custom Date pick an earlier day as "Sửa ngày hết hạn", price 0, no money, no email, a history line (Claude).
- 2026-12-08 — Owner: "cho phép chọn lại ngày end ở quá khứ" → accepted, past days included.
- 2026-12-08 — An explicit `correction: true` flag (not "any earlier date") so a client that sends an earlier date by mistake still gets the old error (Claude).
- 2026-12-08 — The shop's web history shows a correction as "Cập nhật gói · đến <new end>" with existing keys, so the shop does not keep seeing only the mistaken "Gia hạn N ngày" line (Claude).
