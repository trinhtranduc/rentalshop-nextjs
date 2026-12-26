# 1840 — Android Thêm loại form shows the branch in use

Status: done (owner "làm luôn", 26/12/2026)

Problem: the loại rows of the Android product form sum every branch (29 = 23 + 6) while − / + edit the branch in use.
Outcome: rows and the locked total show the branch in use (23, total 24 after a new row of 1), like iOS. Saved data unchanged.
Scope: `ProductFormV2Screen.kt` passes `outletId` to `VariantsFormBlock`. No API, iOS or web change.
Verify: `./gradlew :app:testDebugUnitTest --tests '*ProductVariantsTest*'`, `:app:assembleDebug`, emulator: admin.outlet1, Product with stock in two branches → Sửa → + Thêm loại shows 23.
