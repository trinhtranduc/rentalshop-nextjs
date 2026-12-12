# AI tóm tắt tháng (tab Tuần | Tháng)

Issue: #1619 · Author: agent · Status: in-progress · Created: 2026-12-09

## Problem

Tổng quan has an AI summary of last week (#1612). Owners also want last month in one place, early in the month,
so they get the December summary (wedding season) at the start of January, before Tết (2027-02-06).

## Proposed outcome

- The button on Tổng quan reads "✦ Tóm tắt". Its panel has two tabs, Tuần | Tháng.
- Tháng = last calendar month (Vietnam civil days): two sentences, three things to do this month, revenue /
  new orders / collected against the month before, against the same month last year only when the shop had
  orders then, branches when there are two or more, hot products and products nobody rented.
- Written by AI the first time someone opens it, stored, one AI call per scope per month. No cron. Claude Haiku.
- Red dot when the week or the month has not been opened. The panel opens on Tuần, except when last month's
  summary has not been opened yet: then it opens on Tháng.

## Affected users and systems

MERCHANT (whole shop) and OUTLET_ADMIN (own branch), as the weekly summary. api, client (web), iOS, Android.
`AiWeeklySummary` rows. Anthropic API (Claude Haiku 5.5, existing key).

## Constraints

- Installed apps and open web tabs keep the weekly summary unchanged: they never send `period`.
- No migration: a month row uses the same table and unique key, with `weekStart` = `YYYY-MM` (a week key is
  always `YYYY-MM-DD`, so the two never collide and old code never reads a month row).
- Days are civil days of the shop time zone (`timezone-dates`). Cancelled orders stay out of every figure.
- No forecast ("tháng kế tiếp năm ngoái" is out).

## Open questions

- None. The issue's start condition (usage SQL on production) was skipped: the owner said to build it (09/12).

## Decision log

- 2026-11-17 — one button "✦ Tóm tắt", tabs Tuần | Tháng, month vs month before and vs same month last year only
  with data, no forecast, written on first open, Haiku (owner, issue #1619)
- 2026-12-09 — owner: "1732, 1603, 1619 -> cần fix", then "bắt đầu làm các mục đã chốt" (owner)
- 2026-12-09 — no `period` column: month rows keep `weekStart` = `YYYY-MM`; no migration, nothing for the owner to
  place, old code unaffected (agent)
- 2026-12-09 — the month tab shows no per-day bars (30 bars add noise on a phone); everything else as the week (agent)
