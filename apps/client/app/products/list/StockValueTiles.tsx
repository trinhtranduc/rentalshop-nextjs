'use client';

/**
 * #1756 Sản phẩm › Tất cả sản phẩm: the stock value as the Tổng quan tiles (StatTile), above the list, for the owner
 * and the branch manager. Sản phẩm count ("N mẫu" over "N cái"), Tổng vốn (orange chip "N mẫu chưa có giá vốn"),
 * Đã cho thuê được (green). Follows the branch of the list; nothing on an error or for an empty shop, so the list
 * below is never held up. Reads the summary of GET /api/analytics/stock-value (one row asked, the summary covers all).
 */
import React, { useEffect, useState } from 'react';
import { analyticsApi } from '@rentalshop/utils';
import type { T } from '../../orders/list/parts';
import { Skeleton } from '../../orders/list/parts';
import { StatTile } from '../../dashboard/overview/StatTile';
import { lacksEveryCost, missingCount, parseStockValueSummary, type StockValueSummary } from './stock-value-model';

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; summary: StockValueSummary };

/** Same grid as the Tổng quan KPI row, 280px minimum so a cost total in the billions is not cut */
const tilesGrid = 'grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4';

export function StockValueTiles({ outletId, t, money }: { outletId: number | null; t: T; money: (n: number) => string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    analyticsApi
      .getStockValue({ outletId, page: 1, limit: 1 })
      .then((res) => {
        if (!cancelled) setState(res.success ? { kind: 'ready', summary: parseStockValueSummary(res.data) } : { kind: 'failed' });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [outletId]);

  if (state.kind === 'failed') return null;
  if (state.kind === 'loading') {
    return (
      <div className={tilesGrid} aria-hidden="true">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }
  const s = state.summary;
  if (s.productCount === 0) return null;
  const none = lacksEveryCost(s);
  const missing = missingCount(s);
  return (
    <div className={tilesGrid} data-testid="stock-value-tiles">
      <StatTile
        testId="stock-value-count"
        label={t('value.productsTitle')}
        value={t('value.productCount', { count: s.productCount })}
        note={t('value.unitCount', { count: s.unitCount })}
      />
      <StatTile
        testId="stock-value-cost"
        label={t('value.costTotal')}
        value={none ? '—' : money(s.costTotal)}
        note={none ? t('value.noCostTitle') : null}
        chips={missing !== null ? [{ tone: 'warn', text: t('value.missingChip', { count: missing }) }] : []}
      />
      <StatTile
        testId="stock-value-earned"
        label={t('value.earned')}
        value={money(s.rentEarned)}
        valueClass="text-ar-done"
        note={[t('value.scope'), t('value.earnedNote')]}
      />
    </div>
  );
}
