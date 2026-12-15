# Plan — Store builds iOS 1.2.11 / Android 0.1.17

Issue: #1778 · Status: in-progress · Spec: ./spec.md

## Steps

1. Bump versions in `apps/mobile/POS ADBD.xcodeproj/project.pbxproj` and `apps/mobile-android/app/build.gradle.kts`.
2. iOS: `pod install`, `xcodebuild -scheme Production -configuration Release archive`, then `-exportArchive` with
   `~/Documents/AnyRent-builds/ExportOptions.plist` (app-store-connect).
3. Android: symlink keystore, keystore.properties, local.properties from the main checkout (never commit them);
   `./gradlew :app:testDebugUnitTest :app:assembleDebug`; the owner runs the signed release bundle task with `!` (the
   gate hook blocks it for agents); check the AAB signature with the JBR `keytool`.

## Verify

- Archive and export logs end in SUCCEEDED; the IPA's Info.plist says 1.2.11 (1512202601).
- Gradle: unit tests 0 failures, BUILD SUCCESSFUL; AAB signed with the same key as earlier bundles.

## Rollback

Do not submit the builds; the stores keep 1.2.9 / 0.1.15.
