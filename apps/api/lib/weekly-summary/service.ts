import { USER_ROLE } from '@rentalshop/constants';
import { resolveAnalyticsOutletFilter } from '@rentalshop/utils/server';
import { aiSummaryAvailable, type SummaryWriter } from './claude';
import { computeWeeklyNumbers, weekHasActivity, type Prisma, type WeeklyNumbers } from './numbers';
import { summarySystemPrompt, summaryUserMessage, type SummaryContent, type SummaryPeriod } from './prompt';
import {
  lastFullMonth,
  lastFullWeek,
  monthKey,
  nextMonthStart,
  nextWeekStart,
  previousMonth,
  previousWeek,
  sameMonthLastYear,
  type WeekKeys
} from './week';

type SummaryCreateData = Parameters<Prisma['aiWeeklySummary']['create']>[0]['data'];
type Db = Parameters<typeof resolveAnalyticsOutletFilter>[0] & Parameters<typeof computeWeeklyNumbers>[1];

/** #1612 whose summary: the whole shop (owner) or one branch (branch manager) */
export interface SummaryScope {
  key: string;
  merchantId: number;
  outletId: number | null;
}

export type SummaryStatus = 'NONE' | 'READY' | 'NO_ORDERS';

export interface WeeklySummaryData {
  /** The API has an AI key; false → the apps hide the button */
  available: boolean;
  /** #1619 WEEK (no `period` query, as before) or MONTH */
  period: 'WEEK' | 'MONTH';
  /** #1619 the summarized period; same as `week` */
  range: WeekKeys;
  /** #1619 first day the next summary can be written; same as `nextWeekStart` */
  nextStart: string;
  /** The summarized period (for a month: the month, so one parser reads both) */
  week: WeekKeys;
  nextWeekStart: string;
  /** NONE = not opened yet this week (red dot) */
  status: SummaryStatus;
  /** Branch name for a branch manager, null for the whole shop */
  branchName: string | null;
  summary: {
    generatedAt: string;
    language: string | null;
    numbers: WeeklyNumbers | null;
    content: SummaryContent | null;
  } | null;
}

/** MERCHANT → whole shop; OUTLET_ADMIN → own branch; other roles have no summary */
export function summaryScope(
  user: { role: string },
  userScope: { merchantId?: number; outletId?: number }
): SummaryScope | null {
  if (user.role === USER_ROLE.MERCHANT && userScope.merchantId) {
    return { key: `m:${userScope.merchantId}`, merchantId: userScope.merchantId, outletId: null };
  }
  if (user.role === USER_ROLE.OUTLET_ADMIN && userScope.merchantId && userScope.outletId) {
    return { key: `o:${userScope.outletId}`, merchantId: userScope.merchantId, outletId: userScope.outletId };
  }
  return null;
}

/** #1619 the period a summary covers on `todayKey`, its row key, and what it is compared with */
export interface PeriodKeys {
  period: SummaryPeriod;
  range: WeekKeys;
  previous: WeekKeys;
  lastYear: WeekKeys | null;
  /** `AiWeeklySummary.weekStart`: the Monday (YYYY-MM-DD) or the month (YYYY-MM) */
  rowKey: string;
  nextStart: string;
}

export function periodKeys(period: SummaryPeriod, todayKey: string): PeriodKeys {
  if (period === 'month') {
    const range = lastFullMonth(todayKey);
    return {
      period,
      range,
      previous: previousMonth(range),
      lastYear: sameMonthLastYear(range),
      rowKey: monthKey(range),
      nextStart: nextMonthStart(todayKey)
    };
  }
  const range = lastFullWeek(todayKey);
  return { period, range, previous: previousWeek(range), lastYear: null, rowKey: range.start, nextStart: nextWeekStart(todayKey) };
}

interface SummaryRow {
  status: string;
  createdAt: Date;
  language: string | null;
  numbers: unknown;
  content: unknown;
}

async function branchNameOf(prisma: Prisma, scope: SummaryScope): Promise<string | null> {
  if (scope.outletId == null) return null;
  const outlet = await prisma.outlet.findUnique({ where: { id: scope.outletId }, select: { name: true } });
  return outlet?.name ?? null;
}

function toData(row: SummaryRow | null, keys: PeriodKeys, branchName: string | null): WeeklySummaryData {
  return {
    available: aiSummaryAvailable(),
    period: keys.period === 'month' ? 'MONTH' : 'WEEK',
    range: keys.range,
    nextStart: keys.nextStart,
    week: keys.range,
    nextWeekStart: keys.nextStart,
    status: row ? (row.status === 'NO_ORDERS' ? 'NO_ORDERS' : 'READY') : 'NONE',
    branchName,
    summary: row
      ? {
          generatedAt: row.createdAt.toISOString(),
          language: row.language,
          numbers: (row.numbers as WeeklyNumbers | null) ?? null,
          content: (row.content as SummaryContent | null) ?? null
        }
      : null
  };
}

function findRow(prisma: Prisma, scope: SummaryScope, keys: PeriodKeys) {
  return prisma.aiWeeklySummary.findUnique({ where: { scopeKey_weekStart: { scopeKey: scope.key, weekStart: keys.rowKey } } });
}

/** GET: the stored summary of last week (or, #1619, last month), never an AI call */
export async function readWeeklySummary(
  prisma: Prisma,
  scope: SummaryScope,
  todayKey: string,
  period: SummaryPeriod = 'week'
): Promise<WeeklySummaryData> {
  const keys = periodKeys(period, todayKey);
  const [row, branchName] = await Promise.all([findRow(prisma, scope, keys), branchNameOf(prisma, scope)]);
  return toData(row, keys, branchName);
}

export interface WriteParams {
  scope: SummaryScope;
  user: { role: string };
  userScope: { merchantId?: number; outletId?: number };
  todayKey: string;
  timeZone: string;
  language: string;
  /** #1619 default the week */
  period?: SummaryPeriod;
}

/** Writes running in this process, by scope and period */
const inFlight = new Map<string, Promise<WeeklySummaryData>>();

/**
 * POST: the stored summary, or write it now (once per scope and week). A week with no activity is stored as
 * NO_ORDERS without AI. Writer errors propagate and nothing is stored, so the next tap retries.
 * A second request for the same scope and week while the first is writing (double tap, React StrictMode running
 * the effect twice, app and web at once) waits for that write instead of calling AI again.
 */
export function writeWeeklySummary(
  prisma: Prisma,
  db: Db,
  writer: SummaryWriter,
  params: WriteParams
): Promise<WeeklySummaryData> {
  const key = `${params.scope.key}|${periodKeys(params.period ?? 'week', params.todayKey).rowKey}`;
  const running = inFlight.get(key);
  if (running) return running;
  const write = writeOnce(prisma, db, writer, params).finally(() => inFlight.delete(key));
  inFlight.set(key, write);
  return write;
}

async function writeOnce(
  prisma: Prisma,
  db: Db,
  writer: SummaryWriter,
  params: WriteParams
): Promise<WeeklySummaryData> {
  const { scope, user, userScope, todayKey, timeZone, language } = params;
  const period = params.period ?? 'week';
  const keys = periodKeys(period, todayKey);
  const branchName = await branchNameOf(prisma, scope);
  const existing = await findRow(prisma, scope, keys);
  if (existing) return toData(existing, keys, branchName);

  const outletFilter = (await resolveAnalyticsOutletFilter(db, user, userScope)) ?? { outletId: -1 };
  let branchOutletIds: number[] | null = null;
  if (scope.outletId == null) {
    const open = await prisma.outlet.findMany({
      where: { merchantId: scope.merchantId, isActive: true },
      select: { id: true },
      orderBy: { id: 'asc' }
    });
    if (open.length >= 2) branchOutletIds = open.map((o) => o.id);
  }
  const numbers = await computeWeeklyNumbers(prisma, db, {
    week: keys.range,
    previous: keys.previous,
    lastYear: keys.lastYear,
    todayKey,
    timeZone,
    userRole: user.role,
    outletFilter,
    branchOutletIds,
    productScope: scope.outletId == null ? { merchantId: scope.merchantId } : { outletId: scope.outletId }
  });

  const json = (value: unknown) => value as NonNullable<SummaryCreateData['numbers']>;
  const base = { merchantId: scope.merchantId, outletId: scope.outletId, scopeKey: scope.key, weekStart: keys.rowKey };
  let data: SummaryCreateData;
  if (!weekHasActivity(numbers)) {
    data = { ...base, status: 'NO_ORDERS', numbers: json(numbers) };
  } else {
    const shop = await prisma.merchant.findUnique({
      where: { id: scope.merchantId },
      select: { businessType: true, country: true, city: true, currency: true }
    });
    const written = await writer({
      system: summarySystemPrompt(language, period),
      user: summaryUserMessage(numbers, { ...(shop ?? {}), branchName }, todayKey, period)
    });
    data = {
      ...base,
      status: 'READY',
      language,
      model: written.model,
      numbers: json(numbers),
      content: json(written.content),
      inputTokens: written.inputTokens,
      outputTokens: written.outputTokens
    };
  }

  try {
    const row = await prisma.aiWeeklySummary.create({ data });
    return toData(row, keys, branchName);
  } catch (error) {
    // Two taps at once: the other request stored it first
    if ((error as { code?: string } | null)?.code === 'P2002') {
      const row = await findRow(prisma, scope, keys);
      if (row) return toData(row, keys, branchName);
    }
    throw error;
  }
}
