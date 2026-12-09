/**
 * #1612 web: the "✦ Tóm tắt tuần" button and side panel on Tổng quan read GET / POST /api/analytics/weekly-summary.
 * Button only when the API has the AI key; red dot until this week's summary is opened; growth badges; day bars.
 */
import {
  countBadge,
  dayBars,
  hasMonth,
  initialTab,
  monthLabel,
  percentBadge,
  showsNewDot,
  showsSummaryButton,
  weekLabel,
} from '../apps/client/app/dashboard/weekly-summary-model';
import fs from 'fs';
import path from 'path';

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const base = { week: { start: '2026-11-09', end: '2026-11-15' }, nextWeekStart: '2026-11-23', branchName: null, summary: null };

describe('button and dot', () => {
  it('hidden without the AI key or without data', () => {
    expect(showsSummaryButton(null)).toBe(false);
    expect(showsSummaryButton({ ...base, available: false, status: 'NONE' })).toBe(false);
    expect(showsSummaryButton({ ...base, available: true, status: 'READY' })).toBe(true);
  });

  it('red dot only while this week is not opened', () => {
    expect(showsNewDot({ ...base, available: true, status: 'NONE' })).toBe(true);
    expect(showsNewDot({ ...base, available: true, status: 'READY' })).toBe(false);
    expect(showsNewDot({ ...base, available: true, status: 'NO_ORDERS' })).toBe(false);
    expect(showsNewDot({ ...base, available: false, status: 'NONE' })).toBe(false);
  });
});

describe('badges', () => {
  it('percent: rounded, up is good, down is bad, zero hidden', () => {
    expect(percentBadge({ current: 18450000, previous: 16470000, growth: 12.02 })).toEqual({ dir: 'up', value: 12, tone: 'good' });
    expect(percentBadge({ current: 1, previous: 2, growth: -50 })).toEqual({ dir: 'down', value: 50, tone: 'bad' });
    expect(percentBadge({ current: 5, previous: 5, growth: 0 })).toBeNull();
    expect(percentBadge(undefined)).toBeNull();
  });

  it('count difference; late returns going up are bad', () => {
    expect(countBadge({ current: 42, previous: 37, growth: 13.5 })).toEqual({ text: '▲ 5', tone: 'good' });
    expect(countBadge({ current: 4, previous: 1, growth: 300 }, true)).toEqual({ text: '▲ 3', tone: 'bad' });
    expect(countBadge({ current: 1, previous: 3, growth: -66 }, true)).toEqual({ text: '▼ 2', tone: 'good' });
    expect(countBadge({ current: 2, previous: 2, growth: 0 })).toBeNull();
  });
});

describe('day bars and labels', () => {
  it('Monday first, weekday names, tallest day marked, zero days still visible', () => {
    const bars = dayBars(
      [
        { date: '2026-11-09', count: 3 },
        { date: '2026-11-10', count: 0 },
        { date: '2026-11-14', count: 14 },
        { date: '2026-11-15', count: 6 },
      ],
      WEEKDAYS
    );
    expect(bars.map((b) => b.label)).toEqual(['T2', 'T3', 'T7', 'CN']);
    expect(bars.map((b) => b.height)).toEqual([21, 6, 100, 43]);
    expect(bars.map((b) => b.top)).toEqual([false, false, true, false]);
    expect(dayBars([{ date: '2026-11-09', count: 0 }], WEEKDAYS)[0]).toMatchObject({ height: 6, top: false });
  });

  it('week label', () => {
    expect(weekLabel({ start: '2026-11-09', end: '2026-11-15' }, WEEKDAYS)).toBe('T2 09/11 – CN 15/11');
  });
});

describe('every web language has the panel strings', () => {
  const KEYS = ['button', 'title', 'wholeShop', 'newDot', 'loading', 'loadingHint', 'actions', 'revenue', 'fees', 'branchOrders',
    'orders', 'newOrders', 'rentSaleCancel', 'outBack', 'lateNotPicked', 'byDay', 'products', 'times', 'customers', 'newReturning',
    'footer', 'written', 'noOrders', 'failed',
    // #1619 tabs Tuần | Tháng
    'tabWeek', 'tabMonth', 'loadingMonth', 'actionsMonth', 'noOrdersMonth', 'lastYear'];
  for (const loc of ['vi', 'en', 'ja', 'ko', 'zh', 'zh-TW', 'th', 'id', 'es', 'fr', 'de', 'ru']) {
    it(loc, () => {
      const json = JSON.parse(fs.readFileSync(path.join(__dirname, `../locales/${loc}/dashboard.json`), 'utf8'));
      const ai = json.home.aiSummary;
      for (const key of KEYS) expect(typeof ai?.[key]).toBe('string');
      expect(ai.branchOrders).toContain('{count}');
      expect(ai.times).toContain('{count}');
      expect(ai.written).toContain('{at}');
      expect(ai.written).toContain('{next}');
      // #1619 one button for both periods: no "week" in its name
      expect(ai.button).toBe(ai.title);
      expect(ai.button).not.toBe(ai.tabWeek);
    });
  }
});

// #1619 one button "✦ Tóm tắt", tabs Tuần | Tháng
describe('week and month', () => {
  const week = { ...base, available: true, period: 'WEEK' as const, status: 'READY' as const };
  const month = {
    ...base,
    available: true,
    period: 'MONTH' as const,
    week: { start: '2026-11-01', end: '2026-11-30' },
    range: { start: '2026-11-01', end: '2026-11-30' },
    status: 'NONE' as const,
  };

  it('the month counts only when the API answered a month (an API without #1619 returns the week)', () => {
    expect(hasMonth(month)).toBe(true);
    expect(hasMonth({ ...month, period: undefined })).toBe(false);
    expect(hasMonth({ ...month, period: 'WEEK' as const })).toBe(false);
    expect(hasMonth({ ...month, available: false })).toBe(false);
    expect(hasMonth(null)).toBe(false);
  });

  it('red dot when the week or the month is not opened', () => {
    expect(showsNewDot(week, month)).toBe(true);
    expect(showsNewDot({ ...week, status: 'NONE' }, { ...month, status: 'READY' })).toBe(true);
    expect(showsNewDot(week, { ...month, status: 'READY' })).toBe(false);
    expect(showsNewDot(week, { ...month, status: 'NO_ORDERS' })).toBe(false);
    expect(showsNewDot(week, { ...month, period: 'WEEK' as const })).toBe(false); // old API: week only
    expect(showsNewDot({ ...week, available: false }, { ...month, available: false })).toBe(false);
  });

  it('the button shows when either answer has the AI', () => {
    expect(showsSummaryButton(week, month)).toBe(true);
    expect(showsSummaryButton(null, month)).toBe(true);
    expect(showsSummaryButton({ ...week, available: false }, null)).toBe(false);
  });

  it('opens on Tháng only while last month is not opened', () => {
    expect(initialTab(week, month)).toBe('MONTH');
    expect(initialTab({ ...week, status: 'NONE' }, month)).toBe('MONTH');
    expect(initialTab({ ...week, status: 'NONE' }, { ...month, status: 'READY' })).toBe('WEEK');
    expect(initialTab(week, { ...month, status: 'READY' })).toBe('WEEK');
    expect(initialTab(week, null)).toBe('WEEK');
    expect(initialTab(week, { ...month, period: 'WEEK' as const })).toBe('WEEK');
  });

  it('month label in the page language, first letter upper-case', () => {
    expect(monthLabel('2026-11-01', 'vi')).toBe('Tháng 11 năm 2026');
    expect(monthLabel('2026-11-01', 'en')).toBe('November 2026');
    expect(monthLabel('2026-12-01', 'ja')).toBe('2026年12月');
  });
});
