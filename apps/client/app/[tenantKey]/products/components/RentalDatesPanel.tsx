'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  calendarMonth,
  formatShortDay,
  maxReturnDay,
  MAX_RENTAL_DAYS,
  monthLabel,
  monthOf,
  nightsBetween,
  pickRange,
  shiftMonth,
  weekdayLabels,
  type DateRange,
} from '../lib/booking';
import type { BookingOutlet } from './BookingPicker';
import { showsBranchChoice } from '../lib/outlet-picker';

interface RentalDatesPanelProps {
  /** Branches that take online requests */
  outlets: BookingOutlet[];
  /** The page's branch when it takes requests, else null (the guest must pick one) */
  outletId: number | null;
  range: { pickup: string | null; return: string | null };
  todayKey: string;
  /** Under the Ngày thuê button on a wide screen (lg); otherwise a sheet (phone) or a centred box (lg) */
  anchored?: boolean;
  onDone: (choice: { outletId: number; pickupDate: string; returnDate: string }) => void;
  onClose: () => void;
}

/**
 * #1722 "Ngày thuê" of the rental cart: the branch and the days for every item, chosen once. Phone: one month in a sheet;
 * lg: two months side by side. Same day twice = 1 day; at most MAX_RENTAL_DAYS days; no stock here (no product yet).
 */
export function RentalDatesPanel({ outlets, outletId, range: initial, todayKey, anchored = false, onDone, onClose }: RentalDatesPanelProps) {
  const t = useTranslations('products.public.booking');
  const tp = useTranslations('products.public');
  const locale = useLocale();
  const [branch, setBranch] = useState<number | null>(outletId ?? (outlets.length === 1 ? outlets[0].id : null));
  const valid = initial.pickup && initial.pickup >= todayKey;
  const [range, setRange] = useState<DateRange>(valid ? { pickup: initial.pickup, return: initial.return } : { pickup: null, return: null });
  const [month, setMonth] = useState(monthOf(valid ? initial.pickup! : todayKey));
  const lastMonth = shiftMonth(monthOf(todayKey), 11);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const complete = Boolean(range.pickup && range.return);
  const limit = range.pickup && !range.return ? maxReturnDay(range.pickup) : null;
  const inRange = (key: string) => range.pickup && (range.return ? key >= range.pickup && key <= range.return : key === range.pickup);

  const months = useMemo(() => [month, shiftMonth(month, 1)].map((m) => ({ month: m, grid: calendarMonth(m, [], todayKey) })), [month, todayKey]);

  const grid = (m: (typeof months)[number], idx: number) => (
    <div key={m.month} className={idx === 1 ? 'hidden lg:block' : undefined}>
      <div className="mb-1.5 text-center text-sm font-semibold text-slate-900">{monthLabel(m.month, locale)}</div>
      <div className="grid grid-cols-7 gap-1 text-center text-[13px]">
        {weekdayLabels(locale).map((w) => (
          <span key={w} className="text-[11px] text-slate-400">
            {w}
          </span>
        ))}
        {Array.from({ length: m.grid.leadingBlanks }).map((_, i) => (
          <span key={`b${i}`} />
        ))}
        {m.grid.days.map((d) => {
          const tooLate = limit != null && d.date > limit;
          const disabled = d.state === 'past' || tooLate;
          const edge = d.date === range.pickup || d.date === range.return;
          const selected = inRange(d.date);
          return (
            <button
              key={d.date}
              type="button"
              data-date={d.date}
              disabled={disabled}
              onClick={() => setRange((r) => pickRange(r, d.date))}
              className={`h-9 rounded-lg ${
                edge
                  ? 'bg-blue-700 font-bold text-white'
                  : selected
                    ? 'bg-blue-100 text-blue-800'
                    : disabled
                      ? 'text-slate-300'
                      : 'text-slate-900 hover:bg-slate-100'
              } ${d.today && !edge ? 'ring-1 ring-slate-300' : ''}`}
            >
              {d.day}
            </button>
          );
        })}
      </div>
    </div>
  );

  const body = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('rentalDates')}
      data-testid="rental-dates-panel"
      onClick={(e) => e.stopPropagation()}
      className={`flex max-h-[92dvh] w-full flex-col overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:max-w-md sm:rounded-2xl lg:max-w-[640px] ${
        anchored ? 'lg:absolute lg:right-0 lg:top-full lg:mt-2 lg:w-[640px] lg:max-w-none' : ''
      }`}
    >
      <div className="mb-2 flex items-center justify-between">
        <b className="text-[17px] text-slate-900">{t('rentalDates')}</b>
        <button type="button" onClick={onClose} aria-label={tp('close')} className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100">
          <X className="h-5 w-5" />
        </button>
      </div>

      {showsBranchChoice(outletId, outlets.length) && (
        <div className="mb-2">
          <div className="mb-1.5 text-[13px] font-semibold text-slate-600">{t('pickAt')}</div>
          {outletId == null && <p className="mb-1.5 text-[12.5px] text-amber-800">{t('outletOffline')}</p>}
          <div className="flex flex-wrap gap-2">
            {outlets.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setBranch(o.id)}
                className={`rounded-xl border px-3 py-2 text-sm ${
                  o.id === branch ? 'border-blue-700 bg-blue-50 font-bold text-blue-700' : 'border-slate-300 text-slate-900'
                }`}
              >
                {o.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mb-1 mt-1 flex items-center justify-between">
        <button
          type="button"
          aria-label={t('prevMonth')}
          disabled={month <= monthOf(todayKey)}
          onClick={() => setMonth((m) => shiftMonth(m, -1))}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 disabled:opacity-30"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-[13px] font-semibold text-slate-600">{t('dates')}</span>
        <button
          type="button"
          aria-label={t('nextMonth')}
          disabled={month >= lastMonth}
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 disabled:opacity-30"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">{months.map(grid)}</div>
      <p className="mt-2 text-[12.5px] text-slate-500">{complete ? t('maxDays', { count: MAX_RENTAL_DAYS }) : t('pickHint')}</p>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-200 pt-3">
        <span className="text-sm text-slate-700" data-testid="rental-dates-summary">
          {complete ? (
            <>
              {formatShortDay(range.pickup!, locale)} → {formatShortDay(range.return!, locale)} ·{' '}
              <b className="text-slate-900">{t('days', { count: nightsBetween(range.pickup!, range.return!) })}</b>
            </>
          ) : null}
        </span>
        <button
          type="button"
          disabled={!complete || branch == null}
          onClick={() => onDone({ outletId: branch!, pickupDate: range.pickup!, returnDate: range.return! })}
          className="h-11 min-w-[120px] rounded-xl bg-blue-700 px-6 text-[15px] font-bold text-white disabled:opacity-40"
          data-testid="rental-dates-done"
        >
          {t('done')}
        </button>
      </div>
    </div>
  );

  // Phone: a sheet from the bottom. lg: under the button (anchored) or a centred box; the page is dimmed behind.
  return (
    <div
      className={`fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-6 ${anchored ? 'lg:contents' : ''}`}
      onClick={onClose}
    >
      {anchored && <div className="hidden lg:fixed lg:inset-0 lg:block lg:bg-slate-900/45" onClick={onClose} aria-hidden="true" />}
      {body}
    </div>
  );
}
