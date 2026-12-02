'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import type { PublicPrice } from '../lib/public-price';

/**
 * #1710 a card's price once the shop chose "Cách tính giá": "500.000đ / lần" (Theo lần), "từ 300.000đ" (block table),
 * "100.000đ / ngày" (per-day-only product in block mode) or "Liên hệ".
 */
export function ModeCardPrice({ price, money, className }: { price: PublicPrice; money: (amount: number) => string; className: string }) {
  const tp = useTranslations('products.public');
  const unit = 'text-[13px] font-semibold text-slate-600';
  switch (price.kind) {
    case 'contact':
      return <div className={className}>{tp('priceHidden')}</div>;
    case 'once':
      return (
        <div className={className}>
          {money(price.amount)} <span className={unit}>{tp('perRent')}</span>
        </div>
      );
    case 'daily':
      return (
        <div className={className}>
          {money(price.perDay)} <span className={unit}>{tp('perDay')}</span>
        </div>
      );
    case 'block':
      return <div className={className}>{tp('fromPrice', { price: money(price.from) })}</div>;
  }
}
