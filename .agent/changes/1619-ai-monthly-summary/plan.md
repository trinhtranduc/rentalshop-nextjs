# Plan — AI tóm tắt tháng

Issue: #1619 · Status: in-progress · Spec: ./spec.md

## Steps

1. Tests first: `tests/api/weekly-summary-rules.test.ts` (month ranges), `tests/api/weekly-summary-route.test.ts`
   (period=month, INVALID_QUERY, lastYear) — `timezone-dates`.
2. `apps/api/lib/weekly-summary/week.ts`: `lastFullMonth`, `previousMonth`, `sameMonthLastYear`, `nextMonthStart`,
   `monthKey`, `daysOfRange`.
3. `numbers.ts`: compute over any range + previous range (week or month); `lastYear` for a month.
4. `prompt.ts`: monthly system prompt and user message (`lastYear` only when present).
5. `service.ts` + `route.ts`: `period` query, row key, `period` / `range` / `nextStart` in the answer —
   `api-route-standard`, `api-compat-review` (spec "API and data"), LOG row.
6. Web: `packages/utils` (`getWeeklySummary(period)`), `weekly-summary-model.ts` (tab choice, dot, month label),
   `WeeklySummary.tsx` (tabs), `locales/*/dashboard.json` — `i18n-keys`.
7. iOS and Android: same tabs, dot and opening rule (`mobile-parity`; iOS is the reference); 12 languages.
8. Verify: Jest both TZ, `tsc` api + client, lint, Android unit tests + assemble, iOS build + unit tests, visible
   e2e on web, iOS, Android against a local API with a fake Anthropic server.

## Files

- `apps/api/lib/weekly-summary/*`, `apps/api/app/api/analytics/weekly-summary/route.ts`
- `prisma/schema.prisma` (doc comment only)
- `packages/utils/src/api/analytics.ts`, `apps/client/app/dashboard/*`, `locales/*/dashboard.json`
- iOS `Model/WeeklySummary.swift`, `Viewcontrollers/Chart/WeeklySummaryViews.swift`, service, 12 `Localizable.strings`
- Android `domain/overview/WeeklySummary.kt`, `ui/overview/v2/WeeklySummary*.kt`, 12 `strings.xml`
- `.agent/api-changes/LOG.md`

## Risks

- One more Haiku call per scope per month (cheap). The API key is already set on Railway.
- Month numbers query a month of orders (`take: 10000` caps stay).

## Rollback

Revert the PR. Month rows stay in the table; old code never reads `YYYY-MM` keys.
