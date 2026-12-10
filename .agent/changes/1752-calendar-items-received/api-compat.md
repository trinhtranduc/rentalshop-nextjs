# API compatibility — #1752 (by-date `itemsReceivedAt`)

Compared with `origin/main-real` @ `2e28b57cc` (2026-12-09). The latest tag `release-2026-10-12.2` is older: release tags
have not run since GitHub Actions was turned off, so the branch head is what customers run.

## What changes

| Route / area | Change |
|---|---|
| `GET /api/calendar/orders/by-date` (`apps/api/app/api/calendar/orders/by-date/route.ts`) | each row adds `itemsReceivedAt`: ISO string or `null`. No param, status, error, pagination or other field changes. |
| `packages/utils/src/api/calendar.ts` | `CalendarOrderSummary.itemsReceivedAt?: string \| null` (type only) |

The column `Order.itemsReceivedAt` comes from #1744 (on `dev`, not on `main-real`); this change ships with or after it.
`db.orders.searchWithItems` reads orders with `include`, so every scalar column, this one included, is already loaded.

## Old callers on `origin/main-real`

| Client | Call | Decoder | With the new key |
|---|---|---|---|
| iOS, Lịch (new) | `apps/mobile/POS ADBD/Library/Services/TabsV2APIService.swift:72` (`calendarDay`) | `CalendarDayOrder.init(from:)` `apps/mobile/POS ADBD/Model/CalendarV2.swift:108`, keys listed at `:78-80`, each read with `try?` | key not in `CodingKeys`: ignored |
| iOS, old calendar | `apps/mobile/POS ADBD/Library/Services/OrderService.swift:1189` | `CalendarOrderByDate: Codable` `apps/mobile/POS ADBD/Library/Services/APIResponse.swift:1579` (synthesized) | unknown key ignored by `JSONDecoder` |
| Android, Lịch (new) | `apps/mobile-android/app/src/main/java/com/anyrent/pos/ui/calendar/v2/CalendarV2ViewModel.kt:150` | `CalendarLogic.dayOrdersFromJson` `apps/mobile-android/app/src/main/java/com/anyrent/pos/domain/calendar/CalendarLogic.kt:169` (`org.json`, reads keys by name) | not read |
| Android, old calendar | `apps/mobile-android/app/src/main/java/com/anyrent/pos/data/ApiClient.kt:1109` | `parseOrderSummary` (`ApiClient.kt:1124`, `org.json`) | not read |
| Web (stale tab) | `apps/client/app/calendar/CalendarView.tsx:75`, `packages/utils/src/api/calendar.ts:288` | `DayOrderLike` `apps/client/app/calendar/calendar-model.ts:122` | not read; the tab shows the row as before until it reloads |

## Checks (skill step 3)

| Check | Result |
|---|---|
| Response fields | one new nullable key; nothing removed, renamed or retyped |
| Request params / validation | unchanged |
| Error codes / HTTP status | unchanged |
| Business rules | unchanged on the API; only the clients read the new key |
| Auth, pagination, sorting | unchanged |
| Data meaning | no existing field changes meaning |
| Migrations / env | none |

## Verdict

None for installed apps and stale web tabs: additive nullable field, ignored by every old decoder listed above.
Old builds keep showing a received order on a past day as late with "Nhận trả" (as today once #1744 ships); a one-step
return from them settles the order (covered by the #1744 LOG row).

## Not changed (owner decision)

`GET /api/calendar/orders/count` still counts a received order in `lateReturns` (today's "trễ N" cell, web and apps) and in
`byDate.returns` (the apps paint a past day with returns red). Changing them changes the meaning of fields installed apps
read, so it is left for the owner.
