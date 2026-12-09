/**
 * #1612 pure rules of the AI weekly summary: which week, which language, what the model must return, and that the
 * prompt carries figures and names of products and branches but never customer names or phones.
 */
jest.mock('@rentalshop/utils', () => jest.requireActual('../../packages/utils/src/core/date-range'));
// #1619 numbers.ts (lastYearFigures) imports the server analytics; only the pure helpers are needed here
jest.mock('@rentalshop/utils/server', () => {
  const report = jest.requireActual('../../packages/utils/src/analytics/period-report');
  return { percentChange: report.percentChange, resolvePreviousPeriodKeys: report.resolvePreviousPeriodKeys };
});

import {
  lastFullWeek,
  mondayOf,
  nextWeekStart,
  daysOf,
  lastFullMonth,
  previousMonth,
  sameMonthLastYear,
  nextMonthStart,
  monthKey,
} from '../../apps/api/lib/weekly-summary/week';
import {
  parseSummaryContent,
  resolveSummaryLanguage,
  summarySystemPrompt,
  summaryUserMessage,
} from '../../apps/api/lib/weekly-summary/prompt';
import { lastYearFigures } from '../../apps/api/lib/weekly-summary/numbers';

describe('week keys (Monday..Sunday)', () => {
  it.each([
    ['2026-11-16', '2026-11-09', '2026-11-15'], // Monday
    ['2026-11-18', '2026-11-09', '2026-11-15'], // Wednesday
    ['2026-11-22', '2026-11-09', '2026-11-15'], // Sunday
    ['2026-11-23', '2026-11-16', '2026-11-22'], // next Monday
    ['2027-01-01', '2026-12-21', '2026-12-27'], // across the year
  ])('today %s → last full week %s..%s', (today, start, end) => {
    expect(lastFullWeek(today)).toEqual({ start, end });
  });

  it('Monday of a week and the next writing day', () => {
    expect(mondayOf('2026-11-22')).toBe('2026-11-16');
    expect(nextWeekStart('2026-11-16')).toBe('2026-11-23');
    expect(nextWeekStart('2026-11-22')).toBe('2026-11-23');
    expect(daysOf({ start: '2026-11-09', end: '2026-11-15' })).toEqual([
      '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15',
    ]);
  });
});

describe('summary language from Accept-Language', () => {
  it.each([
    ['vi', 'vi'],
    ['vi-VN,vi;q=0.9', 'vi'],
    ['en-US', 'en'],
    ['ja;q=0.9', 'ja'],
    ['zh-TW', 'zh-TW'],
    ['zh-Hant-TW', 'zh-TW'],
    ['zh-Hans', 'zh'],
    ['ru', 'ru'],
    ['pt-BR', 'vi'],
    ['', 'vi'],
    [null, 'vi'],
  ])('%s → %s', (header, expected) => {
    expect(resolveSummaryLanguage(header as any)).toBe(expected);
  });

  it('the system prompt names the language', () => {
    expect(summarySystemPrompt('ja')).toContain('Write in Japanese');
    expect(summarySystemPrompt('zz')).toContain('Write in Vietnamese');
  });
});

describe('model output', () => {
  it('keeps three actions and trims text', () => {
    const parsed = parseSummaryContent(
      JSON.stringify({ summary: '  Tốt hơn. ', actions: ['a', 'b', 'c', 'd'], revenueNote: 'r', ordersNote: 'o', productsNote: 'p' })
    );
    expect(parsed).toEqual({ summary: 'Tốt hơn.', actions: ['a', 'b', 'c'], revenueNote: 'r', ordersNote: 'o', productsNote: 'p' });
  });

  it.each([
    ['not json', 'nope'],
    ['missing field', JSON.stringify({ summary: 'x', actions: ['a'], revenueNote: 'r', ordersNote: 'o' })],
    ['no action', JSON.stringify({ summary: 'x', actions: [], revenueNote: 'r', ordersNote: 'o', productsNote: 'p' })],
    ['empty summary', JSON.stringify({ summary: ' ', actions: ['a'], revenueNote: 'r', ordersNote: 'o', productsNote: 'p' })],
  ])('rejects %s', (_label, text) => {
    expect(parseSummaryContent(text)).toBeNull();
  });
});

describe('prompt figures', () => {
  const change = (current: number, previous: number, growth = 0) => ({ current, previous, growth });
  const numbers: any = {
    week: { start: '2026-11-09', end: '2026-11-15' },
    previousWeek: { start: '2026-11-02', end: '2026-11-08' },
    revenue: { orderValue: change(18450000, 16470000, 12.02), collected: change(15200000, 14000000, 8.57), outstanding: 3250000, fees: 600000 },
    branches: [
      { outletId: 3, name: 'Lê Lợi', orderValue: change(10200000, 8640000, 18.06), collected: 8400000, newOrders: 21 },
      { outletId: 4, name: 'Võ Văn Tần', orderValue: change(8250000, 7860000, 4.96), collected: 6800000, newOrders: 21 },
    ],
    orders: { new: change(42, 37, 13.51), rent: 38, sale: 4, cancelled: 2, byDay: [{ date: '2026-11-14', count: 14 }] },
    rentals: { pickedUp: 36, returned: 31, late: change(4, 1, 300), notPickedUp: 2 },
    products: { hot: [{ productId: 7, name: 'Áo dài cưới đỏ', rentals: 9, sales: 0, revenue: 3600000 }], notRented: 12 },
    customers: { total: 30, new: 18, returning: 12, returningShare: 55 },
  };

  it('has the figures, product and branch names, the scope and the shop, without database ids', () => {
    const text = summaryUserMessage(numbers, { businessType: 'CLOTHING', country: 'VN', city: 'HCM', currency: 'VND', branchName: null }, '2026-11-16');
    const payload = JSON.parse(text.slice(text.indexOf('{')));
    expect(payload.shop).toEqual({ type: 'CLOTHING', country: 'VN', city: 'HCM', currency: 'VND', scope: 'whole shop' });
    expect(payload.branches.map((b: any) => b.name)).toEqual(['Lê Lợi', 'Võ Văn Tần']);
    expect(payload.products.hot[0]).toEqual({ name: 'Áo dài cưới đỏ', rentals: 9, sales: 0, revenue: 3600000 });
    expect(payload.rentals.late).toEqual({ current: 4, previous: 1, growth: 300 });
    expect(text).not.toMatch(/outletId|productId|customerId|phone/i);
  });

  it('a branch summary says which branch', () => {
    const text = summaryUserMessage({ ...numbers, branches: [] }, { branchName: 'Lê Lợi' }, '2026-11-16');
    expect(text).toContain('"scope":"one branch: Lê Lợi"');
  });
});

// #1619 the monthly summary: last full calendar month, the month before, the same month last year
describe('month keys (1st..last day)', () => {
  it.each([
    ['2026-12-09', '2026-11-01', '2026-11-30'],
    ['2026-12-01', '2026-11-01', '2026-11-30'], // first day of the month
    ['2026-12-31', '2026-11-01', '2026-11-30'], // last day of the month
    ['2027-01-01', '2026-12-01', '2026-12-31'], // across the year
    ['2027-03-05', '2027-02-01', '2027-02-28'], // February
    ['2028-03-31', '2028-02-01', '2028-02-29'], // leap year
  ])('today %s → last full month %s..%s', (today, start, end) => {
    expect(lastFullMonth(today)).toEqual({ start, end });
  });

  it('the month before, the same month last year, the next writing day and the row key', () => {
    expect(previousMonth({ start: '2026-11-01', end: '2026-11-30' })).toEqual({ start: '2026-10-01', end: '2026-10-31' });
    expect(previousMonth({ start: '2027-01-01', end: '2027-01-31' })).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(previousMonth({ start: '2026-03-01', end: '2026-03-31' })).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(sameMonthLastYear({ start: '2026-11-01', end: '2026-11-30' })).toEqual({ start: '2025-11-01', end: '2025-11-30' });
    expect(sameMonthLastYear({ start: '2028-02-01', end: '2028-02-29' })).toEqual({ start: '2027-02-01', end: '2027-02-28' });
    expect(nextMonthStart('2026-12-09')).toBe('2027-01-01');
    expect(nextMonthStart('2026-11-30')).toBe('2026-12-01');
    expect(monthKey({ start: '2026-11-01', end: '2026-11-30' })).toBe('2026-11');
    expect(daysOf({ start: '2026-11-01', end: '2026-11-30' })).toHaveLength(30);
    expect(daysOf({ start: '2028-02-01', end: '2028-02-29' }).slice(-1)).toEqual(['2028-02-29']);
  });
});

describe('same month last year', () => {
  const now = { orderValue: 52000000, collected: 47000000, newOrders: 160 };

  it('absent when the shop had no order that month', () => {
    expect(lastYearFigures(now, { orderValue: 0, collected: 0, newOrders: 0 }, { start: '2025-11-01', end: '2025-11-30' })).toBeNull();
  });

  it('this month against the same month last year', () => {
    expect(lastYearFigures(now, { orderValue: 40000000, collected: 38000000, newOrders: 128 }, { start: '2025-11-01', end: '2025-11-30' })).toEqual({
      range: { start: '2025-11-01', end: '2025-11-30' },
      orderValue: { current: 52000000, previous: 40000000, growth: 30 },
      collected: { current: 47000000, previous: 38000000, growth: 23.68 },
      newOrders: { current: 160, previous: 128, growth: 25 },
    });
  });
});

describe('monthly prompt', () => {
  const change = (current: number, previous: number, growth = 0) => ({ current, previous, growth });
  const month: any = {
    week: { start: '2026-11-01', end: '2026-11-30' },
    previousWeek: { start: '2026-10-01', end: '2026-10-31' },
    revenue: { orderValue: change(52000000, 47000000, 10.64), collected: change(47000000, 45000000, 4.44), outstanding: 5000000, fees: 900000 },
    branches: [],
    orders: { new: change(160, 150, 6.67), rent: 150, sale: 10, cancelled: 4, byDay: [] },
    rentals: { pickedUp: 140, returned: 135, late: change(9, 7, 28.57), notPickedUp: 3 },
    products: { hot: [{ productId: 7, name: 'Áo dài cưới đỏ', rentals: 30, sales: 0, revenue: 12000000 }], notRented: 20 },
    customers: { total: 120, new: 70, returning: 50, returningShare: 48 },
  };

  it('asks for a month against the month before, three things for this month, in the language', () => {
    const system = summarySystemPrompt('en', 'month');
    expect(system).toContain('monthly');
    expect(system).toContain('Write in English');
    expect(system).toContain('this month');
    expect(system).not.toContain('Monday to Sunday');
    expect(summarySystemPrompt('vi')).toContain('Monday to Sunday'); // the week is unchanged
  });

  it('the figures name the month and the month before; last year only when present', () => {
    const plain = summaryUserMessage(month, { branchName: null }, '2026-12-09', 'month');
    expect(plain).toContain('Figures of the month');
    const payload = JSON.parse(plain.slice(plain.indexOf('{')));
    expect(payload.month).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(payload.previousMonth).toEqual({ start: '2026-10-01', end: '2026-10-31' });
    expect(payload.week).toBeUndefined();
    expect(payload.sameMonthLastYear).toBeUndefined();
    expect(payload.orders.byDay).toBeUndefined();

    const withLastYear = summaryUserMessage(
      { ...month, lastYear: { range: { start: '2025-11-01', end: '2025-11-30' }, orderValue: change(52000000, 40000000, 30), collected: change(47000000, 38000000, 23.68), newOrders: change(160, 128, 25) } },
      { branchName: null },
      '2026-12-09',
      'month'
    );
    const p2 = JSON.parse(withLastYear.slice(withLastYear.indexOf('{')));
    expect(p2.sameMonthLastYear).toEqual({
      month: { start: '2025-11-01', end: '2025-11-30' },
      orderValue: { current: 52000000, previous: 40000000, growth: 30 },
      collected: { current: 47000000, previous: 38000000, growth: 23.68 },
      newOrders: { current: 160, previous: 128, growth: 25 },
    });
  });
});
