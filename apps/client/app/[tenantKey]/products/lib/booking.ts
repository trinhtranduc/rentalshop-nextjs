/**
 * #1124 — pure helpers for "Đặt thuê" on the public shop page: the month calendar, the date range, the request
 * kept in the browser, the form and the tracking page. Days are Vietnam civil day keys (`YYYY-MM-DD`); calendar
 * maths runs on the key itself (UTC dates built from the key), never on the machine's local day.
 */
import { intlLocale } from '../../../../lib/public-content/shop-locale';
import type { PublicPrice } from './public-price';

export type DayStatus = 'free' | 'full';
export interface PublicDay {
  date: string;
  status: DayStatus;
  /** #1646: units left; present only when the shop shows stock on its calendar */
  available?: number;
}
export type CalendarState = 'free' | 'full' | 'past' | 'unknown';
export interface CalendarDay {
  date: string;
  day: number;
  state: CalendarState;
  today: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const keyToUtc = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const utcToKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const DAY_MS = 86400000;

export function addDays(key: string, n: number): string {
  return utcToKey(keyToUtc(key) + n * DAY_MS);
}

/** `YYYY-MM` of a day key, and the next / previous month */
export const monthOf = (key: string) => key.slice(0, 7);
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad(last)}` };
}

/** Monday-first month grid: blanks before day 1, then each day with its state */
export function calendarMonth(month: string, days: PublicDay[], todayKey: string): { leadingBlanks: number; days: CalendarDay[] } {
  const { from, to } = monthRange(month);
  const byDate = new Map(days.map((d) => [d.date, d.status]));
  const sundayFirst = new Date(keyToUtc(from)).getUTCDay();
  const out: CalendarDay[] = [];
  for (let key = from; key <= to; key = addDays(key, 1)) {
    void byDate;
    // #1174: guests pick any future Vietnam day; availability is not shown on the public calendar.
    const state: CalendarState = key < todayKey ? 'past' : 'free';
    out.push({ date: key, day: Number(key.slice(8)), state, today: key === todayKey });
  }
  return { leadingBlanks: (sundayFirst + 6) % 7, days: out };
}

export interface DateRange {
  pickup: string | null;
  return: string | null;
}

/** First tap = pickup, second tap (same day or later) = return; anything else starts a new range */
export function pickRange(range: DateRange, key: string): DateRange {
  if (!range.pickup || range.return || key < range.pickup) return { pickup: key, return: null };
  return { pickup: range.pickup, return: key };
}

/** #1646: units left by day, from the availability answer; a day without `available` is unknown */
export function stockByDate(days: PublicDay[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const d of days) {
    if (typeof d?.available === 'number' && Number.isFinite(d.available) && d.available >= 0) out.set(d.date, Math.floor(d.available));
  }
  return out;
}

/** #1646: `full` = none left, `low` = exactly one, `ok` = two or more */
export type StockLevel = 'ok' | 'low' | 'full';
export function stockLevel(available: number): StockLevel {
  return available <= 0 ? 'full' : available === 1 ? 'low' : 'ok';
}

/**
 * #1646: what to tell the guest about the chosen days: the days with nothing left, and the first day with fewer units
 * than `quantity`. Days without a known count are skipped. The guest can still send the request (#1174).
 */
export function rangeStockNotes(
  counts: Map<string, number>,
  pickup: string,
  ret: string,
  quantity: number
): { fullDays: string[]; short: { date: string; available: number } | null } {
  const fullDays: string[] = [];
  let short: { date: string; available: number } | null = null;
  for (let key = pickup; key <= ret; key = addDays(key, 1)) {
    const left = counts.get(key);
    if (left === undefined) continue;
    if (left === 0) fullDays.push(key);
    else if (left < quantity && !short) short = { date: key, available: left };
  }
  return { fullDays, short };
}

/** Every day from pickup to return (inclusive) is known and free */
export function rangeIsFree(days: PublicDay[], pickup: string, ret: string): boolean {
  const byDate = new Map(days.map((d) => [d.date, d.status]));
  for (let key = pickup; key <= ret; key = addDays(key, 1)) {
    if (byDate.get(key) !== 'free') return false;
  }
  return true;
}

/** Rental days, counted like the cart: same day = 1 */
export function nightsBetween(pickup: string, ret: string): number {
  return Math.round((keyToUtc(ret) - keyToUtc(pickup)) / DAY_MS) + 1;
}

export function formatDayKey(key: string, locale: string = 'vi'): string {
  const [y, m, d] = key.split('-');
  if (locale === 'vi') return `${d}/${m}/${y}`;
  // #1146: the page language's date order; a day key is a civil day, so format it in UTC
  return new Intl.DateTimeFormat(intlLocale(locale), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(
    keyToUtc(key)
  );
}

/** A day key without the year, for short notes: `12/12` in Vietnamese, else the page language's day and month */
export function formatShortDay(key: string, locale: string = 'vi'): string {
  const [, m, d] = key.split('-');
  if (locale === 'vi') return `${d}/${m}`;
  return new Intl.DateTimeFormat(intlLocale(locale), { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(keyToUtc(key));
}

const WEEKDAYS_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/** Calendar header, Monday first: `T2 … CN` in Vietnamese, else the page language's short day names */
export function weekdayLabels(locale: string = 'vi'): string[] {
  if (locale === 'vi') return WEEKDAYS_VI;
  const format = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', timeZone: 'UTC' });
  // 2024-01-01 is a Monday
  return Array.from({ length: 7 }, (_, i) => format.format(Date.UTC(2024, 0, 1 + i)));
}

/** Calendar title for `YYYY-MM`: `10/2026` in Vietnamese, else e.g. `October 2026` / `октябрь 2026 г.` */
export function monthLabel(month: string, locale: string = 'vi'): string {
  if (locale === 'vi') return `${month.slice(5)}/${month.slice(0, 4)}`;
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(intlLocale(locale), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, 1));
}

/** A moment in the shop's Vietnam time: `HH:mm dd/mm/yyyy` in Vietnamese, else the page language's date and time */
export function formatShopTime(iso: string, locale: string = 'vi'): string {
  if (locale !== 'vi') {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'Asia/Ho_Chi_Minh',
    }).format(new Date(iso));
  }
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Request cart (one outlet and one date range for the whole request, kept in the browser per shop)
// #1722 "Giỏ thuê": the same request, with the API's limits and quantity changes in place.

/** Limits of POST /api/public/[tenantKey]/booking-requests: products per request, units per product, days per rental */
export const MAX_CART_ITEMS = 20;
export const MAX_ITEM_QUANTITY = 50;
export const MAX_RENTAL_DAYS = 60;

/** The last day a return may fall on for this pickup (both ends counted, like the order) */
export function maxReturnDay(pickup: string): string {
  return addDays(pickup, MAX_RENTAL_DAYS - 1);
}

export interface RequestItem {
  productId: number;
  name: string;
  quantity: number;
  /** Main rent price when added, for the estimate only (the shop confirms the real price) */
  unitPrice: number | null;
  /** The main price is per day (else per rental) */
  perDay?: boolean;
  /** #1710 the shop chose "Cách tính giá": the estimate follows this (block table, per day, per rental) */
  price?: PublicPrice;
  /** #1722 first photo, for the cart line; absent on carts saved before */
  image?: string | null;
}
export interface BookingRequestDraft {
  outletId: number | null;
  pickupDate: string | null;
  returnDate: string | null;
  items: RequestItem[];
}
export const emptyRequest = (): BookingRequestDraft => ({ outletId: null, pickupDate: null, returnDate: null, items: [] });

/** #1722 a product not in the cart cannot be added: the cart already has MAX_CART_ITEMS products */
export function cartIsFull(draft: BookingRequestDraft, productId: number): boolean {
  return draft.items.length >= MAX_CART_ITEMS && !draft.items.some((i) => i.productId === productId);
}

/** Adds up the same product (at most MAX_ITEM_QUANTITY); a full cart stays as it is. `where` applies to the whole request. */
export function addToRequest(
  draft: BookingRequestDraft,
  where: { outletId: number; pickupDate: string; returnDate: string },
  item: RequestItem
): BookingRequestDraft {
  if (cartIsFull(draft, item.productId)) return draft;
  const items = draft.items.some((i) => i.productId === item.productId)
    ? draft.items.map((i) => (i.productId === item.productId ? { ...i, quantity: Math.min(MAX_ITEM_QUANTITY, i.quantity + item.quantity) } : i))
    : [...draft.items, { ...item, quantity: Math.min(MAX_ITEM_QUANTITY, item.quantity) }];
  return { ...where, items };
}

export function removeFromRequest(draft: BookingRequestDraft, productId: number): BookingRequestDraft {
  const items = draft.items.filter((i) => i.productId !== productId);
  return items.length ? { ...draft, items } : emptyRequest();
}

/** #1722 − / + on a card or a cart line: 0 or less removes the item, at most MAX_ITEM_QUANTITY */
export function setItemQuantity(draft: BookingRequestDraft, productId: number, quantity: number): BookingRequestDraft {
  const q = Math.floor(Number(quantity) || 0);
  if (q <= 0) return removeFromRequest(draft, productId);
  return { ...draft, items: draft.items.map((i) => (i.productId === productId ? { ...i, quantity: Math.min(MAX_ITEM_QUANTITY, q) } : i)) };
}

/** #1722 the cart's branch and days, chosen once for every item; the items stay */
export function withRange(
  draft: BookingRequestDraft,
  where: { outletId?: number | null; pickupDate?: string | null; returnDate?: string | null }
): BookingRequestDraft {
  return {
    ...draft,
    ...(where.outletId !== undefined ? { outletId: where.outletId } : {}),
    ...(where.pickupDate !== undefined ? { pickupDate: where.pickupDate } : {}),
    ...(where.returnDate !== undefined ? { returnDate: where.returnDate } : {}),
  };
}

/** #1722 a cart opened after its pickup day: keep the items, forget the days */
export function dropPastDates(draft: BookingRequestDraft, todayKey: string): BookingRequestDraft {
  return draft.pickupDate && draft.pickupDate < todayKey ? { ...draft, pickupDate: null, returnDate: null } : draft;
}

/** Units in the cart ("Giỏ thuê · 8 món"), and of one product */
export const itemCount = (draft: BookingRequestDraft) => draft.items.reduce((sum, i) => sum + i.quantity, 0);
export const quantityOf = (draft: BookingRequestDraft, productId: number) => draft.items.find((i) => i.productId === productId)?.quantity ?? 0;

/** The cart's days when both are set, else null */
export function cartDays(draft: BookingRequestDraft): { pickup: string; return: string; days: number } | null {
  return draft.pickupDate && draft.returnDate
    ? { pickup: draft.pickupDate, return: draft.returnDate, days: nightsBetween(draft.pickupDate, draft.returnDate) }
    : null;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;
export const requestKey = (tenantKey: string) => `anyrent.booking.${tenantKey}`;

/** The saved cart of this shop; with `todayKey`, days before today are dropped (#1722) */
export function loadRequest(storage: StorageLike, tenantKey: string, todayKey?: string): BookingRequestDraft {
  try {
    const raw = storage?.getItem(requestKey(tenantKey));
    if (!raw) return emptyRequest();
    const v = JSON.parse(raw) as BookingRequestDraft;
    if (!v || !Array.isArray(v.items) || v.items.length === 0) return emptyRequest();
    const items = v.items.filter((i) => Number.isInteger(i?.productId) && Number.isInteger(i?.quantity) && i.quantity > 0);
    if (!items.length) return emptyRequest();
    const draft = { outletId: v.outletId ?? null, pickupDate: v.pickupDate ?? null, returnDate: v.returnDate ?? null, items };
    return todayKey ? dropPastDates(draft, todayKey) : draft;
  } catch {
    return emptyRequest();
  }
}

export function saveRequest(storage: StorageLike, tenantKey: string, draft: BookingRequestDraft): void {
  try {
    if (!storage) return;
    if (draft.items.length === 0) storage.removeItem(requestKey(tenantKey));
    else storage.setItem(requestKey(tenantKey), JSON.stringify(draft));
  } catch {
    // private mode / blocked storage: the request lives in memory for this visit only
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Form, button, errors, tracking

export type FormErrorKey = 'nameRequired' | 'phoneRequired' | 'phoneInvalid' | 'noteTooLong';
export function validateBookingForm(input: { name: string; phone: string; note: string }):
  | { ok: true; value: { name: string; phone: string; note: string } }
  | { ok: false; errors: Partial<Record<'name' | 'phone' | 'note', FormErrorKey>> } {
  const name = input.name.trim();
  const phone = input.phone.trim();
  const note = input.note.trim();
  const errors: Partial<Record<'name' | 'phone' | 'note', FormErrorKey>> = {};
  if (!name) errors.name = 'nameRequired';
  const digits = phone.replace(/\D/g, '');
  if (!phone) errors.phone = 'phoneRequired';
  else if (!/^\+?[\d\s.-]+$/.test(phone) || digits.length < 9 || digits.length > 13) errors.phone = 'phoneInvalid';
  if (note.length > 1000) errors.note = 'noteTooLong';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { name, phone, note } };
}

export function canBook(input: {
  onlineBooking: boolean;
  outlets: Array<{ id: number; acceptsOnlineBooking?: boolean }>;
  hasRentPrice: boolean;
  /** When the shop hides catalogue prices, still allow Đặt thuê (#1174) */
  showPublicPrice?: boolean;
}): boolean {
  const priced = input.showPublicPrice === false ? true : input.hasRentPrice;
  return input.onlineBooking === true && priced && input.outlets.some((o) => o.acceptsOnlineBooking === true);
}

export function bookingErrorKey(code?: string | null): string {
  switch (code) {
    case 'BOOKING_NOT_AVAILABLE':
      return 'errorFull';
    case 'BOOKING_RATE_LIMITED':
      return 'errorRateLimited';
    case 'BOOKING_DISABLED':
    case 'BOOKING_OUTLET_UNAVAILABLE':
      return 'errorDisabled';
    case 'INVALID_PHONE':
      return 'phoneInvalid';
    case 'BOOKING_REQUEST_NOT_FOUND':
      return 'errorNotFound';
    case 'PRODUCT_NOT_FOUND':
      return 'errorProductGone';
    default:
      return 'errorGeneric';
  }
}

export type TrackingStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED';
export function trackingView(r: { status: TrackingStatus; orderNumber: string | null; rejectReason: string | null }) {
  switch (r.status) {
    case 'CONFIRMED':
      return { steps: ['sent', 'waiting', 'confirmed'], current: 'confirmed', tone: 'ok', orderNumber: r.orderNumber ?? undefined };
    case 'REJECTED':
      return {
        steps: ['sent', 'rejected'],
        current: 'rejected',
        tone: 'bad',
        reasonKey: r.rejectReason === 'OUT_OF_STOCK' ? 'reasonOutOfStock' : r.rejectReason === 'CANNOT_CONTACT' ? 'reasonCannotContact' : 'reasonOther',
      };
    case 'EXPIRED':
      return { steps: ['sent', 'expired'], current: 'expired', tone: 'muted' };
    case 'CANCELLED':
      return { steps: ['sent', 'cancelled'], current: 'cancelled', tone: 'muted' };
    default:
      return { steps: ['sent', 'waiting', 'confirmed'], current: 'waiting', tone: 'wait' };
  }
}
