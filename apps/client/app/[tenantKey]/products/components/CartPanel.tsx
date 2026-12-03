'use client';

import React, { useEffect, useState } from 'react';
import { ChevronLeft, Minus, Plus, ShoppingCart } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { currencyMinorUnit, publicBookingApi } from '@rentalshop/utils';
import { catalogShowsPrices, formatShopMoney } from '../lib/public-shop';
import { cartEstimate, itemPrice, itemUnitForDays, lineEstimate } from '../lib/cart';
import {
  bookingErrorKey,
  cartDays,
  formatDayKey,
  formatShortDay,
  itemCount,
  MAX_ITEM_QUANTITY,
  stockLevel,
  validateBookingForm,
  type BookingRequestDraft,
  type FormErrorKey,
} from '../lib/booking';
import type { BookingOutlet } from './BookingPicker';

export type CartStock = Map<number, { available: number; date: string }>;

interface CartPanelProps {
  tenantKey: string;
  draft: BookingRequestDraft;
  /** The page's branch when it takes online requests, else null */
  outlet: BookingOutlet | null;
  currency?: string | null;
  showPublicPrice?: boolean;
  /** #1646 units left for the cart's days, when the shop shows stock */
  stock: CartStock | null;
  /** `sheet`: phone, opened from the bottom bar; `side`: the right column from lg */
  variant: 'sheet' | 'side';
  onQuantity: (productId: number, quantity: number) => void;
  /** Opens "Ngày thuê" (branch and days) */
  onChangeDates: () => void;
  onSent: () => void;
  onClose?: () => void;
}

/**
 * #1722 "Giỏ thuê" — was the request sheet of #1124: branch and days with Đổi, one line per product with − / + and its
 * price for the days, "Tạm tính", name / phone / note / honeypot, "Gửi yêu cầu · total". One request = one branch, one
 * range, every item (the API as before).
 */
export function CartPanel({ tenantKey, draft, outlet, currency, showPublicPrice, stock, variant, onQuantity, onChangeDates, onSent, onClose }: CartPanelProps) {
  const t = useTranslations('products.public.booking');
  const tp = useTranslations('products.public');
  const showPrices = catalogShowsPrices(showPublicPrice);
  const locale = useLocale();
  const router = useRouter();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Partial<Record<'name' | 'phone' | 'note', FormErrorKey>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sheet = variant === 'sheet';

  useEffect(() => {
    if (!sheet || !onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [sheet, onClose]);

  const money = (amount: number) => formatShopMoney(amount, currency, locale);
  const range = cartDays(draft);
  const minorUnit = currencyMinorUnit(currency);
  const total = range ? cartEstimate(draft.items, range.days, minorUnit) : null;
  const count = itemCount(draft);
  const canSend = !sending && draft.items.length > 0 && range != null && outlet != null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFailure(null);
    const checked = validateBookingForm({ name, phone, note });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    if (!canSend || !range || !outlet) return;
    setSending(true);
    const res = await publicBookingApi.createRequest(tenantKey, {
      outletId: outlet.id,
      pickupDate: range.pickup,
      returnDate: range.return,
      items: draft.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      name: checked.value.name,
      phone: checked.value.phone,
      note: checked.value.note || undefined,
      website,
    });
    setSending(false);
    if (res.success && res.data && 'code' in res.data) {
      onSent();
      router.push(`/${tenantKey}/booking/${res.data.code}`);
      return;
    }
    const key = bookingErrorKey(res.code);
    if (key === 'errorFull' && res.data && 'date' in res.data) {
      const full = res.data;
      const item = draft.items.find((i) => i.productId === full.productId);
      setFailure(item ? t('errorFull', { name: item.name, date: formatDayKey(full.date, locale) }) : t('errorFullNoName', { date: formatDayKey(full.date, locale) }));
    } else if (key === 'phoneInvalid') setErrors({ phone: 'phoneInvalid' });
    else setFailure(t(key));
  };

  const field = 'w-full rounded-xl border border-slate-300 px-3 py-2.5 text-[15px] outline-none focus:border-blue-700';
  const row = 'flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 text-[13.5px] last:border-b-0';
  const change = (
    <button type="button" onClick={onChangeDates} className="text-[13px] font-bold text-blue-700">
      {t('change')}
    </button>
  );

  const lines = draft.items.map((i) => {
    const unit = range ? itemUnitForDays(i, range.days, minorUnit) : null;
    const line = range ? lineEstimate(i, range.days, minorUnit) : null;
    const once = itemPrice(i).kind === 'once';
    const left = stock?.get(i.productId);
    const level = left ? stockLevel(left.available) : null;
    return (
      <div key={i.productId} className="border-b border-slate-100 py-2.5 last:border-b-0" data-testid="cart-line">
        <div className="flex items-center gap-3">
          {i.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={i.image} alt="" className="h-12 w-10 flex-none rounded-lg object-cover" />
          ) : (
            <span className="h-12 w-10 flex-none rounded-lg bg-slate-100" />
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-semibold text-slate-900">{i.name}</div>
            <div className="text-[12px] text-slate-500">
              {range && (!showPrices || unit == null ? tp('priceHidden') : once ? `${money(unit)} ${tp('perRent')}` : t('unitForDays', { price: money(unit), count: range.days }))}
              {left && (
                <span className={`ml-1 whitespace-nowrap font-bold ${level === 'full' ? 'text-red-700' : level === 'low' ? 'text-amber-700' : 'text-emerald-700'}`}>
                  · {left.available === 0 ? t('fullOn', { date: formatShortDay(left.date, locale) }) : t('left', { count: left.available })}
                </span>
              )}
            </div>
            <span className="mt-1 inline-flex h-7 items-center rounded-full border border-blue-700 text-blue-700">
              <button
                type="button"
                aria-label={t('lessItem', { name: i.name })}
                onClick={() => onQuantity(i.productId, i.quantity - 1)}
                className="flex h-7 w-7 items-center justify-center"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <b className="min-w-[18px] text-center text-[13px] text-slate-900" data-testid="cart-line-qty">
                {i.quantity}
              </b>
              <button
                type="button"
                aria-label={t('moreItem', { name: i.name })}
                disabled={i.quantity >= MAX_ITEM_QUANTITY}
                onClick={() => onQuantity(i.productId, i.quantity + 1)}
                className="flex h-7 w-7 items-center justify-center disabled:opacity-30"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </span>
          </div>
          {range && (
            <b className="flex-none text-[14px] tabular-nums text-slate-900" data-testid="cart-line-total">
              {!showPrices || line == null ? tp('priceHidden') : money(line)}
            </b>
          )}
        </div>
        {left && left.available < i.quantity && (
          <p role="status" className="ml-[52px] mt-1.5 rounded-lg bg-orange-50 px-2.5 py-1.5 text-[12px] text-orange-800" data-testid="cart-line-short">
            {left.available === 0
              ? t('stockFullWarn', { days: formatShortDay(left.date, locale) })
              : t('stockShortWarn', { date: formatShortDay(left.date, locale), count: left.available, quantity: i.quantity })}
          </p>
        )}
      </div>
    );
  });

  const content = (
    <>
      <div className={`flex flex-col gap-3 ${sheet ? 'overflow-y-auto p-4' : ''}`}>
        {!sheet && (
          <div className="flex items-baseline justify-between">
            <b className="text-[17px] text-slate-900">{t('requestTitle')}</b>
            {count > 0 && <span className="text-[13px] font-semibold text-slate-500">{t('itemsCount', { count })}</span>}
          </div>
        )}
        {draft.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center text-[13.5px] text-slate-500" data-testid="cart-empty">
            <ShoppingCart className="h-8 w-8 text-slate-300" />
            <p>{t('cartEmpty')}</p>
            {!range && (
              <button type="button" onClick={onChangeDates} className="h-11 w-full rounded-xl bg-blue-700 text-[15px] font-bold text-white">
                {t('pickDatesButton')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className={row}>
                <span className="w-16 flex-none text-[12px] text-slate-500">{t('outlet')}</span>
                {outlet ? <b className="flex-1 text-slate-900">{outlet.name}</b> : <span className="flex-1 text-amber-800">{t('outletOffline')}</span>}
                {change}
              </div>
              <div className={row}>
                <span className="w-16 flex-none text-[12px] text-slate-500">{t('datesShort')}</span>
                {range ? (
                  <b className="flex-1 text-slate-900" data-testid="cart-range">
                    {formatShortDay(range.pickup, locale)} → {formatShortDay(range.return, locale)} · {t('days', { count: range.days })}
                  </b>
                ) : (
                  <span className="flex-1 text-slate-500">{t('pickDates')}</span>
                )}
                {change}
              </div>
            </div>
            <div>{lines}</div>
            {range && (
              <div className="flex justify-between text-[15px]">
                <span className="text-slate-600">{t('totalCount', { count })}</span>
                <b className="tabular-nums" data-testid="cart-total">
                  {showPrices && total != null ? money(total) : tp('priceHidden')}
                </b>
              </div>
            )}

            <label className="flex flex-col gap-1 text-[13px] font-semibold text-slate-600">
              {t('name')}
              <input className={field} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" name="name" />
              {errors.name && <span className="font-normal text-red-700">{t(errors.name)}</span>}
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-slate-600">
              {t('phone')} *
              <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" name="phone" />
              {errors.phone && <span className="font-normal text-red-700">{t(errors.phone)}</span>}
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-slate-600">
              {t('note')}
              <textarea className={field} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('notePlaceholder')} name="note" />
              {errors.note && <span className="font-normal text-red-700">{t(errors.note)}</span>}
            </label>
            {/* Honeypot: people never see it; a bot that fills every field is ignored by the API */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="absolute -left-[10000px] h-px w-px opacity-0"
            />
            {failure && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[13.5px] text-red-800">
                {failure}
              </p>
            )}
            <p className="text-[12.5px] text-slate-500">{t('notOrderYet')}</p>
            {!sheet && (
              <button type="submit" disabled={!canSend} className="h-12 w-full rounded-xl bg-blue-700 text-[15px] font-bold text-white disabled:opacity-40" data-testid="cart-send">
                {sending ? t('sending') : showPrices && total != null ? t('sendWithTotal', { price: money(total) }) : t('send')}
              </button>
            )}
          </>
        )}
      </div>
      {sheet && draft.items.length > 0 && (
        <div className="border-t border-slate-200 px-4 pb-5 pt-3">
          <button type="submit" disabled={!canSend} className="h-12 w-full rounded-xl bg-blue-700 text-[15px] font-bold text-white disabled:opacity-40" data-testid="cart-send">
            {sending ? t('sending') : showPrices && total != null ? t('sendWithTotal', { price: money(total) }) : t('send')}
          </button>
        </div>
      )}
    </>
  );

  if (!sheet) {
    return (
      <form onSubmit={submit} aria-label={t('requestTitle')} className="relative rounded-2xl border border-slate-200 bg-white p-4" data-testid="cart-side">
        {content}
      </form>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-6" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t('requestTitle')}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[100dvh] w-full flex-col overflow-hidden bg-white sm:max-h-[90vh] sm:max-w-lg sm:rounded-2xl"
        data-testid="booking-request-sheet"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5">
          <button type="button" onClick={onClose} aria-label={tp('close')} className="flex h-10 w-10 items-center justify-center rounded-full">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <b className="text-[17px]">{t('requestTitle')}</b>
        </div>
        {content}
      </form>
    </div>
  );
}
