'use client';

import React, { useEffect, useState } from 'react';
import { ChevronLeft, Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { Product } from '@rentalshop/types';
import { currencyMinorUnit } from '@rentalshop/utils';
import { catalogShowsPrices, formatShopMoney, productPriceLines, telLink } from '../lib/public-shop';
import type { OutletLink } from '@rentalshop/utils';
import { ShopLinks } from './ShopLinks';
import { blockSummary, bookingPrice, dependsOnDays, estimateFor, priceForDays, publicPriceFor, type PublicPriceMode } from '../lib/public-price';
import { canBook, formatShortDay, MAX_ITEM_QUANTITY, nightsBetween, stockLevel, type BookingRequestDraft } from '../lib/booking';
import { BookingPicker, type BookingOutlet } from './BookingPicker';
import type { ProductTile } from '../lib/variants';

interface PublicProductSheetProps {
  product: Product;
  /** #1305 a main product: its name and loại; the size row picks the loại the price, calendar and cart refer to */
  group?: { name: string; variants: NonNullable<ProductTile<Product>['variants']> } | null;
  categoryName?: string;
  currency?: string | null;
  phone?: string | null;
  /** #1722 the branch's own links (#1643), shown instead of a Zalo button made from the phone */
  links?: OutletLink[] | null;
  onClose: () => void;
  /** #1124: online booking of the shop; absent or off → Gọi and the branch's links */
  booking?: {
    tenantKey: string;
    enabled: boolean;
    /** #1646 */
    showStock?: boolean;
    outlets: BookingOutlet[];
    todayKey: string;
    draft: BookingRequestDraft;
    /** #1833 the page's branch when it takes online requests, else null */
    pageOutletId?: number | null;
    onAdd: (where: { outletId: number; pickupDate: string; returnDate: string }, quantity: number, chosen?: Product) => void;
    /** #1305 count in the cart and units left of another loại of the group */
    byProduct?: (id: number) => { inCart: number; stock: { available: number; date: string } | null };
    /** #1722 the cart's branch and days; set → no calendar here, the days come from the cart ("Đổi" changes them) */
    cart?: { outletId: number; pickup: string; return: string } | null;
    /** units of this product already in the cart */
    inCart?: number;
    /** #1646 units left for the cart's days */
    stock?: { available: number; date: string } | null;
    onChangeDates?: () => void;
  };
  showPublicPrice?: boolean;
  /** #1710 "Cách tính giá"; null = not chosen (price rows as before) */
  publicPriceMode?: PublicPriceMode | null;
}

/**
 * #665 — product detail: photos, price rows, Gọi shop / Hỏi thuê qua Zalo; #1124 "Đặt thuê" when the shop takes requests.
 * #1718: no day stepper — the card shows the price table, then the price for the days picked on the calendar; a shop
 * that takes requests has "Đặt thuê" only (Gọi / Zalo stay in the shop header).
 */
export function PublicProductSheet({ product: opened, group = null, categoryName, currency, phone, links, onClose, booking, showPublicPrice, publicPriceMode = null }: PublicProductSheetProps) {
  const t = useTranslations('products.public');
  const tb = useTranslations('products.public.booking');
  // #1305 the loại chosen in the size row (the one that was opened first); everything below follows it
  const [chosenId, setChosenId] = useState(opened.id);
  const product = group?.variants.find((v) => v.product.id === chosenId)?.product ?? opened;
  const title = group ? group.name : product.name;
  const [picking, setPicking] = useState(false);
  const locale = useLocale();
  const money = (amount: number) => formatShopMoney(amount, currency, locale);
  const prices = productPriceLines(product);
  const images = (product.images || []).filter(Boolean);
  const [photo, setPhoto] = useState(0);
  const tel = telLink(phone);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const showPrices = catalogShowsPrices(showPublicPrice);
  const bookable = Boolean(
    booking &&
      canBook({
        onlineBooking: booking.enabled,
        outlets: booking.outlets,
        hasRentPrice: prices.main != null || (product as { hasRentPrice?: boolean }).hasRentPrice === true,
        showPublicPrice,
      })
  );
  // #1710: the shop chose "Cách tính giá" → one price kind. #1718: the days are the ones picked on the calendar.
  const modePrice = showPrices ? publicPriceFor(product, publicPriceMode) : null;
  const [picked, setPicked] = useState<{ pickup: string; return: string } | null>(null);
  // #1722 a cart with days: those days, no calendar
  const cart = bookable && booking?.cart ? booking.cart : null;
  const [quantity, setQuantity] = useState(1);
  const chosenState = booking?.byProduct ? booking.byProduct(product.id) : { inCart: booking?.inCart ?? 0, stock: booking?.stock ?? null };
  const shown = cart ?? (picking ? picked : null);
  const pickedDays = shown ? nightsBetween(shown.pickup, shown.return) : null;
  const pickedPrice = pickedDays != null ? bookingPrice(modePrice, prices.main, showPrices) : null;
  const forDays = pickedPrice && pickedDays != null ? priceForDays(pickedPrice, pickedDays, currencyMinorUnit(currency)) : null;
  const tableCard = pickedDays == null && dependsOnDays(modePrice) ? modePrice : null;
  const tiers = tableCard?.kind === 'block' ? blockSummary(tableCard.table) : null;
  const breakdown =
    !forDays || !pickedPrice || pickedDays == null
      ? null
      : pickedPrice.kind === 'daily'
        ? t('dailyBreakdown', { price: money(pickedPrice.perDay), count: pickedDays })
        : pickedPrice.kind === 'once'
          ? null
          : forDays.extraDays > 0 && forDays.baseDays != null && forDays.basePrice != null
            ? t('blockBreakdown', {
                baseDays: forDays.baseDays,
                base: money(forDays.basePrice),
                extraDays: forDays.extraDays,
                extra: money(forDays.extraPrice ?? 0),
              })
            : t('priceForDays', { count: pickedDays });
  const rows: { label: string; value: string; accent?: boolean }[] = [];
  if (showPrices) {
    if (modePrice) {
      if (modePrice.kind === 'once') rows.push({ label: t('rentFixed'), value: `${money(modePrice.amount)} ${t('perRent')}`, accent: true });
      if (modePrice.kind === 'contact') rows.push({ label: t('rentPrice'), value: t('priceHidden'), accent: true });
    } else {
      if (prices.main?.unit === 'rent') rows.push({ label: t('rentFixed'), value: money(prices.main.amount), accent: true });
      const daily = prices.main?.unit === 'day' ? prices.main.amount : prices.daily;
      if (daily != null)
        rows.push({ label: t('rentDaily'), value: `${money(daily)} ${t('perDay')}`, accent: prices.main?.unit === 'day' });
    }
    if (prices.deposit != null) rows.push({ label: t('deposit'), value: money(prices.deposit) });
    if (prices.sale != null) rows.push({ label: t('buy'), value: money(prices.sale) });
  } else {
    rows.push({ label: t('priceHidden'), value: t('priceHidden'), accent: true });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[100dvh] w-full flex-col overflow-hidden bg-white sm:max-h-[90vh] sm:max-w-3xl sm:flex-row sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative w-full flex-none bg-slate-100 sm:w-[46%]">
          <div
            className="flex aspect-[3/4] max-h-[60dvh] w-full snap-x snap-mandatory overflow-x-auto sm:max-h-none"
            onScroll={(e) => {
              const el = e.currentTarget;
              setPhoto(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
            }}
          >
            {images.length > 0 ? (
              images.map((src, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={src} alt={product.name} className="h-full w-full flex-none snap-center object-cover" />
              ))
            ) : (
              <div className="flex h-full w-full items-center justify-center text-sm text-slate-500">{t('noPhoto')}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="absolute left-3.5 top-3.5 flex h-10 w-10 items-center justify-center rounded-full bg-white shadow"
          >
            <ChevronLeft className="h-5 w-5 text-slate-900" />
          </button>
          {images.length > 1 && (
            <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
              {images.map((_, i) => (
                <span key={i} className={`h-[7px] w-[7px] rounded-full ${i === photo ? 'bg-white' : 'bg-white/60'}`} />
              ))}
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-col gap-3 overflow-y-auto p-4 sm:p-6">
            {categoryName && <div className="text-[13px] text-slate-600">{categoryName}</div>}
            <h2 className="text-[21px] font-extrabold leading-tight text-slate-900">{title}</h2>
            {group && (
              <div className="shrink-0" role="radiogroup" aria-label={t('chooseSize')} data-testid="public-sizes">
                <div className="mb-1.5 text-[13px] font-semibold text-slate-600">{t('chooseSize')}</div>
                <div className="flex flex-wrap gap-2">
                  {group.variants.map((v) => {
                    const active = v.product.id === product.id;
                    return (
                      <button
                        key={v.product.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`public-size-${v.product.id}`}
                        onClick={() => {
                          setChosenId(v.product.id);
                          setQuantity(1);
                        }}
                        className={`inline-flex h-10 min-w-12 items-center justify-center rounded-xl border px-3.5 text-sm font-bold ${
                          active ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                        }`}
                      >
                        {v.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {shown && pickedDays != null ? (
              <div className="shrink-0 rounded-[14px] border border-slate-200 p-3.5" data-testid="public-days-price">
                <div className="flex items-center justify-between gap-3 text-sm font-semibold text-slate-700">
                  <span>
                    <span data-testid="public-range">
                      {formatShortDay(shown.pickup, locale)} → {formatShortDay(shown.return, locale)}
                    </span>
                    {' · '}
                    <b className="text-slate-900" data-testid="public-days">
                      {tb('days', { count: pickedDays })}
                    </b>
                  </span>
                  {cart && booking?.onChangeDates && (
                    <button type="button" onClick={booking.onChangeDates} className="font-bold text-blue-700" data-testid="sheet-change-dates">
                      {tb('change')}
                    </button>
                  )}
                </div>
                <div className="mt-1 text-[26px] font-extrabold tabular-nums text-blue-700" data-testid="public-days-amount">
                  {forDays ? money(forDays.amount) : t('priceHidden')}
                  {forDays && pickedPrice?.kind === 'once' && <span className="ml-1 text-sm font-semibold text-slate-600">{t('perRent')}</span>}
                </div>
                {breakdown && <div className="text-[13px] text-slate-600">{breakdown}</div>}
              </div>
            ) : tableCard ? (
              <div className="shrink-0 rounded-[14px] border border-slate-200 p-3.5" data-testid="public-price-card">
                <div className="text-sm font-semibold text-slate-700">{t('rentPrice')}</div>
                <div className="mt-1 text-[26px] font-extrabold tabular-nums text-blue-700">
                  {money(tiers ? tiers.first.price : tableCard.kind === 'daily' ? tableCard.perDay : 0)}
                  <span className="ml-1 text-sm font-semibold text-slate-600">
                    {tiers ? t('firstDays', { count: tiers.first.days }) : t('perDay')}
                  </span>
                </div>
                {tiers && tiers.more.length > 0 && (
                  <div className="text-[13px] text-slate-600">
                    {tiers.more.map((r) => t('tierPrice', { count: r.days, price: money(r.price) })).join(' · ')}
                  </div>
                )}
                {tiers?.extra && (
                  <div className="text-[13px] text-slate-600">
                    {tiers.extra.kind === 'perDay'
                      ? t('extraEachDay', { price: money(tiers.extra.price) })
                      : t('holdLast', { count: tiers.extra.days, price: money(tiers.extra.price) })}
                  </div>
                )}
                {bookable && <div className="mt-1.5 text-[13px] text-slate-500">{t('pickToSeePrice')}</div>}
              </div>
            ) : null}
            {rows.length > 0 && (
              <div className="shrink-0 overflow-hidden rounded-[14px] border border-slate-200">
                {rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex justify-between gap-3 border-b border-slate-200 px-3.5 py-3 text-[15px] last:border-b-0"
                  >
                    <span className="text-slate-700">{row.label}</span>
                    <b className={`font-extrabold ${row.accent ? 'text-blue-700' : 'text-slate-900'}`}>{row.value}</b>
                  </div>
                ))}
              </div>
            )}
            {cart ? (
              <>
                {product.description && <p className="whitespace-pre-line text-sm text-slate-700">{product.description}</p>}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-semibold text-slate-600">
                    {tb('quantity')}
                    {chosenState.stock && (
                      <span
                        className={`block text-[12.5px] font-bold ${
                          stockLevel(chosenState.stock.available) === 'full' ? 'text-red-700' : stockLevel(chosenState.stock.available) === 'low' ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                        data-testid="sheet-stock"
                      >
                        {chosenState.stock.available === 0
                          ? tb('fullOn', { date: formatShortDay(chosenState.stock.date, locale) })
                          : tb('leftFor', {
                              count: chosenState.stock.available,
                              range: `${formatShortDay(cart.pickup, locale)} → ${formatShortDay(cart.return, locale)}`,
                            })}
                      </span>
                    )}
                    {chosenState.inCart > 0 && <span className="block text-[12.5px] font-normal text-slate-500">{tb('inCart', { count: chosenState.inCart })}</span>}
                  </span>
                  <span className="inline-flex h-10 flex-none items-center rounded-full border border-slate-300">
                    <button type="button" aria-label="−" onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="flex h-10 w-10 items-center justify-center text-blue-700">
                      <Minus className="h-4 w-4" />
                    </button>
                    <b className="min-w-[24px] text-center font-medium" data-testid="sheet-qty">
                      {quantity}
                    </b>
                    <button type="button" aria-label="+" onClick={() => setQuantity((q) => Math.min(MAX_ITEM_QUANTITY, q + 1))} className="flex h-10 w-10 items-center justify-center text-blue-700">
                      <Plus className="h-4 w-4" />
                    </button>
                  </span>
                </div>
              </>
            ) : picking && booking ? (
              <BookingPicker
                key={product.id}
                tenantKey={booking.tenantKey}
                product={product}
                outlets={booking.outlets}
                currency={currency}
                todayKey={booking.todayKey}
                draft={booking.draft}
                pageOutletId={booking.pageOutletId}
                showPublicPrice={showPublicPrice}
                publicPriceMode={publicPriceMode}
                showStock={booking.showStock === true}
                onRangeChange={setPicked}
                onAdd={(where, quantity) => {
                  booking.onAdd(where, quantity, product);
                  onClose();
                }}
              />
            ) : (
              <>
                {product.description && <p className="whitespace-pre-line text-sm text-slate-700">{product.description}</p>}
                {!bookable && <p className="text-[13px] text-slate-600">{t('askNote')}</p>}
              </>
            )}
          </div>
          {cart && booking && (
            <div className="mt-auto border-t border-slate-200 px-4 pb-5 pt-3 sm:px-6">
              <button
                type="button"
                onClick={() => {
                  booking.onAdd({ outletId: cart.outletId, pickupDate: cart.pickup, returnDate: cart.return }, quantity, product);
                  onClose();
                }}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-blue-700 text-[15px] font-bold text-white"
                data-testid="sheet-add"
              >
                {(() => {
                  const sum = pickedPrice && pickedDays != null ? estimateFor(pickedPrice, pickedDays, quantity, currencyMinorUnit(currency)) : null;
                  return sum != null ? tb('addWithTotal', { price: money(sum) }) : tb('addToRequest');
                })()}
              </button>
            </div>
          )}
          {bookable && !picking && !cart && (
            <div className="mt-auto border-t border-slate-200 px-4 pb-5 pt-3 sm:px-6">
              <button
                type="button"
                onClick={() => setPicking(true)}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-blue-700 text-[15px] font-bold text-white"
                data-testid="booking-start"
              >
                {tb('book')}
              </button>
            </div>
          )}
          {!bookable && (tel || (links?.length ?? 0) > 0) && (
            <div className="mt-auto flex flex-col gap-2.5 border-t border-slate-200 px-4 pb-5 pt-3 sm:px-6">
              {tel && (
                <a href={tel} className="flex h-12 w-full items-center justify-center rounded-xl bg-blue-700 text-[15px] font-bold text-white">
                  {t('callShop')}
                </a>
              )}
              <ShopLinks links={links} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
