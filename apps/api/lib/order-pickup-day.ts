/**
 * #1684 no rental order for a day before today. The day is the Vietnam civil day (`timezone-dates`): today is always
 * allowed, even when the hour of the pickup has passed, because a same-day pickup and return still occupies today.
 *
 * #1767: the rule holds for every client (installed apps and calls without the `no-past-orders` capability too), and an
 * edit may not MOVE a pickup to a day before today. #1698: a shop that turned on "Cho chọn ngày quá khứ"
 * (`allowPastDates`) is never refused. Import-light on purpose: unit tests do not need the utils barrel.
 */
import { toAvailabilityCivilDateKey } from './availability-calendar-days';

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

type PickupValue = string | Date | null | undefined;

/** The Vietnam day key of a pickup sent as an instant or as a `YYYY-MM-DD` day; null when it is missing or unreadable. */
function pickupDayKey(pickupPlanAt: PickupValue): string | null {
  if (pickupPlanAt == null || pickupPlanAt === '') return null;
  if (typeof pickupPlanAt === 'string' && DAY_KEY.test(pickupPlanAt.trim())) return pickupPlanAt.trim();
  const at = pickupPlanAt instanceof Date ? pickupPlanAt : new Date(pickupPlanAt);
  return Number.isFinite(at.getTime()) ? toAvailabilityCivilDateKey(at) : null;
}

/** True when the pickup day is before today (both Vietnam days). A missing or unreadable pickup is not "in the past". */
export function isPickupBeforeToday(pickupPlanAt: PickupValue, now: Date = new Date()): boolean {
  const pickup = pickupDayKey(pickupPlanAt);
  return pickup !== null && pickup < toAvailabilityCivilDateKey(now);
}

/** What `POST /api/orders` asks: a rental with a pickup day before today, in a shop that does not allow past days. */
export function rejectsPastPickup(
  orderType: string | undefined,
  pickupPlanAt: PickupValue,
  now: Date = new Date(),
  allowPastDates = false
): boolean {
  if (allowPastDates) return false;
  return orderType === 'RENT' && isPickupBeforeToday(pickupPlanAt, now);
}

/**
 * What `PUT /api/orders/[orderId]` asks (#1767): the body moves a rental's pickup to another Vietnam day, and that day is
 * before today. The day the order already has is never refused, whatever the instant sent for it (iOS rewrites it to the
 * start of the day), so an old order stays editable. No pickup in the body (Gia hạn, a status change) is not a change.
 */
export function rejectsPastPickupChange(
  orderType: string | undefined,
  storedPickupPlanAt: PickupValue,
  sentPickupPlanAt: PickupValue,
  now: Date = new Date(),
  allowPastDates = false
): boolean {
  if (allowPastDates || orderType !== 'RENT') return false;
  const sent = pickupDayKey(sentPickupPlanAt);
  if (sent === null || sent === pickupDayKey(storedPickupPlanAt)) return false;
  return isPickupBeforeToday(sent, now);
}
