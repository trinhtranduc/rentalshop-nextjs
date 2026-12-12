import { addDaysToDateKey } from '@rentalshop/utils';

/** #1612 a Monday..Sunday week (or, #1619, a calendar month) as civil-day keys (YYYY-MM-DD) */
export interface WeekKeys {
  start: string;
  end: string;
}

/** 0 = Sunday .. 6 = Saturday for a YYYY-MM-DD key (the key is a calendar day, so UTC is safe here) */
function weekdayOfKey(key: string): number {
  return new Date(`${key}T00:00:00Z`).getUTCDay();
}

/** Monday of the week that holds `key` */
export function mondayOf(key: string): string {
  return addDaysToDateKey(key, -((weekdayOfKey(key) + 6) % 7));
}

/** The last full week before the week of `todayKey`: on Monday 2026-11-16 that is 2026-11-09..2026-11-15 */
export function lastFullWeek(todayKey: string): WeekKeys {
  const start = addDaysToDateKey(mondayOf(todayKey), -7);
  return { start, end: addDaysToDateKey(start, 6) };
}

/** The week before `week` */
export function previousWeek(week: WeekKeys): WeekKeys {
  return { start: addDaysToDateKey(week.start, -7), end: addDaysToDateKey(week.end, -7) };
}

/** Monday on which the next summary can be written */
export function nextWeekStart(todayKey: string): string {
  return addDaysToDateKey(mondayOf(todayKey), 7);
}

/** Every day key from `start` to `end` (seven for a week, 28..31 for a month) */
export function daysOf(range: WeekKeys): string[] {
  const days: string[] = [];
  for (let key = range.start; key <= range.end && days.length < 31; key = addDaysToDateKey(key, 1)) days.push(key);
  return days;
}

// #1619 calendar months. Keys are calendar days, so plain string and UTC date math is safe here.

const pad = (n: number) => String(n).padStart(2, '0');

/** Days in month `month` (1..12) of `year` */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The calendar month `year`-`month` (month may run past 1..12; it wraps into the next or previous year) */
function monthRange(year: number, month: number): WeekKeys {
  const y = year + Math.floor((month - 1) / 12);
  const m = ((((month - 1) % 12) + 12) % 12) + 1;
  return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(daysInMonth(y, m))}` };
}

function yearMonth(key: string): [number, number] {
  return [Number(key.slice(0, 4)), Number(key.slice(5, 7))];
}

/** The last full month before the month of `todayKey`: on 2026-12-09 that is 2026-11-01..2026-11-30 */
export function lastFullMonth(todayKey: string): WeekKeys {
  const [y, m] = yearMonth(todayKey);
  return monthRange(y, m - 1);
}

/** The month before `month` */
export function previousMonth(month: WeekKeys): WeekKeys {
  const [y, m] = yearMonth(month.start);
  return monthRange(y, m - 1);
}

/** The same month one year earlier (February follows the year: 2028-02-29 → 2027-02-28) */
export function sameMonthLastYear(month: WeekKeys): WeekKeys {
  const [y, m] = yearMonth(month.start);
  return monthRange(y - 1, m);
}

/** 1st of the next month: the day the next monthly summary can be written */
export function nextMonthStart(todayKey: string): string {
  const [y, m] = yearMonth(todayKey);
  return monthRange(y, m + 1).start;
}

/** Row key of a month summary (`AiWeeklySummary.weekStart`): `YYYY-MM`, never a week's `YYYY-MM-DD` */
export function monthKey(month: WeekKeys): string {
  return month.start.slice(0, 7);
}
