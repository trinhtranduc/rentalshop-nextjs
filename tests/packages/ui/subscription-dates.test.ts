/**
 * #578 batch C (ADM-5, ADM-6): admin subscription extend dialog and edit form.
 * - Extension end day = current end's Vietnam day + N months (end-of-month clamp: 31 Jan + 1 month = 28/29 Feb),
 *   saved as 23:59:59.999 Vietnam time of that day, whatever the browser zone. Before: the UTC day of a local
 *   midnight (VN lost a day) and `new Date(key + 'T23:59:59')` in browser time (LA gained ~15h).
 * - The edit form keeps the instants it was given (it read `currentPeriodStart` while the edit page passes
 *   `startDate`, and showed UTC wall time but read local time back).
 * Run under TZ=UTC, TZ=Asia/Ho_Chi_Minh, TZ=America/Los_Angeles and TZ=Asia/Tokyo (the process zone stands in for
 * the browser zone); the results must be identical.
 */
import {
  extensionBaseKey,
  extensionEndKeyForMonths,
  defaultCustomExtensionKey,
  extensionEndInstant,
  initialSubscriptionFormDates,
  subscriptionFormSubmitData,
} from '../../../packages/ui/src/components/features/Subscriptions/components/subscription-dates';
import { pickEditableSubscriptionFields } from '../../../apps/api/lib/subscription-update';

const NOW = new Date('2026-10-06T17:30:00.000Z'); // 7 Oct 00:30 VN

describe('subscription extension', () => {
  it('base day is the Vietnam day of the current end (or Vietnam today)', () => {
    expect(extensionBaseKey('2026-10-20T16:59:59.999Z', NOW)).toBe('2026-10-20');
    expect(extensionBaseKey('2026-10-20T17:00:00.000Z', NOW)).toBe('2026-10-21');
    expect(extensionBaseKey(null, NOW)).toBe('2026-10-07');
  });

  it('#779: an end that has passed counts from today, not from the old end (owner rule)', () => {
    // ended 6 Oct 23:59 VN, extended at 7 Oct 00:30 VN
    expect(extensionBaseKey('2026-10-06T16:59:59.999Z', NOW)).toBe('2026-10-07');
    // ended 30 Jun, extended 7 Oct + 1 month → 7 Nov (was 30 Jul, already in the past)
    expect(extensionEndKeyForMonths('2026-06-30T16:59:59.999Z', 1, NOW)).toBe('2026-11-07');
  });

  it('adds billing months with the end-of-month clamp', () => {
    // ends 31 Jan (VN) → 28 Feb (ends in the future: since #779 a past end counts from today)
    expect(extensionEndKeyForMonths('2027-01-31T16:59:59.999Z', 1, NOW)).toBe('2027-02-28');
    expect(extensionEndKeyForMonths('2028-01-31T16:59:59.999Z', 1, NOW)).toBe('2028-02-29');
    // stored as VN midnight of 31 Jan
    expect(extensionEndKeyForMonths('2027-01-30T17:00:00.000Z', 1, NOW)).toBe('2027-02-28');
    expect(extensionEndKeyForMonths('2026-11-30T16:59:59.999Z', 3, NOW)).toBe('2027-02-28');
    expect(extensionEndKeyForMonths('2026-10-20T16:59:59.999Z', 12, NOW)).toBe('2027-10-20');
    expect(defaultCustomExtensionKey('2026-10-20T16:59:59.999Z', NOW)).toBe('2026-11-19');
  });

  it('the new end is 23:59:59.999 Vietnam time of the chosen day', () => {
    expect(extensionEndInstant('2026-02-28').toISOString()).toBe('2026-02-28T16:59:59.999Z');
    expect(extensionEndInstant('2026-12-31').toISOString()).toBe('2026-12-31T16:59:59.999Z');
  });
});

describe('subscription edit form initial dates', () => {
  it('keeps the instants the edit page passes', () => {
    const startDate = new Date('2026-09-06T17:00:00.000Z');
    const endDate = new Date('2026-10-06T16:59:59.999Z');
    const nextBillingDate = new Date('2026-10-06T16:59:59.999Z');
    const dates = initialSubscriptionFormDates({ startDate, endDate, nextBillingDate }, NOW);
    expect(dates.startDate.toISOString()).toBe(startDate.toISOString());
    expect(dates.endDate.toISOString()).toBe(endDate.toISOString());
    expect(dates.nextBillingDate.toISOString()).toBe(nextBillingDate.toISOString());
  });

  it('falls back to currentPeriodStart/End, then now', () => {
    const currentPeriodStart = new Date('2026-09-01T00:00:00.000Z');
    const currentPeriodEnd = new Date('2026-10-01T00:00:00.000Z');
    const dates = initialSubscriptionFormDates({ currentPeriodStart, currentPeriodEnd }, NOW);
    expect(dates.startDate.toISOString()).toBe(currentPeriodStart.toISOString());
    expect(dates.endDate.toISOString()).toBe(currentPeriodEnd.toISOString());
    expect(dates.nextBillingDate.toISOString()).toBe(currentPeriodEnd.toISOString());
    const empty = initialSubscriptionFormDates(undefined, NOW);
    expect(empty.startDate.toISOString()).toBe(NOW.toISOString());
  });
});

/**
 * #1704: an admin extended a subscription to 12/04/2027 by mistake and Edit Subscription could not set it back.
 * The form edited `endDate` / `startDate`; the body still carried the stored `currentPeriodEnd` / `currentPeriodStart`,
 * which are the only dates PUT /api/subscriptions/[id] writes. In edit mode the dates on screen are the dates saved.
 */
describe('subscription edit form saves the dates on screen (#1704)', () => {
  const stored = {
    status: 'ACTIVE',
    currentPeriodStart: new Date('2026-11-03T03:00:00.000Z'),
    currentPeriodEnd: new Date('2027-04-12T16:59:59.999Z'), // 23:59 12/04/2027 VN, the mistaken extension
  };
  const editForm = () => ({ ...stored, ...initialSubscriptionFormDates(stored, NOW) });
  // What the API route receives: the body goes through JSON, then the route keeps the editable columns
  const putWrites = (body: object): any => pickEditableSubscriptionFields(JSON.parse(JSON.stringify(body)));

  it('an End Date moved earlier is the end the API writes', () => {
    const corrected = new Date('2027-03-12T16:59:59.999Z'); // 23:59 12/03/2027 VN
    const form = { ...editForm(), endDate: corrected };
    expect(putWrites(subscriptionFormSubmitData(form, 'edit')).currentPeriodEnd.toISOString()).toBe(corrected.toISOString());
  });

  it('an edited Start Date is the start the API writes', () => {
    const start = new Date('2026-11-01T03:00:00.000Z');
    const form = { ...editForm(), startDate: start };
    expect(putWrites(subscriptionFormSubmitData(form, 'edit')).currentPeriodStart.toISOString()).toBe(start.toISOString());
  });

  it('saving without touching the dates writes the stored instants', () => {
    const out = putWrites(subscriptionFormSubmitData(editForm(), 'edit'));
    expect(out.currentPeriodStart.toISOString()).toBe(stored.currentPeriodStart.toISOString());
    expect(out.currentPeriodEnd.toISOString()).toBe(stored.currentPeriodEnd.toISOString());
  });

  it('create mode submits what it always did', () => {
    const form = { ...editForm(), endDate: new Date('2027-03-12T16:59:59.999Z') };
    const out = subscriptionFormSubmitData(form, 'create');
    expect(out.currentPeriodEnd).toBe(stored.currentPeriodEnd);
    expect(out.endDate).toBe(form.endDate);
  });
});
