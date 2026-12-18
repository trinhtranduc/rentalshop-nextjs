# Intent — Store builds iOS 1.2.11 / Android 0.1.17

Issue: #1778 · Status: in-progress

The owner asked for new iOS and Android store builds ("build version mới ios và android") on 2026-12-13, after
releases #1771 and #1775 put the API for #1744, #1745, #1751, #1619, #1767 on production (12/12). Customers get every
app change merged since 1.2.9 (0212202601) / 0.1.15 (17) (#1716).

Constraint: the stores need higher numbers than 1.2.9 (0212202601) and 17. Build from `origin/main-real` (same app code
as `dev`). In-app purchase does not need this build: the RevenueCat entitlement and offering were fixed on 13/12.
