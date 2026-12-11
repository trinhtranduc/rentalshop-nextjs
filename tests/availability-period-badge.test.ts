/**
 * Kiểm tra còn hàng, the BOT-023 screen of 11/12/2026.
 * Stock 11, quantity 1, pickup 19/12 → return 29/12.
 * The day row is the truth (scarcest day is 28/12 with 1 left).
 * The red badge used to subtract the sum of every order that touches the range
 * (15). The period blocks only the busiest day (10), so 1 piece is still free.
 */
import { describe, expect, it, jest } from '@jest/globals';

// availability.ts only needs a name formatter; the utils barrel also loads JSX.
jest.mock('@rentalshop/utils', () => ({ formatFullName: () => '' }));

import { calculateEffectivelyAvailable } from '../apps/api/lib/availability';
import { peakHeldInWindow } from '../apps/api/lib/availability-calendar-days';
import {
  freeByDay,
  overlaps,
  stripDays,
  toHolders,
  verdictOf,
  type RawOrderLike,
} from '../apps/client/app/availability/availability-model';
import { getLocalDateKey } from '../packages/utils/src/core/date';

const PRODUCT = 23;
const STOCK = 11;
const FROM = '2026-12-19';
const TO = '2026-12-29';
const toDayKey = (iso: string) => getLocalDateKey(iso);
/** Vietnam midnight, the instant the API stores for a civil day. */
const vn = (key: string) => new Date(`${key}T00:00:00+07:00`).toISOString();

type Row = {
  id: number;
  orderNumber: string;
  name: string;
  status: 'RESERVED' | 'PICKUPED';
  from: string;
  to: string;
  quantity: number;
};

/** The orders drawn on that screen, top to bottom. ĐAN ĐAN is one day, 17/12, already out. */
const ROWS: Row[] = [
  { id: 1, orderNumber: '422150', name: 'ĐAN ĐAN', status: 'PICKUPED', from: '2026-12-17', to: '2026-12-17', quantity: 1 },
  { id: 2, orderNumber: '988554', name: 'TRẦN NGUYỄN THẢO VÂN', status: 'RESERVED', from: '2026-12-13', to: '2026-12-21', quantity: 1 },
  { id: 3, orderNumber: '879543', name: 'C Liên', status: 'RESERVED', from: '2026-12-14', to: '2026-12-20', quantity: 1 },
  { id: 4, orderNumber: '534872', name: 'CHỊ THUỲ ANH (FOC)', status: 'RESERVED', from: '2026-12-16', to: '2026-12-22', quantity: 2 },
  { id: 5, orderNumber: '620965', name: 'Đỗ Phương Linh', status: 'RESERVED', from: '2026-12-19', to: '2026-12-29', quantity: 1 },
  { id: 6, orderNumber: '730515', name: 'C LÀNH HOÀNG', status: 'RESERVED', from: '2026-12-20', to: '2026-12-27', quantity: 1 },
  { id: 7, orderNumber: '817075', name: 'FB HOÀI LINH', status: 'RESERVED', from: '2026-12-21', to: '2026-12-31', quantity: 1 },
  { id: 8, orderNumber: '424842', name: 'DUYÊN ZALO', status: 'RESERVED', from: '2026-12-21', to: '2026-12-28', quantity: 1 },
  { id: 9, orderNumber: '110662', name: 'FB QUỲNH HƯƠNG', status: 'RESERVED', from: '2026-12-22', to: '2027-01-02', quantity: 1 },
  { id: 10, orderNumber: '871821', name: 'C Mai Phương', status: 'RESERVED', from: '2026-12-22', to: '2026-12-28', quantity: 1 },
  { id: 11, orderNumber: '693807', name: 'Helena Huong Nguyen', status: 'RESERVED', from: '2026-12-25', to: '2027-01-06', quantity: 1 },
  { id: 12, orderNumber: '198940', name: 'chị ly', status: 'RESERVED', from: '2026-12-26', to: '2027-01-01', quantity: 1 },
  { id: 13, orderNumber: '508367', name: 'Nguyễn Quyến', status: 'RESERVED', from: '2026-12-26', to: '2027-01-01', quantity: 1 },
  { id: 14, orderNumber: '626943', name: 'CHIN CHIN', status: 'RESERVED', from: '2026-12-28', to: '2027-01-02', quantity: 1 },
  { id: 15, orderNumber: '734768', name: 'C Bùi Hằng', status: 'RESERVED', from: '2026-12-28', to: '2027-01-09', quantity: 1 },
];

function orders(): RawOrderLike[] {
  return ROWS.map((row) => ({
    id: row.id,
    orderNumber: row.orderNumber,
    status: row.status,
    orderType: 'RENT',
    pickupPlanAt: vn(row.from),
    returnPlanAt: vn(row.to),
    customerName: row.name,
    orderItems: [{ productId: PRODUCT, quantity: row.quantity }],
  }));
}

/** What the badge uses: stock minus units held on the busiest day of the range. */
function badgeFree(): { free: number; peak: number; summed: number } {
  const touching = ROWS.filter((row) => overlaps(FROM, TO, row.from, row.to));
  const peak = peakHeldInWindow({
    fromYmd: FROM,
    toYmd: TO,
    orders: touching.map((row) => ({
      pickupPlanAt: new Date(vn(row.from)),
      returnPlanAt: new Date(vn(row.to)),
      quantity: row.quantity,
    })),
  });
  return {
    peak,
    summed: touching.reduce((sum, row) => sum + row.quantity, 0),
    free: calculateEffectivelyAvailable({
      totalStock: STOCK,
      totalAvailableStock: STOCK,
      totalRenting: 0,
      conflictingQuantity: peak,
      reservedConflictQuantity: 0,
    }),
  };
}

describe('BOT-023 check 19/12–29/12, quantity 1, stock 11', () => {
  const days = stripDays(FROM, TO);
  const holders = toHolders(orders(), PRODUCT, { from: FROM, to: TO }, toDayKey);
  const perDay = freeByDay(STOCK, holders, days);

  it('draws the day row from the screenshot, 17/12 through 31/12', () => {
    expect(days).toEqual([
      '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21',
      '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26',
      '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
    ]);
    // 17:6 18:7 | 19:6 20:5 21:4 22:3 23:5 24:5 25:4 26:2 27:2 28:1 29:3 | 30:4
    // The screenshot's 31/12 cell reads 3. These 15 orders leave 4 that day, and 31/12 is outside 19–29.
    expect(perDay.slice(0, 14)).toEqual([6, 7, 6, 5, 4, 3, 5, 5, 4, 2, 2, 1, 3, 4]);
    expect(perDay[14]).toBe(4);
  });

  it('keeps 1 free on the scarcest day, so one piece can still be booked', () => {
    const inRange = days.map((day, i) => (day >= FROM && day <= TO ? perDay[i] : null)).filter((n): n is number => n != null);
    const scarcest = Math.min(...inRange);
    expect(scarcest).toBe(1);
    expect(days[perDay.indexOf(1)]).toBe('2026-12-28');

    const badge = badgeFree();
    expect(badge.summed).toBe(15);
    expect(badge.peak).toBe(10);
    expect(badge.free).toBe(scarcest);
    expect(verdictOf({ free: badge.free, total: STOCK }, 1)).toEqual({ kind: 'ok', free: 1, total: STOCK });
  });
});

/**
 * BOT-011, same screen, stock 7, quantity 1, pickup 21/12 → return 28/12.
 * The day row bottoms at 1. Summing every order that touches 21–28 gives 10,
 * which the old badge turned into 0.
 */
const BOOT_ROWS: Row[] = [
  { id: 101, orderNumber: '534872', name: 'CHỊ THUỲ ANH (FOC)', status: 'RESERVED', from: '2026-12-16', to: '2026-12-22', quantity: 2 },
  { id: 102, orderNumber: '567337', name: 'FB MINH THỊ NGUYỆT', status: 'RESERVED', from: '2026-12-19', to: '2026-12-27', quantity: 1 },
  { id: 103, orderNumber: '730515', name: 'C LÀNH HOÀNG', status: 'RESERVED', from: '2026-12-20', to: '2026-12-27', quantity: 1 },
  { id: 104, orderNumber: '959452', name: 'BẠN CHỊ LÀNH HOÀNG', status: 'RESERVED', from: '2026-12-20', to: '2026-12-27', quantity: 1 },
  { id: 105, orderNumber: '424842', name: 'DUYÊN ZALO', status: 'RESERVED', from: '2026-12-21', to: '2026-12-28', quantity: 1 },
  { id: 106, orderNumber: '617464', name: 'Loan', status: 'RESERVED', from: '2026-12-26', to: '2027-01-07', quantity: 2 },
  { id: 107, orderNumber: '261300', name: 'LINH NGUYỄN', status: 'RESERVED', from: '2026-12-28', to: '2027-01-02', quantity: 1 },
  { id: 108, orderNumber: '734768', name: 'C Bùi Hằng', status: 'RESERVED', from: '2026-12-28', to: '2027-01-09', quantity: 1 },
  { id: 109, orderNumber: '877152', name: 'Nguyễn Hồng Nhung', status: 'RESERVED', from: '2026-12-29', to: '2027-01-06', quantity: 1 },
];

describe('BOT-011 check 21/12–28/12, quantity 1, stock 7', () => {
  const from = '2026-12-21';
  const to = '2026-12-28';
  const stock = 7;
  const days = stripDays(from, to);
  const holders = toHolders(
    BOOT_ROWS.map((row) => ({
      id: row.id,
      orderNumber: row.orderNumber,
      status: row.status,
      orderType: 'RENT',
      pickupPlanAt: vn(row.from),
      returnPlanAt: vn(row.to),
      customerName: row.name,
      orderItems: [{ productId: 11, quantity: row.quantity }],
    })),
    11,
    { from, to },
    toDayKey,
  );
  const perDay = freeByDay(stock, holders, days);

  it('draws the day row from the screenshot, 19/12 through 01/01', () => {
    expect(perDay).toEqual([4, 2, 1, 1, 3, 3, 3, 1, 1, 2, 2, 2, 2, 2]);
  });

  it('keeps 1 free on the scarcest day, so one piece can still be booked', () => {
    const touching = BOOT_ROWS.filter((row) => overlaps(from, to, row.from, row.to));
    const peak = peakHeldInWindow({
      fromYmd: from,
      toYmd: to,
      orders: touching.map((row) => ({
        pickupPlanAt: new Date(vn(row.from)),
        returnPlanAt: new Date(vn(row.to)),
        quantity: row.quantity,
      })),
    });
    const free = calculateEffectivelyAvailable({
      totalStock: stock,
      totalAvailableStock: stock,
      totalRenting: 0,
      conflictingQuantity: peak,
      reservedConflictQuantity: 0,
    });
    expect(touching.reduce((sum, row) => sum + row.quantity, 0)).toBe(10);
    expect(peak).toBe(6);
    expect(free).toBe(1);
    expect(verdictOf({ free, total: stock }, 1)).toEqual({ kind: 'ok', free: 1, total: stock });
  });
});
