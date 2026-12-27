'use client';

/**
 * #1305 free units of the next 7 days (Vietnam civil days) of a main product, with a chooser "Tất cả" / each loại
 * (spec rule 23). One call per loại (GET /api/products/{id}/availability-calendar); "Tất cả" adds them up.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useLocale } from 'next-intl';
import { productsApi, getLocalDateKey } from '@rentalshop/utils';
import { cardClass, type T } from '../../orders/list/parts';
import { calendarOutletId, freeByDay, weekWindow, type CalendarDay } from './detail-model';

export interface CalendarVariant {
  id: number;
  name: string;
}

export interface CalendarOutlet {
  id: number;
  name: string;
  isDefault?: boolean | null;
  isActive?: boolean | null;
}

const pill = (on: boolean) =>
  `inline-flex h-9 items-center rounded-full border px-3.5 text-sm font-semibold ${
    on ? 'border-ar-primary bg-ar-primary-soft text-ar-primary-ink' : 'border-ar-line bg-ar-surface text-ar-ink hover:bg-ar-subtle'
  }`;

export function VariantCalendar({
  variants,
  outlets,
  ownOutletId,
  initialVariantId,
  t,
}: {
  variants: CalendarVariant[];
  outlets: CalendarOutlet[];
  /** a branch role: its own branch only */
  ownOutletId?: number | null;
  initialVariantId?: number | null;
  t: T;
}) {
  const locale = useLocale();
  const [only, setOnly] = useState<number | null>(initialVariantId ?? null);
  const [outletId, setOutletId] = useState<number | null>(calendarOutletId(outlets, ownOutletId));
  const open = outlets.filter((o) => o.isActive !== false);
  // the branch is known once the outlets are (they load after the page)
  useEffect(() => {
    if (outletId == null) setOutletId(calendarOutletId(outlets, ownOutletId));
  }, [outlets, ownOutletId, outletId]);
  const today = useMemo(() => getLocalDateKey(new Date()), []);
  const week = useMemo(() => weekWindow(today), [today]);
  const idsKey = variants.map((v) => v.id).join(',');
  const [state, setState] = useState<{ byVariant: Map<number, CalendarDay[]>; failed: boolean; loading: boolean }>({ byVariant: new Map(), failed: false, loading: true });

  useEffect(() => {
    if (outletId == null) return;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    Promise.all(
      variants.map((v) =>
        productsApi
          .getAvailabilityCalendar(v.id, { from: week.from, to: week.to, outletId })
          .then((res) => ({ id: v.id, days: res.success && res.data ? res.data.days : null }))
          .catch(() => ({ id: v.id, days: null })),
      ),
    ).then((answers) => {
      if (!live) return;
      const byVariant = new Map<number, CalendarDay[]>();
      for (const a of answers) if (a.days) byVariant.set(a.id, a.days);
      setState({ byVariant, failed: answers.some((a) => !a.days), loading: false });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, outletId, week.from, week.to]);

  const cells = freeByDay(week.days, state.byVariant, only);
  const weekday = (key: string) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
  const dayLabel = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

  return (
    <section className={`${cardClass} flex flex-col gap-3 px-5 py-[18px]`} data-testid="variant-calendar" aria-busy={state.loading || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-bold text-ar-ink">{t('variants.calendarTitle')}</h2>
        {!ownOutletId && open.length > 1 && (
          <select
            aria-label={t('variants.calendarBranch')}
            value={outletId ?? ''}
            onChange={(e) => setOutletId(Number(e.target.value) || null)}
            className="h-9 rounded-[10px] border border-ar-line bg-ar-surface px-2 text-sm text-ar-ink"
          >
            {open.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('variants.calendarChoose')}>
        <button type="button" onClick={() => setOnly(null)} aria-pressed={only == null} className={pill(only == null)} data-testid="calendar-all">
          {t('variants.all')}
        </button>
        {variants.map((v) => (
          <button key={v.id} type="button" onClick={() => setOnly(v.id)} aria-pressed={only === v.id} className={pill(only === v.id)} data-testid={`calendar-variant-${v.id}`}>
            {v.name}
          </button>
        ))}
      </div>
      <ol className="m-0 grid list-none grid-cols-7 gap-1.5 p-0 sm:gap-2" data-testid="calendar-days">
        {cells.map((c, i) => (
          <li key={c.date} className="flex min-w-0 flex-col items-center gap-0.5 rounded-xl border border-ar-line-soft px-1 py-2">
            <span className="text-xs text-ar-muted">{i === 0 ? t('variants.today') : weekday(c.date)}</span>
            <span className="text-xs tabular-nums text-ar-muted">{dayLabel(c.date)}</span>
            <span className={`text-lg font-bold tabular-nums ${state.loading ? 'text-ar-faint' : c.free > 0 ? 'text-ar-done' : 'text-ar-danger'}`} data-free={c.free}>
              {state.loading ? '…' : c.free}
            </span>
          </li>
        ))}
      </ol>
      {state.failed && !state.loading && <p role="alert" className="m-0 text-sm text-ar-danger">{t('variants.calendarFailed')}</p>}
    </section>
  );
}
