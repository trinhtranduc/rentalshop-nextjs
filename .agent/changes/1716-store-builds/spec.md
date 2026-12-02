# Spec — Store builds iOS 1.2.9 / Android 0.1.15

Issue: #1716

- iOS `MARKETING_VERSION` 1.2.9, `CURRENT_PROJECT_VERSION` 0212202601 (all six build settings).
- Android `versionName` "0.1.15", `versionCode` 17.
- No other code change. The IPA and AAB come from `origin/dev` at `67fedafe0` (same app code as `main-real` `ae7d5b14f`).
- The Android bundle carries the RevenueCat key from the main checkout's `local.properties` (symlinked, never copied).
