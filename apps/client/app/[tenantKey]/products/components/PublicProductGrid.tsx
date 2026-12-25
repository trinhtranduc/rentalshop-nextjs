'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Minus, Plus, Search, ShoppingCart } from 'lucide-react';
import { Pagination } from '@rentalshop/ui';
import type { Product, Category } from '@rentalshop/types';
import { useLocale, useTranslations } from 'next-intl';
import { currencyMinorUnit, getLocalDateKey, publicBookingApi, type OutletLink } from '@rentalshop/utils';
import { catalogShowsPrices, formatShopMoney, productPriceLines } from '../lib/public-shop';
import { bookingPrice, priceForDays, publicPriceFor, type PublicPriceMode } from '../lib/public-price';
import { ModeCardPrice } from './ModeCardPrice';
import {
  addToRequest,
  canBook,
  cartDays,
  cartIsFull,
  emptyRequest,
  formatShortDay,
  itemCount,
  loadRequest,
  MAX_CART_ITEMS,
  MAX_ITEM_QUANTITY,
  quantityOf,
  saveRequest,
  setItemQuantity,
  stockLevel,
  withRange,
  type BookingRequestDraft,
  type RequestItem,
} from '../lib/booking';
import { cartEstimate } from '../lib/cart';
import { PublicProductSheet } from './PublicProductSheet';
import { CartPanel, type CartStock } from './CartPanel';
import { RentalDatesPanel } from './RentalDatesPanel';
import type { BookingOutlet } from './BookingPicker';
import { ImageSearchPanel } from './ImageSearchPanel';
import { ScanSearchIcon } from './AiSearchIcon';
import { canSearchByImage } from '../lib/image-search';
import { groupTiles, lowestLoai, tileOf, type ProductTile } from '../lib/variants';

interface PublicProductGridProps {
  products: Product[];
  categories: Category[];
  currency?: string | null;
  phone?: string | null;
  /** #1643 / #1722 links of the page's branch (Zalo, Facebook…), shown where a Zalo button made from the phone was */
  links?: OutletLink[] | null;
  pagination?: {
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
  };
  /** #1124 */
  tenantKey?: string;
  onlineBooking?: boolean;
  outlets?: BookingOutlet[];
  /** #1128: the shop has products indexed for image search */
  imageSearchAvailable?: boolean;
  /** #1174: false → catalogue shows Liên hệ */
  showPublicPrice?: boolean;
  /** #1710 "Cách tính giá": null = not chosen, prices as before */
  publicPriceMode?: PublicPriceMode | null;
  /** #1646: the booking calendar shows units left under each day */
  showPublicStock?: boolean;
  /** #1722 one branch for the page: the header's choice is the cart's branch */
  selectedOutletId?: number | null;
  onSelectOutlet?: (outletId: number) => void;
  /** the URL named a branch (`?outlet=`): it wins over the branch of a saved cart */
  outletFromUrl?: boolean;
  /** #1724 the list of another branch is loading: the current one is dimmed */
  loading?: boolean;
  /** #1305 the `productVariants` flag: one tile per main product, size row in the sheet; off = every loại is a product as before */
  variantsOn?: boolean;
}

const SHOP_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** #1305 units left for a main product: its loại added up; the earliest "full on" day when none is left */
function sumLeft(parts: Array<{ available: number; date: string } | undefined>): { available: number; date: string } | undefined {
  const known = parts.filter((p): p is { available: number; date: string } => p != null);
  if (known.length === 0) return undefined;
  const available = known.reduce((n, p) => n + p.available, 0);
  const date = known.map((p) => p.date).sort()[0];
  return { available, date };
}
const browserStorage = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

/** Where the dates panel was opened from; `add`: the product a + was tapped on before the cart had days */
/** #1734 dates open as a sheet/modal (cart / +), not an anchored bar next to search */
type DatesPanel = { add?: Product };

/**
 * #665 — search, category chips, product cards and the detail sheet.
 * #1722 "Giỏ thuê": Ngày thuê bar (branch + days once for the cart), + / − on the cards with the price for those days and
 * the units left (#1646), the cart as a bottom bar + sheet on phones and a right column from lg.
 */
export function PublicProductGrid({
  products,
  categories,
  currency,
  phone,
  links,
  pagination,
  tenantKey,
  onlineBooking = false,
  outlets = [],
  imageSearchAvailable = false,
  showPublicPrice = true,
  publicPriceMode = null,
  showPublicStock = false,
  selectedOutletId = null,
  onSelectOutlet,
  outletFromUrl = false,
  loading = false,
  variantsOn = false,
}: PublicProductGridProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations('products');
  const tp = useTranslations('products.public');
  const locale = useLocale();
  const money = (amount: number) => formatShopMoney(amount, currency, locale);
  const showPrices = catalogShowsPrices(showPublicPrice);

  const currentCategoryId = searchParams.get('categoryId') ? parseInt(searchParams.get('categoryId')!, 10) : null;
  const currentSearch = searchParams.get('search') || '';
  const currentPage = parseInt(searchParams.get('page') || '1', 10);
  const [query, setQuery] = useState(currentSearch);
  const [opened, setOpened] = useState<Product | null>(null);
  const tb = useTranslations('products.public.booking');
  const bookingOn = Boolean(tenantKey && onlineBooking && outlets.some((o) => o.acceptsOnlineBooking));
  const [draft, setDraft] = useState<BookingRequestDraft>(emptyRequest());
  const [reviewing, setReviewing] = useState(false);
  const [notice, setNotice] = useState<'added' | 'full' | null>(null);
  const [panel, setPanel] = useState<DatesPanel | null>(null);
  const todayKey = getLocalDateKey(new Date(), SHOP_TIME_ZONE);
  const accepting = outlets.filter((o) => o.acceptsOnlineBooking);
  // #1722 the cart's branch is the page's branch when it takes requests; a single accepting branch is the only choice
  const cartOutlet = accepting.find((o) => o.id === selectedOutletId) ?? null;
  const range = cartDays(draft);
  const minorUnit = currencyMinorUnit(currency);
  const imageSearchOn = canSearchByImage({ tenantKey, imageSearchAvailable });
  const [pickSignal, setPickSignal] = useState(0);
  const tiles = useMemo(() => groupTiles(products as Array<Product & { groupId?: number | null; variantName?: string | null }>, variantsOn), [products, variantsOn]) as Array<ProductTile<Product & { groupId?: number | null; variantName?: string | null }>>;
  const ti = useTranslations('products.public.imageSearch');

  // The cart is read after mount (no localStorage on the server). Days before today are dropped; without `?outlet=`
  // the page follows the branch the saved cart was made for.
  useEffect(() => {
    if (!bookingOn || !tenantKey) return;
    const loaded = loadRequest(browserStorage(), tenantKey, todayKey);
    setDraft(loaded);
    if (!outletFromUrl && loaded.items.length > 0 && loaded.outletId && loaded.outletId !== selectedOutletId && accepting.some((o) => o.id === loaded.outletId)) {
      onSelectOutlet?.(loaded.outletId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingOn, tenantKey]);

  const updateDraft = (next: BookingRequestDraft) => {
    setDraft(next);
    if (tenantKey) saveRequest(browserStorage(), tenantKey, next);
  };

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  // #1722 / #1646 units left for the cart's days: the page's products, the cart's and the open one, in one call
  const stockIds = useMemo(() => {
    const ids = [...(opened ? [opened.id] : []), ...draft.items.map((i) => i.productId), ...products.map((p) => p.id)];
    return [...new Set(ids)].slice(0, 100);
  }, [opened, draft.items, products]);
  const rangeKey = bookingOn && showPublicStock && cartOutlet && range ? `${cartOutlet.id}:${range.pickup}:${range.return}` : null;
  const idsKey = stockIds.join(',');
  const [stock, setStock] = useState<{ rangeKey: string; map: CartStock } | null>(null);
  useEffect(() => {
    if (!rangeKey || !tenantKey || !cartOutlet || !range || stockIds.length === 0) return;
    let cancelled = false;
    void publicBookingApi
      .stock(tenantKey, { outletId: cartOutlet.id, from: range.pickup, to: range.return, productIds: stockIds })
      .then((res) => {
        if (cancelled || !res.success || !res.data?.showStock) return;
        setStock({ rangeKey, map: new Map(res.data.products.map((p) => [p.productId, { available: p.available, date: p.date }])) });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, idsKey, tenantKey]);
  const stockMap = rangeKey && stock?.rangeKey === rangeKey ? stock.map : null;

  const priceOf = (product: Product) => bookingPrice(showPrices ? publicPriceFor(product, publicPriceMode) : null, productPriceLines(product).main, showPrices);
  const bookable = (product: Product) =>
    bookingOn &&
    canBook({
      onlineBooking: true,
      outlets,
      hasRentPrice: productPriceLines(product).main != null || (product as { hasRentPrice?: boolean }).hasRentPrice === true,
      showPublicPrice,
    });
  const itemFor = (product: Product, quantity: number): RequestItem => {
    const main = productPriceLines(product).main;
    // #1710: with a chosen mode the estimate follows the shop's rule (block table, per day, per rental)
    const modePrice = showPublicPrice ? publicPriceFor(product, publicPriceMode) : null;
    return {
      productId: product.id,
      name: product.name,
      quantity,
      unitPrice: main?.amount ?? null,
      perDay: main?.unit === 'day',
      ...(modePrice ? { price: modePrice } : {}),
      image: product.images?.[0] ?? null,
    };
  };
  const addItem = (base: BookingRequestDraft, product: Product, quantity: number, where: { outletId: number; pickupDate: string; returnDate: string }) => {
    if (cartIsFull(base, product.id)) {
      setNotice('full');
      return base;
    }
    setNotice('added');
    return addToRequest(base, where, itemFor(product, quantity));
  };
  // + on a card: the cart has days and a branch → one more; else the dates panel first, then this product
  const plusOne = (product: Product) => {
    if (!range || !cartOutlet) {
      setPanel({ add: product });
      return;
    }
    updateDraft(addItem(draft, product, 1, { outletId: cartOutlet.id, pickupDate: range.pickup, returnDate: range.return }));
  };
  const applyDates = (choice: { outletId: number; pickupDate: string; returnDate: string }) => {
    let next = withRange(draft, choice);
    if (panel?.add) next = addItem(next, panel.add, 1, choice);
    updateDraft(next);
    if (choice.outletId !== selectedOutletId) onSelectOutlet?.(choice.outletId);
    setPanel(null);
  };
  const count = itemCount(draft);
  const total = range ? cartEstimate(draft.items, range.days, minorUnit) : null;
  const barShown = bookingOn && count > 0 && !reviewing && !panel && !opened;

  const updateFilters = useCallback(
    (updates: { categoryId?: number | null; search?: string; page?: number }) => {
      const params = new URLSearchParams(searchParams.toString());
      if (updates.categoryId !== undefined) {
        if (updates.categoryId) params.set('categoryId', String(updates.categoryId));
        else params.delete('categoryId');
      }
      if (updates.search !== undefined) {
        if (updates.search) params.set('search', updates.search);
        else params.delete('search');
      }
      if (updates.page !== undefined) {
        if (updates.page > 1) params.set('page', String(updates.page));
        else params.delete('page');
      }
      const qs = params.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams]
  );

  // Search once typing stops
  useEffect(() => {
    if (query.trim() === currentSearch) return;
    const timer = setTimeout(() => updateFilters({ search: query.trim(), page: 1 }), 400);
    return () => clearTimeout(timer);
  }, [query, currentSearch, updateFilters]);

  const categoryName = (product: Product) => {
    const id = product.categoryId || product.category?.id;
    return categories.find((c) => c.id === id)?.name || product.category?.name;
  };

  const totalPages = pagination ? Math.ceil(pagination.total / pagination.limit) : 1;
  const filtered = Boolean(currentSearch || currentCategoryId);
  const chip = (active: boolean) =>
    `inline-flex h-9 flex-none items-center whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold ${
      active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'
    }`;

  return (
    <main className={`mx-auto w-full max-w-[1280px] px-4 sm:px-5 ${barShown ? 'pb-24 lg:pb-0' : ''}`}>
      <div className="sticky top-0 z-10 bg-slate-50 pb-2.5 pt-4">
        <label className="flex h-[46px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5">
          <Search className="h-[18px] w-[18px] flex-none text-slate-500" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tp('searchPlaceholder')}
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-slate-900 outline-none placeholder:text-slate-500"
          />
          {imageSearchOn && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setPickSignal((n) => n + 1);
              }}
              aria-label={ti('cameraButton')}
              data-testid="image-search-camera"
              className="ai-search-gradient flex h-9 w-[42px] flex-none items-center justify-center rounded-[10px] text-white"
            >
              <ScanSearchIcon className="h-5 w-5" />
            </button>
          )}
        </label>
        {categories.length > 0 && (
          <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
            <button type="button" className={chip(!currentCategoryId)} onClick={() => updateFilters({ categoryId: null, page: 1 })}>
              {tp('all')}
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={chip(currentCategoryId === c.id)}
                onClick={() => updateFilters({ categoryId: c.id, page: 1 })}
              >
                {c.name || t('uncategorized')}
              </button>
            ))}
          </div>
        )}
      </div>

      {imageSearchOn && tenantKey && (
        <div className="mt-2">
          <ImageSearchPanel
            tenantKey={tenantKey}
            currency={currency}
            phone={phone}
            links={links}
            pickSignal={pickSignal}
            showPublicPrice={showPublicPrice}
            publicPriceMode={publicPriceMode}
            onOpen={(product) => setOpened(product as unknown as Product)}
          />
        </div>
      )}

      {pagination && pagination.total > 0 && (
        <div className="mb-3 mt-1.5 text-[13px] text-slate-600">{tp('count', { count: pagination.total })}</div>
      )}

      <div className={bookingOn ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-5' : ''}>
      <div data-testid="public-product-list" aria-busy={loading} className={`min-w-0 transition-opacity ${loading ? 'pointer-events-none opacity-50' : ''}`}>
      {products.length > 0 ? (
        <>
          <div className={`grid grid-cols-2 gap-3 pb-10 sm:gap-[18px] md:grid-cols-3 ${bookingOn ? '' : 'lg:grid-cols-4'}`}>
            {tiles.map((tile) => {
              // #1305 a main product: the card shows its lowest-priced loại ("từ" when they differ); + opens the sheet to pick one
              const group = tile.variants;
              const lowest = group ? lowestLoai(tile, (p) => productPriceLines(p).main?.amount ?? null) : null;
              const product = lowest ? lowest.product : tile.product;
              const prices = productPriceLines(product);
              const modePrice = publicPriceFor(product, publicPriceMode);
              const image = product.images?.[0];
              const canAdd = bookable(product);
              const qty = group ? group.reduce((n, v) => n + quantityOf(draft, v.product.id), 0) : quantityOf(draft, product.id);
              // #1722 with cart days: the price of one unit for those days, and the units left (#1646)
              const forDays = canAdd && range ? priceForDays(priceOf(product), range.days, minorUnit) : null;
              const once = canAdd && range ? priceOf(product).kind === 'once' : false;
              const left = canAdd
                ? group
                  ? sumLeft(group.map((v) => stockMap?.get(v.product.id)))
                  : stockMap?.get(product.id)
                : undefined;
              const level = left ? stockLevel(left.available) : null;
              return (
                <div
                  key={tile.product.id}
                  className="relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left transition-shadow hover:shadow-md"
                  data-testid="public-product-card"
                  data-product-id={tile.product.id}
                >
                  <div className="relative">
                    <button type="button" onClick={() => setOpened(tile.product)} className="relative block aspect-[3/4] w-full overflow-hidden bg-slate-100" aria-label={tile.name}>
                      {image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={image} alt={tile.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                      ) : (
                        <span className="absolute inset-0 flex items-center justify-center text-xs text-slate-500">{tp('noPhoto')}</span>
                      )}
                    </button>
                    {canAdd && group && (
                      <button
                        type="button"
                        aria-label={tb('addItem', { name: tile.name })}
                        onClick={() => setOpened(tile.product)}
                        data-testid="card-add"
                        className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-blue-700 text-white shadow"
                      >
                        <Plus className="h-5 w-5" />
                        {qty > 0 && (
                          <b className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-white bg-slate-900 px-1 text-[11px]" data-testid="card-group-qty">
                            {qty}
                          </b>
                        )}
                      </button>
                    )}
                    {canAdd &&
                      !group &&
                      (qty > 0 ? (
                        <span className="absolute bottom-2 right-2 inline-flex h-9 items-center rounded-full border-[1.5px] border-blue-700 bg-white text-blue-700 shadow" data-testid="card-stepper">
                          <button type="button" aria-label={tb('lessItem', { name: product.name })} onClick={() => updateDraft(setItemQuantity(draft, product.id, qty - 1))} className="flex h-9 w-9 items-center justify-center">
                            <Minus className="h-4 w-4" />
                          </button>
                          <b className="min-w-[16px] text-center text-sm text-slate-900">{qty}</b>
                          <button
                            type="button"
                            aria-label={tb('moreItem', { name: product.name })}
                            disabled={qty >= MAX_ITEM_QUANTITY}
                            onClick={() => updateDraft(setItemQuantity(draft, product.id, qty + 1))}
                            className="flex h-9 w-9 items-center justify-center disabled:opacity-30"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={tb('addItem', { name: product.name })}
                          onClick={() => plusOne(product)}
                          data-testid="card-add"
                          className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-blue-700 text-white shadow"
                        >
                          <Plus className="h-5 w-5" />
                        </button>
                      ))}
                  </div>
                  <button type="button" tabIndex={-1} onClick={() => setOpened(tile.product)} className="flex flex-1 flex-col gap-1 px-2.5 pb-3 pt-2.5 text-left sm:px-3.5 sm:pb-3.5 sm:pt-3">
                    <div className="text-sm font-bold leading-snug text-slate-900 sm:text-[15px]">{tile.name}</div>
                    {lowest?.differs && showPrices && (
                      <div className="-mb-0.5 text-[12px] font-semibold text-slate-500" data-testid="card-from">
                        {tp('fromLabel')}
                      </div>
                    )}
                    {canAdd && range ? (
                      <div className="text-[15px] font-extrabold leading-tight text-blue-700 sm:text-[17px]" data-testid="card-days-price">
                        {!showPrices || !forDays ? tp('priceHidden') : money(forDays.amount)}
                        {showPrices && forDays && (
                          <span className="block text-[12px] font-semibold text-slate-500">{once ? tp('perRent') : tb('days', { count: range.days })}</span>
                        )}
                      </div>
                    ) : showPrices && modePrice ? (
                      <>
                        <ModeCardPrice price={modePrice} money={money} className="text-[15px] font-extrabold text-blue-700 sm:text-[17px]" />
                        {prices.sale != null && (
                          <div className="text-[13px] text-slate-600">{tp('sale', { price: money(prices.sale) })}</div>
                        )}
                      </>
                    ) : showPrices ? (
                      <>
                        {prices.main && (
                          <div className="text-[15px] font-extrabold text-blue-700 sm:text-[17px]">
                            {money(prices.main.amount)}{' '}
                            <span className="text-[13px] font-semibold text-slate-600">
                              {prices.main.unit === 'day' ? tp('perDay') : tp('perRent')}
                            </span>
                          </div>
                        )}
                        {prices.daily != null && (
                          <div className="text-[13px] font-semibold text-slate-900">{tp('orDaily', { price: money(prices.daily) })}</div>
                        )}
                        {prices.sale != null && (
                          <div className="text-[13px] text-slate-600">{tp('sale', { price: money(prices.sale) })}</div>
                        )}
                      </>
                    ) : (
                      <div className="text-[15px] font-extrabold text-blue-700 sm:text-[17px]">{tp('priceHidden')}</div>
                    )}
                    {left && (
                      <div
                        className={`text-[12px] font-bold ${level === 'full' ? 'text-red-700' : level === 'low' ? 'text-amber-700' : 'text-emerald-700'}`}
                        data-testid="card-stock"
                      >
                        {left.available === 0 ? tb('fullOn', { date: formatShortDay(left.date, locale) }) : tb('left', { count: left.available })}
                      </div>
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {pagination && totalPages > 1 && (
            <div className="pb-10">
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                total={pagination.total}
                limit={pagination.limit}
                onPageChange={(page: number) => {
                  updateFilters({ page });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                itemName={t('productsPlural')}
              />
            </div>
          )}
        </>
      ) : (
        <div className="py-16 text-center">
          <h3 className="mb-2 text-lg font-semibold text-slate-900">{filtered ? t('noProductsFound') : t('noProducts')}</h3>
          <p className="text-slate-500">{filtered ? t('tryDifferentSearch') : t('checkBackLater')}</p>
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                updateFilters({ categoryId: null, search: '', page: 1 });
              }}
              className="mt-4 h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-900"
            >
              {t('clearFilters')}
            </button>
          )}
        </div>
      )}
      </div>
      {bookingOn && tenantKey && (
        <aside className="hidden lg:sticky lg:top-[88px] lg:block lg:max-h-[calc(100vh-104px)] lg:overflow-y-auto lg:pb-6">
          <CartPanel
            variant="side"
            tenantKey={tenantKey}
            draft={draft}
            outlet={cartOutlet}
            currency={currency}
            showPublicPrice={showPublicPrice}
            stock={stockMap}
            onQuantity={(productId, quantity) => updateDraft(setItemQuantity(draft, productId, quantity))}
            onChangeDates={() => setPanel({})}
            onSent={() => updateDraft(emptyRequest())}
          />
        </aside>
      )}
      </div>

      {opened && (
        <PublicProductSheet
          product={opened}
          group={(() => {
            const tile = tileOf(tiles, opened.id);
            return tile?.variants ? { name: tile.name, variants: tile.variants } : null;
          })()}
          categoryName={categoryName(opened)}
          currency={currency}
          phone={phone}
          links={links}
          onClose={() => setOpened(null)}
          showPublicPrice={showPublicPrice}
          publicPriceMode={publicPriceMode}
          booking={
            bookingOn && tenantKey
              ? {
                  tenantKey,
                  enabled: true,
                  showStock: showPublicStock,
                  outlets,
                  todayKey,
                  draft: { ...draft, outletId: cartOutlet?.id ?? draft.outletId },
                  pageOutletId: cartOutlet?.id ?? null,
                  // #1722 the cart already has days and a branch: no calendar in the sheet, only "Đổi"
                  cart: range && cartOutlet ? { outletId: cartOutlet.id, pickup: range.pickup, return: range.return } : null,
                  inCart: quantityOf(draft, opened.id),
                  stock: stockMap?.get(opened.id) ?? null,
                  // #1305 the size picked in the sheet changes the product: its own count in the cart and units left
                  byProduct: (id: number) => ({ inCart: quantityOf(draft, id), stock: stockMap?.get(id) ?? null }),
                  onChangeDates: () => setPanel({}),
                  onAdd: (where, quantity, chosen) => {
                    updateDraft(addItem(draft, (chosen as Product | undefined) ?? opened, quantity, where));
                    if (where.outletId !== selectedOutletId) onSelectOutlet?.(where.outletId);
                  },
                }
              : undefined
          }
        />
      )}

      {barShown && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
          <button
            type="button"
            onClick={() => setReviewing(true)}
            data-testid="booking-bar"
            className="mx-auto flex h-14 w-full max-w-lg items-center gap-3 rounded-2xl bg-slate-900 px-4 text-left text-white shadow-lg"
          >
            <ShoppingCart className="h-5 w-5 flex-none" aria-hidden />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[13px] font-semibold text-slate-200">{tb('requestBar', { count })}</span>
              {showPrices && total != null && (
                <b className="block text-[16px] tabular-nums" data-testid="booking-bar-total">
                  {money(total)}
                </b>
              )}
            </span>
            <span className="flex-none rounded-xl bg-blue-600 px-3 py-2 text-sm font-bold">{tb('viewRequest')}</span>
          </button>
        </div>
      )}
      {notice && (
        <p
          role="status"
          className="fixed inset-x-0 bottom-[84px] z-[70] mx-auto w-fit rounded-full bg-slate-900 px-4 py-2 text-[13px] font-semibold text-white shadow-lg lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0"
          data-testid="cart-notice"
        >
          {notice === 'full' ? tb('cartFull', { max: MAX_CART_ITEMS }) : tb('added')}
        </p>
      )}

      {reviewing && tenantKey && (
        <div className="lg:hidden">
          <CartPanel
            variant="sheet"
            tenantKey={tenantKey}
            draft={draft}
            outlet={cartOutlet}
            currency={currency}
            showPublicPrice={showPublicPrice}
            stock={stockMap}
            onQuantity={(productId, quantity) => {
              const next = setItemQuantity(draft, productId, quantity);
              updateDraft(next);
              if (next.items.length === 0) setReviewing(false);
            }}
            onChangeDates={() => setPanel({})}
            onSent={() => updateDraft(emptyRequest())}
            onClose={() => setReviewing(false)}
          />
        </div>
      )}

      {panel && (
        <RentalDatesPanel
          outlets={accepting}
          outletId={cartOutlet?.id ?? null}
          range={{ pickup: draft.pickupDate, return: draft.returnDate }}
          todayKey={todayKey}
          onDone={applyDates}
          onClose={() => setPanel(null)}
        />
      )}
    </main>
  );
}
