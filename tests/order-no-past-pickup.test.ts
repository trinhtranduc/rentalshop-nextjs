/**
 * #1684 no rental order is created for a day before today (Vietnam civil day). Today (VN) is always allowed, even when
 * the hour has passed. #1767: the rule holds for every client (installed apps and calls without the `no-past-orders`
 * capability too), and an edit may not MOVE a pickup to a day before today. The pure rules are tested here; the routes
 * call them (see tests/api-compat/order-no-past-pickup.test.ts and tests/api/order-put-past-pickup.test.ts).
 */
import { isPickupBeforeToday, rejectsPastPickup, rejectsPastPickupChange } from '../apps/api/lib/order-pickup-day';

// 2026-11-27 10:00 in Vietnam = 03:00 UTC
const NOW = new Date('2026-11-27T03:00:00.000Z');

describe('isPickupBeforeToday (Vietnam civil day)', () => {
  it.each([
    ['yesterday noon VN (05:00 UTC)', '2026-11-26T05:00:00.000Z', true],
    ['yesterday 23:59 VN (16:59 UTC)', '2026-11-26T16:59:59.000Z', true],
    ['today 00:00 VN (17:00 UTC yesterday): the hour is earlier than now, but it is today', '2026-11-26T17:00:00.000Z', false],
    ['today 00:30 VN (17:30 UTC yesterday): the UTC date is yesterday, the VN day is today', '2026-11-26T17:30:00.000Z', false],
    ['today 23:59 VN', '2026-11-27T16:59:59.000Z', false],
    ['tomorrow', '2026-11-28T03:00:00.000Z', false],
    ['a day key sent as a date', '2026-11-26', true],
    ['today as a date key', '2026-11-27', false],
  ])('%s -> %s', (_name, pickup, expected) => {
    expect(isPickupBeforeToday(pickup, NOW)).toBe(expected);
  });

  it('missing or unreadable pickup is not "in the past" (the schema decides if it is required)', () => {
    expect(isPickupBeforeToday(undefined, NOW)).toBe(false);
    expect(isPickupBeforeToday(null, NOW)).toBe(false);
    expect(isPickupBeforeToday('not a date', NOW)).toBe(false);
  });

  it('the UTC day just before midnight VN is still the same VN day: 16:59 UTC on the 26th is the 26th, 17:00 UTC is the 27th', () => {
    const justBeforeMidnightVn = new Date('2026-11-26T16:59:59.000Z');
    expect(isPickupBeforeToday('2026-11-26T16:59:59.000Z', new Date('2026-11-26T17:00:00.000Z'))).toBe(true);
    expect(isPickupBeforeToday(justBeforeMidnightVn.toISOString(), justBeforeMidnightVn)).toBe(false);
  });
});

describe('rejectsPastPickup (what POST /api/orders asks, #1767: every client)', () => {
  const yesterday = '2026-11-26T05:00:00.000Z';

  it('a RENT order for yesterday is rejected, whatever the client sends (the request is not read any more)', () => {
    expect(rejectsPastPickup('RENT', yesterday, NOW)).toBe(true);
    expect(rejectsPastPickup('RENT', '2026-11-26', NOW)).toBe(true);
    // 26/11 23:30 VN = 16:30 UTC: still yesterday in Vietnam
    expect(rejectsPastPickup('RENT', '2026-11-26T16:30:00.000Z', NOW)).toBe(true);
    // UTC midnight of the 26th = 07:00 VN on the 26th: yesterday
    expect(rejectsPastPickup('RENT', '2026-11-26T00:00:00.000Z', NOW)).toBe(true);
  });

  it('today (even 00:10 VN, while the UTC date is still yesterday), the future and a SALE order are fine', () => {
    expect(rejectsPastPickup('RENT', '2026-11-26T17:10:00.000Z', NOW)).toBe(false);
    expect(rejectsPastPickup('RENT', '2026-11-27T00:00:00.000Z', NOW)).toBe(false); // UTC midnight = 07:00 VN today
    expect(rejectsPastPickup('RENT', '2026-11-27T01:00:00.000Z', NOW)).toBe(false); // 08:00 VN, the hour has passed
    expect(rejectsPastPickup('RENT', '2026-12-01T03:00:00.000Z', NOW)).toBe(false);
    expect(rejectsPastPickup('SALE', yesterday, NOW)).toBe(false);
    expect(rejectsPastPickup(undefined, yesterday, NOW)).toBe(false);
  });

  it('#1698 a shop that allows past days is never refused', () => {
    expect(rejectsPastPickup('RENT', yesterday, NOW, true)).toBe(false);
    expect(rejectsPastPickup('RENT', yesterday, NOW, false)).toBe(true);
  });
});

describe('rejectsPastPickupChange (what PUT /api/orders/[orderId] asks, #1767)', () => {
  // Order A: picked up 20/11 10:00 VN (past). Order B: pickup 30/11 (future). Today is 27/11 in Vietnam.
  const storedPast = new Date('2026-11-20T03:00:00.000Z');
  const storedFuture = new Date('2026-11-30T03:00:00.000Z');
  const change = (stored: Date | string | null, sent: unknown, type = 'RENT', allow = false) =>
    rejectsPastPickupChange(type, stored, sent as any, NOW, allow);

  it('no pickup in the body (notes, lines, return day, Gia hạn) is never refused', () => {
    expect(change(storedPast, undefined)).toBe(false);
    expect(change(storedPast, null)).toBe(false);
    expect(change(storedPast, '')).toBe(false);
  });

  it('the same Vietnam day is not a change: the same instant, the start of that day (iOS rewrites it), or its day key', () => {
    expect(change(storedPast, '2026-11-20T03:00:00.000Z')).toBe(false);
    expect(change(storedPast, '2026-11-19T17:00:00.000Z')).toBe(false); // 20/11 00:00 VN
    expect(change(storedPast, '2026-11-20T16:59:59.000Z')).toBe(false); // 20/11 23:59:59 VN
    expect(change(storedPast, '2026-11-20')).toBe(false);
    expect(change('2026-11-20T03:00:00.000Z', new Date('2026-11-19T17:00:00.000Z'))).toBe(false);
  });

  it('moved to another day before today: refused', () => {
    expect(change(storedPast, '2026-11-21T03:00:00.000Z')).toBe(true);
    expect(change(storedPast, '2026-11-19T16:59:59.000Z')).toBe(true); // 19/11 23:59:59 VN
    expect(change(storedFuture, '2026-11-26T16:30:00.000Z')).toBe(true); // 26/11 23:30 VN = yesterday
    expect(change(null, '2026-11-26T05:00:00.000Z')).toBe(true); // no stored day: any past day is a change
  });

  it('moved to today (even 00:10 VN) or later: allowed', () => {
    expect(change(storedPast, '2026-11-26T17:10:00.000Z')).toBe(false); // 27/11 00:10 VN
    expect(change(storedPast, '2026-11-27')).toBe(false);
    expect(change(storedFuture, '2026-11-28T03:00:00.000Z')).toBe(false);
  });

  it('a SALE order, an unreadable day, or a shop that allows past days is never refused', () => {
    expect(change(storedPast, '2026-11-21T03:00:00.000Z', 'SALE')).toBe(false);
    expect(change(storedPast, 'not a date')).toBe(false);
    expect(change(storedPast, '2026-11-21T03:00:00.000Z', 'RENT', true)).toBe(false);
  });
});
