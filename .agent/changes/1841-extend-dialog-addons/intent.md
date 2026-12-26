# Extend dialog: each add-on's price and whether it renews

Issue: #1841 · Author: coding agent · Status: implemented, in review · Created: 2026-12-26

## Problem

The admin **Extend Subscription** dialog (`SubscriptionExtendDialogEnhanced.tsx`) shows an "Active Addons (N)" box
that sums the limits of the add-ons that still count. It shows no price and says "Addons will remain active after
extension" for every add-on. The extension price (`GET /api/subscriptions/[id]/extend/calculate`) only charges the
add-ons that renew (`addonRenewalLines`, #870): an add-on whose price-list row is paused, one marked to remove at
period end, or one whose end has passed is not renewed and ends at its date (`applyRenewal`).

Reported case: TARASTORE's Chấm công row was "Tạm tắt": the dialog said it stays active, add-ons added 0đ, and the
owner could not see why.

## Proposed outcome

- Each add-on row shows name / kind and quantity, the price it adds to this extension (0đ shown), and "Renews" or
  "Ends <date> · <reason>".
- Calculation Details lists the renewed add-on lines and the subtotal; the total line reads plan + add-ons = total.
- The note under the add-ons is true for the case (all renew, or names the ones that do not).

## Affected users and systems

`ADMIN`, `OPS` in apps/admin (the dialog lives in `packages/ui`). API: one additive field on the calculate route
(admin-only). No iOS / Android caller.

## Constraints

- No change to price or renewal rules; no migration; additive response field only.
- Keep it simple: no new screen, the dialog's English text (it has no i18n keys).

## Open questions

- None.

## Decision log

- 2026-12-26 — the owner asked for this ("làm luôn", keep it simple); relayed in the task brief to the agent.
- 2026-12-26 — an add-on that already ended is listed only when it ended inside the current period, so add-ons that
  ended periods ago do not clutter the dialog (agent proposal, open to the owner's review in the PR).
- 2026-12-26 — the dialog builds the add-on rows from the calculate response, so the rows and the price come from one
  call; the separate add-on list fetch is dropped (agent proposal).
