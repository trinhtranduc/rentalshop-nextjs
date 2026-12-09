'use client';

/**
 * #1745 Sản phẩm › Vốn hàng: products, units, cost total (cost × units, rented units included) and the money earned
 * from rentals that were handed over, since the shop's start. Reads GET /api/analytics/stock-value.
 * Owner: the whole shop or one branch (`?outlet=`); branch manager: their own branch (the API scopes it).
 * Staff never get the tab; opening the address sends them back to the product list.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useFormatCurrency } from '@rentalshop/ui';
import { useAuth, useOutletsData } from '@rentalshop/hooks';
import { analyticsApi } from '@rentalshop/utils';
import { FilterMenu, Skeleton, TableFooter, cardClass, outlineBtn, type T } from '../../orders/list/parts';
import { ProductsTabs } from '../list/ProductsTabs';
import { useProductsListHref } from '../list/useProductsListHref';
import {
  canPickBranch,
  lacksEveryCost,
  missingCount,
  parseStockValue,
  parseValueQuery,
  stockValueVisible,
  type StockValuePage,
} from './value-model';

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: StockValuePage };

function useStockValue(enabled: boolean, outletId: number | null, page: number, limit: number, nonce: number): State {
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setState({ kind: 'loading' });
    analyticsApi
      .getStockValue({ outletId, page, limit })
      .then((res) => {
        if (cancelled) return;
        setState(res.success ? { kind: 'ready', data: parseStockValue(res.data) } : { kind: 'failed' });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, outletId, page, limit, nonce]);
  return state;
}

const th = 'px-2 py-2 text-xs font-bold uppercase tracking-[0.06em] text-ar-muted';

function Tile({ label, value, note, noteClass = 'text-ar-muted', valueClass = 'text-ar-ink', testId }: {
  label: string;
  value: string;
  note?: string | null;
  noteClass?: string;
  valueClass?: string;
  testId: string;
}) {
  return (
    <div className={`${cardClass} flex flex-col gap-1 px-5 py-4`} data-testid={testId}>
      <span className="text-sm text-ar-muted">{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${valueClass}`}>{value}</span>
      {note && <span className={`text-sm ${noteClass}`}>{note}</span>}
    </div>
  );
}

export default function StockValuePage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations('products.web') as unknown as T;
  const money = useFormatCurrency();
  const { user } = useAuth();
  const role = (user as unknown as { role?: string } | null)?.role;
  const visible = stockValueVisible(role);
  const { outlets } = useOutletsData();
  const allHref = useProductsListHref();

  const query = parseValueQuery((k) => searchParams.get(k));
  const activeOutlets = (outlets as Array<{ id: number; name: string; isActive?: boolean | null }>).filter((o) => o.isActive !== false);
  const pickBranch = canPickBranch(role, activeOutlets);
  const outletId = pickBranch ? query.outletId : null;
  const [nonce, setNonce] = useState(0);
  const state = useStockValue(visible, outletId, query.page, query.limit, nonce);

  // Staff (and anyone without the tab) go back to the list
  useEffect(() => {
    if (user && !visible) router.replace('/products');
  }, [user, visible, router]);

  const update = useCallback(
    (patch: Record<string, string | number | null | undefined>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === '') params.delete(k);
        else params.set(k, String(v));
      }
      if (!('page' in patch)) params.delete('page');
      const qs = params.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  return (
    <div className="mx-auto box-border flex w-full max-w-[1280px] flex-col gap-4 px-4 pb-12 pt-6 text-ar-ink sm:px-8">
      <h1 className="m-0 text-2xl font-bold text-ar-ink">{t('title')}</h1>
      <ProductsTabs current="value" allHref={allHref} showValue t={t} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-ar-muted">{t('value.scope')}</p>
        {pickBranch && (
          <FilterMenu
            label={t('outlet.label')}
            value={outletId ? String(outletId) : 'all'}
            options={[{ value: 'all', label: t('value.allBranches') }, ...activeOutlets.map((o) => ({ value: String(o.id), label: o.name }))]}
            onChange={(v) => update({ outlet: v === 'all' ? null : v })}
          />
        )}
      </div>

      {state.kind === 'loading' && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
          <Skeleton className="h-64 w-full rounded-2xl" />
        </>
      )}

      {state.kind === 'failed' && (
        <div role="alert" className={`${cardClass} flex flex-wrap items-center gap-3 px-5 py-6 text-[15px] text-ar-ink`}>
          <span>{t('value.loadFailed')}</span>
          <button type="button" onClick={() => setNonce((n) => n + 1)} className={outlineBtn}>
            {t('retry')}
          </button>
        </div>
      )}

      {state.kind === 'ready' && (
        <Report
          data={state.data}
          t={t}
          money={money}
          onPage={(p) => update({ page: p > 1 ? p : null })}
          onLimit={(l) => update({ limit: l })}
        />
      )}
    </div>
  );
}

function Report({
  data,
  t,
  money,
  onPage,
  onLimit,
}: {
  data: StockValuePage;
  t: T;
  money: (n: number) => string;
  onPage: (page: number) => void;
  onLimit: (limit: number) => void;
}) {
  const s = data.summary;
  if (s.productCount === 0) {
    return <p className={`${cardClass} m-0 px-5 py-6 text-[15px] text-ar-muted`}>{t('value.empty')}</p>;
  }
  const none = lacksEveryCost(s);
  const missing = missingCount(s);
  const costText = none ? '—' : money(s.costTotal);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile testId="stock-value-count" label={t('value.products')} value={t('value.count', { products: s.productCount, units: s.unitCount })} />
        <Tile
          testId="stock-value-cost"
          label={t('value.costTotal')}
          value={costText}
          note={missing !== null ? t('value.missingCost', { count: missing }) : null}
          noteClass="text-ar-late"
        />
        <Tile testId="stock-value-earned" label={t('value.earned')} value={money(s.rentEarned)} valueClass="text-ar-done" note={t('value.earnedNote')} />
      </div>

      {none && (
        <div className={`${cardClass} flex flex-col gap-1 px-5 py-4`} role="note">
          <span className="text-[15px] font-bold text-ar-ink">{t('value.noCostTitle')}</span>
          <span className="text-sm text-ar-muted">{t('value.noCostBody')}</span>
        </div>
      )}

      <section className={`${cardClass} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[15px]" data-testid="stock-value-table">
            <thead>
              <tr className="bg-ar-surface-muted text-left">
                <th scope="col" className={`${th} pl-5`}>{t('value.col.product')}</th>
                <th scope="col" className={`${th} text-right`}>{t('value.col.units')}</th>
                <th scope="col" className={`${th} text-right`}>{t('value.col.cost')}</th>
                <th scope="col" className={`${th} text-right`}>{t('value.col.costTotal')}</th>
                <th scope="col" className={`${th} pr-5 text-right`}>{t('value.col.earned')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((it) => (
                <tr key={it.id} className="border-t border-ar-subtle">
                  <td className="py-2.5 pl-5 pr-2">
                    <Link href={`/products/${it.id}`} className="font-semibold text-ar-ink no-underline hover:underline">
                      {it.name}
                    </Link>
                    {it.category && <span className="block text-sm text-ar-muted">{it.category}</span>}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink">{it.units}</td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                    {it.costPrice === null ? <span className="text-ar-late">{t('value.noCost')}</span> : <span className="text-ar-ink-2">{money(it.costPrice)}</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-ar-ink">{it.costTotal === null ? '—' : money(it.costTotal)}</td>
                  <td className="whitespace-nowrap py-2.5 pl-2 pr-5 text-right font-semibold tabular-nums text-ar-done">{money(it.rentEarned)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-ar-line font-bold">
                <td className="py-2.5 pl-5 pr-2 text-ar-ink">{t('value.total')}</td>
                <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink">{s.unitCount}</td>
                <td />
                <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-ar-ink">{costText}</td>
                <td className="whitespace-nowrap py-2.5 pl-2 pr-5 text-right tabular-nums text-ar-done">{money(s.rentEarned)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <TableFooter page={data.page} limit={data.limit} total={data.total} totalPages={data.totalPages} onPage={onPage} onLimit={onLimit} t={t} />
      </section>
    </>
  );
}
