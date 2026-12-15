# Spec — Store builds iOS 1.2.11 / Android 0.1.17

Issue: #1778 · Status: in-progress

1. iOS `MARKETING_VERSION` = 1.2.11 and `CURRENT_PROJECT_VERSION` = 1512202601 in all 6 build configurations.
2. Android `versionName` = "0.1.17", `versionCode` = 19.
3. The iOS IPA is signed for App Store Connect and its Info.plist carries 1.2.11 (1512202601).
4. The Android AAB is signed with the same upload key as earlier bundles.

Out of scope: any code change; uploading or submitting (the owner does that).
