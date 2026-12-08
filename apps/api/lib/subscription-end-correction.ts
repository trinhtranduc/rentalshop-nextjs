/**
 * #1741: the admin moves a subscription end back (a past day included) to undo a mistaken extension, from the Extend
 * dialog (`POST /api/subscriptions/[id]/extend` with `correction: true`).
 *
 * A correction is not an extension: no Payment, no email, add-ons untouched. Allowed only where an extension is not:
 * a new end at or before the instant an extension counts from (the stored end, or now once it has passed; #779), and
 * after the period start. A new end already past leaves the row like a plan that ran out (`status = EXPIRED`, as
 * `subscription-manager` writes for a lapsed end); access everywhere still reads `currentPeriodEnd`.
 * A store / Polar plan still running keeps its store fields and loses the removed time from its credit (A13), never
 * below 0: the store is not called.
 *
 * Pure and import-light (relative imports) so the rule tests stay fast.
 */
import { civilDaysBetween } from '../../../packages/utils/src/core/billing-dates';
import { creditMs, isRunningStoreSubscription, type CreditRow } from './plan-renewal';

export interface CorrectionRow extends CreditRow {
  currentPeriodStart?: Date | string | null;
}

export type EndCorrection =
  | {
      ok: true;
      /** The fields to write on the subscription */
      data: { currentPeriodEnd: Date; status?: 'EXPIRED'; storeBonusMs?: number; updatedAt: Date };
      /** The stored end before the correction (null when the row had none) */
      previousEnd: Date | null;
      /** Vietnam civil days between the old and the new end day (0 when the row had no end) */
      daysRemoved: number;
    }
  | { ok: false; code: 'INVALID_DATE_RANGE' };

const toMs = (value: Date | string | null | undefined): number | null => {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
};

export function endCorrection(row: CorrectionRow, newEnd: Date, now: Date = new Date()): EndCorrection {
  const newMs = newEnd.getTime();
  const storedMs = toMs(row.currentPeriodEnd);
  const baseMs = Math.max(storedMs ?? now.getTime(), now.getTime());
  const startMs = toMs(row.currentPeriodStart);
  if (Number.isNaN(newMs) || newMs > baseMs || (startMs !== null && newMs <= startMs)) {
    return { ok: false, code: 'INVALID_DATE_RANGE' };
  }

  const data: { currentPeriodEnd: Date; status?: 'EXPIRED'; storeBonusMs?: number; updatedAt: Date } = {
    currentPeriodEnd: newEnd,
    updatedAt: now,
  };
  if (isRunningStoreSubscription(row, now) && storedMs !== null) {
    data.storeBonusMs = Math.max(0, creditMs(row) - Math.max(0, storedMs - newMs));
  }
  if (newMs <= now.getTime()) data.status = 'EXPIRED';

  const previousEnd = storedMs === null ? null : new Date(storedMs);
  const daysRemoved = previousEnd ? Math.max(0, civilDaysBetween(newEnd, previousEnd)) : 0;
  return { ok: true, data, previousEnd, daysRemoved };
}
