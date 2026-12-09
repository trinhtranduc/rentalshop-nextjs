# Spec — AI tóm tắt tháng

Issue: #1619 · Status: in-progress · Intent: ./intent.md

## Behavior

API (`GET` / `POST /api/analytics/weekly-summary`, same auth and scope as #1612):

1. Without `period`, or with `period=week`, every answer is exactly as today (same fields, same row keys).
2. `period=month`: the period is the last full calendar month in the request's `timeZone` (default
   Asia/Ho_Chi_Minh). On 2026-12-09 that is 2026-11-01..2026-11-30; on 2027-01-01 it is 2026-12-01..2026-12-31;
   on 2027-03-05 it is 2027-02-01..2027-02-28.
3. Any other `period` value → 400 `INVALID_QUERY`.
4. A month row is stored with `scopeKey` as the week and `weekStart` = `YYYY-MM` (`2026-11`). GET reads it, POST
   writes it once per scope and month; a second POST returns the stored row without an AI call.
5. Every answer (week and month) gains `period` (`WEEK` | `MONTH`), `range` `{start, end}` and `nextStart`
   (the day the next summary can be written: next Monday, or the 1st of next month). For a month, `week` equals
   `range` and `nextWeekStart` equals `nextStart`, so one parser reads both.
6. Month figures have the weekly shape: `week` = the month, `previousWeek` = the month before, `byDay` = every day
   of the month. Late returns, not picked up, customers and products follow the weekly rules over the month.
7. Month figures add `lastYear` only when the scope has at least one non-cancelled order created in the same
   month last year: `{ range, orderValue, collected, newOrders }`, each a `Change` with `current` = this month and
   `previous` = the same month last year. Otherwise `lastYear` is absent.
8. A month with no activity is stored as `NO_ORDERS` without an AI call (same rule as the week).
9. The monthly prompt asks for two sentences on the month against the month before (and last year only when
   given), three things to do this month, and one note per group; same JSON schema and parser as the week.

Clients (web, iOS, Android; old builds unchanged):

10. The Tổng quan button reads "✦ Tóm tắt" (key `aiSummary.button`, all shipped languages).
11. The panel has two tabs, Tuần | Tháng. Each tab loads its own GET; a tab whose status is `NONE` writes
    (POST) when it is shown, as the week does today.
12. Red dot on the button when the week or the month is `NONE` (and the AI is available).
13. The panel opens on Tháng when the month is `NONE`, otherwise on Tuần. The user can switch tabs.
14. The month tab title is the month ("Tháng 11/2026"); badges compare with the month before; a row
    "Cùng tháng năm ngoái" appears only with `lastYear`; no per-day bars; empty text "Tháng trước chưa có đơn
    nào…"; footer "bản mới vào {next}" uses `nextStart`.
15. New strings in every language each platform ships.

## Out of scope

Forecasts, cron or push notifications, a year view, changing the weekly content, any new table or column.

## API and data

- Query: `period` = `week` | `month` (optional). Response: `period`, `range`, `nextStart` added; month numbers
  may carry `lastYear`. No ids change. `AiWeeklySummary.weekStart` doc comment mentions `YYYY-MM`.
- Old callers on `origin/main-real` never send `period`: iOS `TabsV2APIService.swift:156` (`weeklySummaryPath`),
  Android `WeeklySummary.kt:83` (`path()`), web `packages/utils/src/api/analytics.ts` (`getWeeklySummary`,
  `writeWeeklySummary`). They get the week, plus three extra keys that Swift `Codable` and Kotlin `org.json`
  ignore. Verdict: additive, low risk.

## Acceptance

- Jest: month range rules (incl. February, leap year, New Year), route GET/POST for month, `INVALID_QUERY`,
  `lastYear` present/absent, weekly tests unchanged, in `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`.
- Web, iOS, Android unit tests for the tab choice and the dot; visible e2e of both tabs on each platform with a
  fake Anthropic server (`ANTHROPIC_BASE_URL`).
