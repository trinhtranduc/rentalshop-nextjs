'use client';

/**
 * #1745 Product detail: "Vốn hàng" box under the stock table, for the owner (whole shop) and the branch manager (own
 * branch, scoped by the API). Hidden while loading, on an error, and when the API has no row for the product
 * (no units and nothing earned in that scope).
 */
import React, { useEffect, useState } from 'react';
import { analyticsApi } from '@rentalshop/utils';
import { cardClass, type T } from '../../orders/list/parts';
import { parseStockValue, type StockValueItem } from './value-model';

export function StockValueBox({ productId, t, money }: { productId: number; t: T; money: (n: number) => string }) {
  const [item, setItem] = useState<StockValueItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    setItem(null);
    analyticsApi
      .getStockValue({ productId, page: 1, limit: 1 })
      .then((res) => {
        if (!cancelled && res.success) setItem(parseStockValue(res.data).items[0] ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [productId]);

  if (!item) return null;
  return (
    <section className={`${cardClass} flex flex-col gap-3 px-5 py-[18px]`} aria-labelledby="stock-value-title" data-testid="product-stock-value">
      <h2 id="stock-value-title" className="m-0 text-lg font-bold text-ar-ink">
        {t('value.detailTitle')}
      </h2>
      <dl className="m-0 flex flex-col gap-2 text-[15px]">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ar-muted">
            {t('value.costTotal')}
            {item.costPrice !== null && (
              <span className="text-sm"> · {t('value.unitsTimesCost', { units: item.units, cost: money(item.costPrice) })}</span>
            )}
          </dt>
          <dd className="m-0 whitespace-nowrap font-semibold tabular-nums text-ar-ink">
            {item.costTotal === null ? <span className="font-normal text-ar-late">{t('value.detailNoCost')}</span> : money(item.costTotal)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ar-muted">{t('value.earned')}</dt>
          <dd className="m-0 whitespace-nowrap font-semibold tabular-nums text-ar-done">{money(item.rentEarned)}</dd>
        </div>
      </dl>
      <p className="m-0 text-sm text-ar-muted">{t('value.detailNote')}</p>
    </section>
  );
}
