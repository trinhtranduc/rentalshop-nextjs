# Plan: #1858

Issue: #1858 · Status: in-progress · Spec: ./spec.md

1. iOS: `OrdersHomeViewModel.swift` drop `readyToggle`, `canToggleReady`, `ready`; workChips adds "Sẵn sàng giao" for a
   ready hand-over. `OrderRowCell.swift` drop `onToggleReady`, `readyOverride`, `makeReadyToggle` (keep the
   accessibility ids on the labels). `OrdersViewController.swift` and `CalendarV2ViewController.swift` drop `setReady`
   and the cell wiring. Tests: `OrdersHomeTests`, UI `test4eOrderRowItemsAndQuickActions`.
2. Android: `OrdersBoardLogic.workChips`, `CalendarLogic.rowChips` lose the toggle; `ReadyToggleChip` → `ReadyChip`
   (no click); `OrdersHomeScreen`, `CalendarV2Screen`, `CalendarV2ViewModel` drop `setReady`. Tests: `RowItemsTest`.
   Skill: `mobile-parity` (iOS is the reference).
3. Verify: xcodebuild test (OrdersHomeTests), `./gradlew :app:testDebugUnitTest --tests '*RowItemsTest*' '*OrdersHome*'`,
   assembleDebug; visible e2e on Simulator and emulator against a local API (`mobile-e2e-local`).
