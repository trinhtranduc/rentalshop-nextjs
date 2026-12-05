'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { publicImageSearchApi, type PublicImageSearchProduct } from '@rentalshop/utils';
import { catalogShowsPrices, formatShopMoney, productPriceLines, telLink } from '../lib/public-shop';
import type { OutletLink } from '@rentalshop/utils';
import { ShopLinks } from './ShopLinks';
import { publicPriceFor, type PublicPriceMode } from '../lib/public-price';
import { ModeCardPrice } from './ModeCardPrice';
import { checkPickedImage, downscaleForSearch, imageSearchView, similarityPercent, type ImageSearchView } from '../lib/image-search';

interface ImageSearchPanelProps {
  tenantKey: string;
  currency?: string | null;
  phone?: string | null;
  /** #1722 the branch's own links, shown instead of a Zalo button made from the phone */
  links?: OutletLink[] | null;
  /** Opens the product sheet (with "Đặt thuê" when the shop takes online requests) */
  onOpen: (product: PublicImageSearchProduct) => void;
  /** The camera button in the search bar asks the panel to pick a photo */
  pickSignal: number;
  showPublicPrice?: boolean;
  /** #1710 */
  publicPriceMode?: PublicPriceMode | null;
}

/**
 * #1128 / #1734 — image search without the idle "Có ảnh mẫu?" banner (camera lives next to search).
 * Hidden file input + results after the visitor picks a photo. The photo is not stored.
 */
export function ImageSearchPanel({ tenantKey, currency, phone, links, onOpen, pickSignal, showPublicPrice, publicPriceMode = null }: ImageSearchPanelProps) {
  const t = useTranslations('products.public.imageSearch');
  const tp = useTranslations('products.public');
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [view, setView] = useState<ImageSearchView>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const locale = useLocale();
  const money = (amount: number) => formatShopMoney(amount, currency, locale);

  useEffect(() => {
    if (pickSignal > 0) input.current?.click();
  }, [pickSignal]);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const search = async (file: File) => {
    const problem = checkPickedImage(file);
    if (problem) {
      setView({ kind: 'error', messageKey: problem });
      return;
    }
    setPreview(URL.createObjectURL(file));
    setBusy(true);
    setView({ kind: 'idle' });
    const image = await downscaleForSearch(file);
    const result = await publicImageSearchApi.search(tenantKey, image, image === file ? file.name || 'photo.jpg' : 'photo.jpg');
    setView(imageSearchView(result));
    setBusy(false);
  };

  const close = () => {
    setPreview(null);
    setView({ kind: 'idle' });
  };

  const tel = telLink(phone);
  const open = preview != null || view.kind !== 'idle' || busy;

  return (
    <section aria-label={t('title')} className={open ? 'mb-4' : undefined} data-testid="image-search">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        data-testid="image-search-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void search(file);
        }}
      />

      {open && (
        <div className="mt-2 rounded-2xl border-2 border-emerald-500 bg-white p-3 sm:p-4" data-testid="image-search-results">
          <div className="flex items-start gap-3">
            {preview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt={t('yourPhoto')} className="h-20 w-20 flex-none rounded-xl object-cover sm:h-24 sm:w-24" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-bold text-slate-900">
                {busy ? t('searching') : view.kind === 'results' ? t('resultsTitle', { count: view.products.length }) : t('yourPhoto')}
              </div>
              {busy && <Loader2 className="mt-2 h-5 w-5 animate-spin text-blue-700" aria-hidden />}
              {!busy && view.kind === 'error' && <p className="mt-1 text-sm text-red-700">{t(view.messageKey)}</p>}
              {!busy && view.kind === 'empty' && <p className="mt-1 text-sm text-slate-600">{t('empty')}</p>}
              {!busy && (view.kind === 'empty' || view.kind === 'error') && (tel || (links?.length ?? 0) > 0) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {tel && (
                    <a href={tel} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900">
                      {tp('callShop')}
                    </a>
                  )}
                  <ShopLinks links={links} />
                </div>
              )}
            </div>
            <button type="button" onClick={close} aria-label={tp('close')} className="flex-none rounded-lg p-1 text-slate-500 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </button>
          </div>

          {!busy && view.kind === 'results' && (
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {view.products.map((product) => {
                const main = productPriceLines(product).main;
                const showPrices = catalogShowsPrices(showPublicPrice);
                const modePrice = publicPriceFor(product, publicPriceMode);
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => onOpen(product)}
                    className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left hover:shadow-md"
                  >
                    <div className="relative aspect-[3/4] w-full overflow-hidden bg-slate-100">
                      {product.images?.[0] && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={product.images[0]} alt={product.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                      )}
                      <span className="absolute left-1.5 top-1.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                        {t('similar', { percent: similarityPercent(product.similarity) })}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5 px-2 pb-2 pt-1.5">
                      <div className="text-[13px] font-bold leading-snug text-slate-900">{product.name}</div>
                      {showPrices && modePrice ? (
                        <ModeCardPrice price={modePrice} money={money} className="text-[13px] font-extrabold text-blue-700" />
                      ) : showPrices && main ? (
                        <div className="text-[13px] font-extrabold text-blue-700">
                          {money(main.amount)} <span className="font-semibold text-slate-600">{main.unit === 'day' ? tp('perDay') : tp('perRent')}</span>
                        </div>
                      ) : !showPrices ? (
                        <div className="text-[13px] font-extrabold text-blue-700">{tp('priceHidden')}</div>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
