# Spec — Extend dialog: each add-on's price and whether it renews

Issue: #1841 · Status: implemented · Intent: ./intent.md

## Behavior

1. `GET /api/subscriptions/[id]/extend/calculate` returns a new array `addonLines`, one entry per add-on of the shop
   that has not ended, plus those that are still switched on but whose `endsAt` passed during the current period
   (`endsAt >= currentPeriodStart`). Add-ons switched off (`isActive = false`) are not listed. Sorted by id.
2. An entry renews exactly when `addonRenewalLines` renews it (row on sale and not marked; old item without a row
   renews at its own price). Then `endReason = null`, `endsAt = null`.
3. Not renewed: `endReason` is `removeAtPeriodEnd` when marked, else `pricePaused` (row paused or missing); an add-on
   past its end has `ended`. `endsAt` = the item's `endsAt`, else the stored period end (what `applyRenewal` writes).
4. `price` = `(extensionDays / selectedIntervalDays) × cycle price of monthlyAmount` (same formula as `addonPrice`),
   rounded to 2 decimals; 0 when not renewed. Σ price of the entries = `addonPrice` up to rounding.
5. `units` = pack size × packs for the next period of a limit kind; `null` for a feature or an old item without a
   kind. `limits` = the item's five columns now. `name` = the item's name, else the price row's, else `null`.
6. Every other field of the response and the price stay the same.
7. The dialog lists each entry: label (name, `+units kind`, or the old item's limits), price (0đ shown), and
   "Renews" (green) or "Ends <date> · <reason>" / "Ended <date> · <reason>" (amber) when the date has passed.
   Reasons: "price row paused", "marked to remove at period end", "ended before this extension".
8. The box header shows the number of add-ons and the add-on subtotal of this extension.
9. Under the rows: "All add-ons renew with this extension." / "No add-on renews: none is charged, each stops on its
   date." / "Not renewed (not charged): <labels>. The others renew."
10. Calculation Details, when the shop has add-on lines: step 3 lists the renewed lines with their price and the
    add-on subtotal; step 4 reads "Total: plan X + add-ons Y = Z". With no add-on lines the API step 3 shows as
    before.
11. The End date correction mode (#1741) shows no add-on box (a correction does not touch add-ons).

## Out of scope

- The Change Plan dialog has the same "Addons will remain active" sentence: not changed here.
- No change to the add-on pages, prices, renewal rules, mobile apps.

## API and data

- New field `addonLines: { id, name, limitKind, units, limits, renew, endReason, endsAt, monthlyAmount, price }[]`
  on the calculate response. `id` is the numeric `PlanLimitAddon.id`. ADMIN / OPS only (unchanged).
- One extra read: `db.planLimitAddons.findByMerchant(merchantId)`. No migration.

## Acceptance

- [x] Behavior 1–6: `tests/packages/utils/addon-extension-lines.test.ts`, route test in
      `tests/api/addon-renewal-rules-routes.test.ts`
- [x] Behavior 7–10: `tests/packages/ui/extend-addon-lines.test.ts` + headed browser check on a local DB copy
      (renewing, paused row, old free, marked, ended; a shop with no add-ons shows no box and the old step 3)
- [ ] Behavior 11 (correction mode hides the box): code path only, not run in the browser
- [x] iOS and Android: no `extend/calculate` in `apps/mobile` / `apps/mobile-android` on `release-2026-12-18.2`
- [x] Strings: the dialog is English text without i18n keys; no locale keys
- [x] Vietnam civil days: day counts come from the existing `calculateExtensionTotal`; tests run under TZ=UTC and
      TZ=Asia/Ho_Chi_Minh
