/**
 * #1612 AI summary of last week on Tổng quan: what the button and the side panel show, from
 * GET / POST /api/analytics/weekly-summary. Figures come from the API (code); only `content` is AI text.
 * #1619 the same for last month (`?period=month`): one button "✦ Tóm tắt", tabs Tuần | Tháng.
 */
import { formatDayLabel } from './overview-model';

export type SummaryStatus = 'NONE' | 'READY' | 'NO_ORDERS';

export interface Change {
  current: number;
  previous: number;
  growth: number;
}

export type SummaryTab = 'WEEK' | 'MONTH';

export interface WeeklyNumbersLike {
  /** #1619 month only, and only when the same month last year had orders */
  lastYear?: { range: { start: string; end: string }; orderValue: Change; collected: Change; newOrders: Change };
  revenue?: { orderValue?: Change; collected?: Change; outstanding?: number; fees?: number };
  branches?: Array<{ outletId: number; name: string; orderValue: Change; collected?: number; newOrders?: number }>;
  orders?: {
    new?: Change;
    rent?: number;
    sale?: number;
    cancelled?: number;
    byDay?: Array<{ date: string; count: number }>;
  };
  rentals?: { pickedUp?: number; returned?: number; late?: Change; notPickedUp?: number };
  products?: {
    hot?: Array<{ productId: number; name: string; rentals: number; sales?: number; revenue: number }>;
    notRented?: number;
  };
  customers?: { total?: number; new?: number; returning?: number; returningShare?: number };
}

export interface SummaryContentLike {
  summary: string;
  actions: string[];
  revenueNote?: string;
  ordersNote?: string;
  productsNote?: string;
}

export interface WeeklySummaryLike {
  available: boolean;
  /** #1619 absent on an API without the month summary */
  period?: SummaryTab;
  range?: { start: string; end: string };
  nextStart?: string;
  /** The summarized period (the month for a month answer) */
  week: { start: string; end: string };
  nextWeekStart: string;
  status: SummaryStatus;
  branchName: string | null;
  summary: {
    generatedAt: string;
    language: string | null;
    numbers: WeeklyNumbersLike | null;
    content: SummaryContentLike | null;
  } | null;
}

type Maybe = WeeklySummaryLike | null | undefined;

/** #1619 the month answer counts only when the API wrote a month (an API without #1619 ignores the query) */
export function hasMonth(month: Maybe): month is WeeklySummaryLike {
  return !!month?.available && month.period === 'MONTH';
}

/** The button shows when the API has an AI key (and the role may read the summary: other roles get 403) */
export function showsSummaryButton(week: Maybe, month?: Maybe): boolean {
  return !!week?.available || hasMonth(month);
}

/** Red dot until this week's (or, #1619, last month's) summary is opened (by anyone on the shop or branch) */
export function showsNewDot(week: Maybe, month?: Maybe): boolean {
  return (!!week?.available && week.status === 'NONE') || (hasMonth(month) && month.status === 'NONE');
}

/** #1619 the panel opens on Tháng while last month is not opened, otherwise on Tuần */
export function initialTab(week: Maybe, month: Maybe): SummaryTab {
  return hasMonth(month) && month.status === 'NONE' ? 'MONTH' : 'WEEK';
}

/** #1619 "Tháng 11 năm 2026" / "November 2026" from the month's first day key */
export function monthLabel(startKey: string, locale: string): string {
  const text = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${startKey}T00:00:00Z`)
  );
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

export type Tone = 'good' | 'bad';

/** ▲ / ▼ percent vs the week before; none when it did not change. `upIsBad` flips the colour (late returns). */
export function percentBadge(change: Change | undefined, upIsBad = false): { dir: 'up' | 'down'; value: number; tone: Tone } | null {
  if (!change) return null;
  const value = Math.round(change.growth);
  if (!value) return null;
  const up = value > 0;
  return { dir: up ? 'up' : 'down', value: Math.abs(value), tone: up !== upIsBad ? 'good' : 'bad' };
}

/** ▲ / ▼ count difference vs the week before (orders, late returns) */
export function countBadge(change: Change | undefined, upIsBad = false): { text: string; tone: Tone } | null {
  if (!change) return null;
  const diff = change.current - change.previous;
  if (!diff) return null;
  const up = diff > 0;
  return { text: `${up ? '▲' : '▼'} ${Math.abs(diff)}`, tone: up !== upIsBad ? 'good' : 'bad' };
}

export interface DayBar {
  date: string;
  label: string;
  count: number;
  /** percent of the tallest day; a small stub for zero so the day is still visible */
  height: number;
  top: boolean;
}

/** New orders per day, Monday first; `weekdays` is the Sunday-first list of the page (home.weekdays) */
export function dayBars(byDay: Array<{ date: string; count: number }> | undefined, weekdays: string[]): DayBar[] {
  const days = byDay ?? [];
  const max = days.reduce((m, d) => Math.max(m, d.count), 0);
  return days.map((d) => ({
    date: d.date,
    label: weekdays[new Date(`${d.date}T00:00:00Z`).getUTCDay()] ?? '',
    count: d.count,
    height: max > 0 ? Math.max(6, Math.round((d.count / max) * 100)) : 6,
    top: max > 0 && d.count === max,
  }));
}

/** "T2 09/11 – CN 15/11" */
export function weekLabel(week: { start: string; end: string }, weekdays: string[]): string {
  return `${formatDayLabel(week.start, weekdays)} – ${formatDayLabel(week.end, weekdays)}`;
}
