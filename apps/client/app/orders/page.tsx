'use client';

/**
 * Đơn hàng (#516). "Tất cả đơn" reads GET /api/orders; "Việc cần làm" and "Chưa lấy đồ" read
 * GET /api/analytics/outlet-operations. Row mapping lives in ./orders-model (unit-tested).
 * Every filter is kept in the URL. #852: an owner with 2+ branches filters by branch (`?outlets=`, the
 * Tổng quan picker); every tab and count follows it and each row shows its branch.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useFormatCurrency, useToast } from '@rentalshop/ui';
import { useAuth, useCanExportData } from '@rentalshop/hooks';
import { bookingRequestsApi, getLocalDateKey, ordersApi } from '@rentalshop/utils';
import { canSeeBookings } from './online/online-model';
import { useShopToday } from '../hooks/useShopToday';
import { CalendarContent } from '../calendar/CalendarView';
import { ViewSwitch } from './ViewSwitch';
import { exportScope, filterExportMatchesList, offersSelectAllFiltered, parseOrdersView, type OrdersView } from './orders-view-model';
import type { OrderFilters } from '@rentalshop/types';
import { DateRangeField } from '../components/date-range/RangeCalendar';
import { ICONS, ShellIcon } from '../components/shell/Icon';
import { useOutletOperations } from '../dashboard/OutletOperationsPanel';
import { paidBadgePercent, type BadgeOrderLike } from '../installments/installments-model';
import { BranchPicker } from '../dashboard/overview/BranchControls';
import { outletsParam, resolveBranchSelection, selectionOutletIds, showsBranchPicker } from '../dashboard/branch-model';
import { useBranchOptions } from '../dashboard/useBranchOptions';
import {
  CREATED_PRESETS,
  PICKUP_PRESETS,
  ORDERS_TABS,
  SORT_KEYS,
  SORTS,
  STATE_TAGS,
  STATUS_CHIPS,
  addDaysKey,
  buildOpsRows,
  buildOrderRow,
  buildReceivedRows,
  dateFilterApiParams,
  dateFilterPatch,
  dateFilterRange,
  opsCounts,
  parsePage,
  parseDateFilter,
  parsePageSize,
  parseSort,
  parseStateTag,
  parseStatus,
  parseTab,
  parseType,
  listStateFilter,
  rowBranchName,
  type CreatedPreset,
  type PickupPreset,
  type OrderRow,
  type OrderRowLike,
  type OrderStateTag,
  type OrderTypeFilter,
  type SortKey,
} from './orders-model';
import { FilterMenu, OrdersTable, RowActionLink, TableFooter, cardClass, outlineBtn, primaryBtn, type T } from './list/parts';
import { settleCollects, settleHref } from './items-received-model';
import { todoRowAction } from './row-actions-model';

interface ListState {
  rows: OrderRowLike[];
  total: number;
  totalPages: number;
  loading: boolean;
  failed: boolean;
}

/** One page of GET /api/orders; idle when `filters` is null. */
function useOrdersPage(filters: OrderFilters | null, nonce: number): ListState {
  const [state, setState] = useState<ListState>({ rows: [], total: 0, totalPages: 1, loading: !!filters, failed: false });
  const key = filters ? JSON.stringify(filters) : '';
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, failed: false }));
    ordersApi
      .searchOrders(JSON.parse(key) as OrderFilters)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          const data = res.data as { orders?: unknown[]; total?: number; totalPages?: number };
          setState({
            rows: (data.orders || []) as OrderRowLike[],
            total: data.total || 0,
            totalPages: Math.max(1, data.totalPages || 1),
            loading: false,
            failed: false,
          });
        } else setState((s) => ({ ...s, loading: false, failed: true }));
      })
      .catch(() => {
        if (!cancelled) setState((s) => ({ ...s, loading: false, failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [key, nonce]);
  return state;
}

/**
 * Count per status chip under the other filters and the Tình trạng tag (#1751), one `limit=1` request each (`total`
 * is the count). A chip the tag cannot match counts 0 without a request.
 */
function useStatusCounts(base: OrderFilters | null, state: OrderStateTag, nonce: number): Record<string, number | null> {
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const key = base ? JSON.stringify(base) : '';
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const filters = JSON.parse(key) as OrderFilters;
    const keys = STATUS_CHIPS;
    Promise.all(
      keys.map((chip) => {
        const chipFilter = listStateFilter(chip, state);
        if (!chipFilter) return Promise.resolve(0);
        return ordersApi
          .searchOrders({ ...filters, ...chipFilter, page: 1, limit: 1 })
          .then((res) => (res.success && res.data ? (res.data as { total?: number }).total ?? null : null))
          .catch(() => null);
      }),
    ).then((totals) => {
      if (!cancelled) setCounts(Object.fromEntries(keys.map((k, i) => [k, totals[i]])));
    });
    return () => {
      cancelled = true;
    };
  }, [key, state, nonce]);
  return counts;
}

/** The list when the chip and the tag cannot match (#1751): nothing to ask the API */
const NO_ORDERS: ListState = { rows: [], total: 0, totalPages: 1, loading: false, failed: false };


/** "dd/mm – dd/mm" shown on a custom-range filter button */
const rangeLabel = (r: { startDate: string; endDate: string }) =>
  `${r.startDate.slice(8)}/${r.startDate.slice(5, 7)} – ${r.endDate.slice(8)}/${r.endDate.slice(5, 7)}`;

function OrdersListView({ switcher }: { switcher: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations('orders.web') as unknown as T;
  const td = useTranslations('dashboard') as unknown as T;
  const { user, loading: authLoading } = useAuth();
  const money = useFormatCurrency();
  const canExport = useCanExportData();
  const { toastSuccess, toastError } = useToast();

  const weekdays = useMemo(() => t('weekdays').split(','), [t]);
  const todayKey = useShopToday();

  // URL state
  const tab = parseTab(searchParams.get('tab'));
  const status = parseStatus(searchParams.get('status'));
  // #1751 Tình trạng tag (`?state=`); an older link `?status=ITEMS_RECEIVED` (#1744 chip) opens `received`
  const state = parseStateTag(searchParams.get('state'), searchParams.get('status'));
  // null: the chip and the tag cannot match (e.g. Đang thuê + Đã soạn đồ), 0 orders without a request
  const chipFilter = useMemo(() => listStateFilter(status, state), [status, state]);
  const type = parseType(searchParams.get('type'));
  // #1369: "Ngày tạo" and "Ngày giao" exclude each other (one `dateField` per request)
  const { kind: dateKind, preset } = parseDateFilter(searchParams.get('created'), searchParams.get('pickup'));
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const sort = parseSort(searchParams.get('sort'));
  const page = parsePage(searchParams.get('page'));
  const limit = parsePageSize(searchParams.get('limit'));
  const q = (searchParams.get('q') || '').trim();
  const range = useMemo(() => dateFilterRange(dateKind, preset, todayKey, { from, to }), [dateKind, preset, todayKey, from, to]);

  // #852: branch picker (MERCHANT with 2+ branches). "Tất cả" = active branches, sent as explicit ids.
  const isMerchant = user?.role === 'MERCHANT';
  // Đặt online (#1124): requests still waiting for an answer
  const seesBookings = canSeeBookings(user?.role);
  const [pendingBookings, setPendingBookings] = useState(0);
  useEffect(() => {
    if (!seesBookings) return;
    let live = true;
    bookingRequestsApi
      .list({ status: 'PENDING', limit: 1 })
      .then((res) => live && res.success && res.data && setPendingBookings(res.data.counts?.PENDING ?? 0))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [seesBookings]);
  const branchOptions = useBranchOptions(!authLoading && isMerchant);
  const options = useMemo(() => branchOptions ?? [], [branchOptions]);
  const picker = showsBranchPicker(user?.role, options);
  const urlOutlets = searchParams.get('outlets');
  const branchSelection = useMemo(() => (picker ? resolveBranchSelection(options, urlOutlets, null) : []), [picker, options, urlOutlets]);
  const outletKey = selectionOutletIds(branchSelection, options, picker)?.join(',') ?? '';
  const outletIds = useMemo(() => (outletKey ? outletKey.split(',').map(Number) : undefined), [outletKey]);
  // Wait for the branch list (owner) so each list loads once, with the right branches
  const branchesReady = !authLoading && !!user && (!isMerchant || branchOptions !== null);
  const branchOf = useCallback(
    (row: OrderRow) => {
      const name = rowBranchName(row, options);
      return name ? { name, color: options.find((o) => o.id === row.outletId)?.color ?? 'bg-ar-line-strong' } : null;
    },
    [options],
  );

  const update = useCallback(
    (patch: Record<string, string | number | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === '' || v === undefined) params.delete(k);
        else params.set(k, String(v));
      }
      if (!('page' in patch)) params.delete('page');
      const query = params.toString();
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  // Filters shared by the page and the chip counts
  const base: OrderFilters = useMemo(
    () => ({
      search: q || undefined,
      orderType: (type || undefined) as OrderFilters['orderType'],
      ...dateFilterApiParams(dateKind, range),
      outletIds,
    }),
    [q, type, dateKind, range, outletIds],
  );
  const pageFilters: OrderFilters | null = useMemo(
    () => (chipFilter ? { ...base, ...chipFilter, page, limit, ...SORTS[sort] } : null),
    [base, chipFilter, page, limit, sort],
  );

  const [nonce, setNonce] = useState(0);
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  const fetched = useOrdersPage(tab === 'all' && branchesReady ? pageFilters : null, nonce);
  const list = pageFilters ? fetched : NO_ORDERS;
  const counts = useStatusCounts(tab === 'all' && branchesReady ? base : null, state, nonce);
  const ops = useOutletOperations(outletIds, branchesReady);
  const badges = opsCounts(ops.data);

  const rows = useMemo(() => {
    if (tab === 'all') return list.rows.map((o) => buildOrderRow(o, todayKey, getLocalDateKey));
    return buildOpsRows(ops.data, tab, todayKey, getLocalDateKey);
  }, [tab, list.rows, ops.data, todayKey]);
  // #1744 Việc cần làm › "Đã nhận đồ · chưa hoàn tiền": items back, money to settle (after the late returns); the row
  // button is "Thu tiền" while the customer still pays, "Hoàn tiền" otherwise
  const receivedRows = useMemo(() => (tab === 'todo' ? buildReceivedRows(ops.data, todayKey, getLocalDateKey) : []), [tab, ops.data, todayKey]);
  const receivedCount = Math.max(receivedRows.length, ops.data?.itemsReceived?.count ?? 0);
  const settleAction = useCallback(
    (row: OrderRow) => (
      <Link
        href={settleHref(row.orderNumber)}
        onClick={(e) => e.stopPropagation()}
        data-settle
        className="inline-flex h-8 items-center whitespace-nowrap rounded-lg bg-ar-primary px-3 text-sm font-semibold text-ar-on-primary no-underline hover:opacity-95"
      >
        {t(settleCollects(row.pay?.kind) ? 'received.collect' : 'received.settle')}
      </Link>
    ),
    [t],
  );
  // #1753 Việc cần làm: "↗ Giao đồ" on a hand-over row, "↩ Nhận trả" on a row due back or late (the apps' row buttons, #1740)
  const todoAction = useCallback((row: OrderRow) => {
    const action = todoRowAction(row);
    return action ? <RowActionLink orderNumber={row.orderNumber} action={action} t={t} /> : null;
  }, [t]);

  // #1199/#1222: "Đã thu 30%" next to the amount due, only for an order that has a deposit plan
  const paidPercent = useMemo(() => {
    const map: Record<number, number> = {};
    if (tab !== 'all') return map;
    for (const o of list.rows) {
      const p = paidBadgePercent(o as unknown as BadgeOrderLike);
      if (p != null) map[o.id] = p;
    }
    return map;
  }, [tab, list.rows]);

  // A page past the end (after a filter shrank the list) goes back to the last one
  useEffect(() => {
    if (tab === 'all' && !list.loading && !list.failed && page > list.totalPages) update({ page: list.totalPages > 1 ? list.totalPages : null });
  }, [tab, list.loading, list.failed, list.totalPages, page, update]);

  // Orders ticked for "Xuất Excel" (#526); kept across pages and filters until cleared
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  // #1641 "Chọn cả N đơn theo bộ lọc": the export follows the filter (every page), not the ticked rows
  const [allFiltered, setAllFiltered] = useState(false);
  const clearSelection = () => {
    setSelected(new Set());
    setAllFiltered(false);
  };
  const selection = useMemo(
    () => ({
      ids: selected,
      toggle: (id: number) => {
        setAllFiltered(false);
        setSelected((cur) => {
          const next = new Set(cur);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      },
      setMany: (ids: number[], on: boolean) => {
        setAllFiltered(false);
        setSelected((cur) => {
          const next = new Set(cur);
          ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
          return next;
        });
      },
    }),
    [selected],
  );

  const scope = exportScope(selected.size, allFiltered, list.total);
  // "Cả bộ lọc" only means something for the filter it was chosen under
  const filterKey = [tab, status, state, type, dateKind, range?.startDate, range?.endDate, outletIds?.join(','), q].join('|');
  useEffect(() => setAllFiltered(false), [filterKey]);

  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    setExporting(true);
    try {
      const chosen = allFiltered ? [] : Array.from(selected);
      const blob = await ordersApi.exportOrders(
        chosen.length
          ? { format: 'excel', orderIds: chosen }
          : {
              format: 'excel',
              dateField: dateKind === 'pickup' ? ('pickupDay' as const) : ('createdAt' as const),
              ...(range ? { period: 'custom' as const, startDate: range.startDate, endDate: range.endDate } : { period: '1year' as const }),
              status: status || undefined,
              orderType: type || undefined,
              outletIds,
            },
      );
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `don-hang-${todayKey}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toastSuccess(t('exportDone'));
    } catch {
      toastError(t('exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const [draft, setDraft] = useState({ from: range?.startDate ?? addDaysKey(todayKey, -6), to: range?.endDate ?? todayKey });
  useEffect(() => {
    if (range) setDraft({ from: range.startDate, to: range.endDate });
  }, [range]);

  const tabLabel = (key: (typeof ORDERS_TABS)[number]) => {
    const count = key === 'todo' ? badges.todo : key === 'noshow' ? badges.noshow : 0;
    return (
      <>
        {t(`tabs.${key}`)}
        {key === 'todo' && count > 0 && (
          <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-ar-danger px-1.5 text-xs font-bold text-white">{count}</span>
        )}
        {key === 'noshow' && count > 0 && <span className="text-sm font-bold text-ar-danger">{count}</span>}
      </>
    );
  };

  return (
    <div className="mx-auto box-border flex w-full max-w-[1280px] flex-col gap-4 px-4 pb-12 pt-6 text-ar-ink sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="m-0 text-2xl font-bold text-ar-ink">{t('title')}</h1>
          {switcher}
        </div>
        <div className="flex flex-wrap gap-2">
          {picker && (
            <BranchPicker
              options={options}
              selection={branchSelection}
              onChange={(ids) => update({ outlets: outletsParam(ids, options) })}
              t={td}
            />
          )}
          {seesBookings && (
            <Link href="/orders/online" className={outlineBtn} data-online-bookings>
              {t('online.button')}
              {pendingBookings > 0 && (
                <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-ar-danger px-1.5 text-xs font-bold text-white">{pendingBookings}</span>
              )}
            </Link>
          )}
          <Link href="/orders/create" className={primaryBtn}>
            <ShellIcon d={ICONS.plus} size={18} />
            {t('create')}
          </Link>
        </div>
      </div>

      <div role="tablist" aria-label={t('tabs.label')} className="flex gap-6 overflow-x-auto border-b border-ar-line">
        {ORDERS_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => update({ tab: key === 'all' ? null : key })}
            className={`-mb-px flex h-11 shrink-0 items-center gap-1.5 border-b-2 text-[15px] ${
              tab === key ? 'border-ar-primary font-bold text-ar-ink' : 'border-transparent font-medium text-ar-ink-2 hover:text-ar-ink'
            }`}
          >
            {tabLabel(key)}
          </button>
        ))}
      </div>

      {q && (
        <div className="flex">
          <span className="inline-flex items-center gap-1 rounded-full bg-ar-primary-soft py-1 pl-3 pr-1 text-sm font-semibold text-ar-primary-ink">
            {t('search.result', { q })}
            <button
              type="button"
              aria-label={t('search.clear')}
              onClick={() => update({ q: null })}
              className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-ar-surface"
            >
              <ShellIcon d={ICONS.close} size={14} />
            </button>
          </span>
        </div>
      )}

      {canExport && tab === 'all' && scope.kind !== 'none' && (
        <div
          data-orders-export-bar
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ar-primary bg-ar-primary-soft px-4 py-2.5"
        >
          <span className="flex flex-wrap items-center gap-x-2 text-sm text-ar-primary-ink">
            <b>{scope.kind === 'filtered' ? t('select.allChosen', { count: scope.count }) : t('select.count', { count: scope.count })}</b>
            {/* #1744 / #1751 the export has no Tình trạng filter, so a tag never offers the whole filter */}
            {offersSelectAllFiltered(selected.size, allFiltered, list.total, filterExportMatchesList({ rangeEnd: range?.endDate ?? null, todayKey, hasSearch: !!q || !!state, filteredTotal: list.total })) && (
              <button type="button" onClick={() => setAllFiltered(true)} className="font-semibold underline">
                {t('select.all', { count: list.total })}
              </button>
            )}
          </span>
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={clearSelection} className={outlineBtn}>
              {t('select.clear')}
            </button>
            <button type="button" onClick={exportExcel} disabled={exporting} className={primaryBtn}>
              <ShellIcon d={ICONS.download} size={18} />
              {exporting ? t('exporting') : t('select.export', { count: scope.count })}
            </button>
          </span>
        </div>
      )}

      <section className={`${cardClass} overflow-hidden`}>
        {tab === 'all' && (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-ar-subtle px-4 py-3.5">
              <div role="group" aria-label={t('status.label')} className="flex flex-wrap gap-2">
                {STATUS_CHIPS.map((s) => {
                  const active = status === s;
                  const count = counts[s];
                  return (
                    <button
                      key={s || 'all'}
                      type="button"
                      aria-pressed={active}
                      // the tag stays (also when it came from an older `?status=ITEMS_RECEIVED` link)
                      onClick={() => update({ status: s || null, state: state || null })}
                      className={`h-9 whitespace-nowrap rounded-full px-3 text-sm ${
                        active ? 'bg-ar-ink font-semibold text-ar-page' : 'border border-ar-line bg-ar-surface text-ar-ink hover:bg-ar-subtle'
                      }`}
                    >
                      {t(`status.${s || 'all'}`)}
                      {typeof count === 'number' && <span className={`ml-1 tabular-nums ${active ? 'opacity-80' : 'text-ar-muted'}`}>{count}</span>}
                    </button>
                  );
                })}
              </div>
              <span className="flex-1" />
              <div className="flex flex-wrap gap-2">
                <FilterMenu<OrderTypeFilter | 'all'>
                  label={t('type.label')}
                  value={type || 'all'}
                  options={(['all', 'RENT', 'SALE'] as const).map((v) => ({ value: v, label: t(`type.${v}`) }))}
                  onChange={(v) => update({ type: v === 'all' ? null : v })}
                />
                <FilterMenu<CreatedPreset>
                  label={t('created.label')}
                  value={dateKind === 'created' ? (preset as CreatedPreset) : 'any'}
                  options={CREATED_PRESETS.map((v) => ({
                    value: v,
                    label: v === 'custom' && dateKind === 'created' && preset === 'custom' && range ? rangeLabel(range) : t(`created.${v}`),
                  }))}
                  onChange={(v) => update(dateFilterPatch('created', v, draft))}
                />
                <FilterMenu<PickupPreset>
                  label={t('pickup.label')}
                  hint={t('pickup.hint')}
                  value={dateKind === 'pickup' ? (preset as PickupPreset) : 'any'}
                  options={PICKUP_PRESETS.map((v) => ({
                    value: v,
                    label: v === 'custom' && dateKind === 'pickup' && preset === 'custom' && range ? rangeLabel(range) : t(`pickup.${v}`),
                  }))}
                  onChange={(v) => update(dateFilterPatch('pickup', v, draft))}
                />
                <FilterMenu<SortKey>
                  label={t('sort.label')}
                  value={sort}
                  options={SORT_KEYS.map((v) => ({ value: v, label: t(`sort.${v}`) }))}
                  onChange={(v) => update({ sort: v === 'newest' ? null : v })}
                />
                {/* #1751 Tình trạng (option B): one tap filters, a tap on the dark tag clears it */}
                <div role="group" aria-label={t('state.label')} className="flex flex-wrap gap-2" data-state-tags>
                  {STATE_TAGS.map((tag) => {
                    const active = state === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={active}
                        data-state-tag={tag}
                        onClick={() =>
                          update({
                            state: active ? null : tag,
                            // drop an older `?status=ITEMS_RECEIVED` with the tag it stood for
                            ...(searchParams.get('status') === 'ITEMS_RECEIVED' ? { status: null } : {}),
                          })
                        }
                        className={`h-9 whitespace-nowrap rounded-full px-3 text-sm ${
                          active ? 'bg-ar-ink font-semibold text-ar-page' : 'border border-ar-line bg-ar-surface text-ar-ink hover:bg-ar-subtle'
                        }`}
                      >
                        {t(`state.${tag}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            {preset === 'custom' && (
              <div className="flex justify-end border-b border-ar-subtle px-4 py-3">
                <DateRangeField
                  from={draft.from}
                  to={draft.to}
                  todayKey={todayKey}
                  max={dateKind === 'created' ? todayKey : undefined}
                  align="end"
                  ariaLabel={t(dateKind === 'pickup' ? 'pickup.label' : 'created.label')}
                  className="h-9 text-sm sm:w-auto"
                  onChange={(f, tt) => update(dateFilterPatch(dateKind, 'custom', { from: f, to: tt }))}
                />
              </div>
            )}
          </>
        )}

        <OrdersTable
          rows={rows}
          loading={!branchesReady || (tab === 'all' ? list.loading : ops.loading)}
          failed={tab === 'all' ? list.failed : ops.failed}
          onRetry={tab === 'all' ? retry : ops.reload}
          emptyText={t(`empty.${tab}`)}
          weekdays={weekdays}
          t={t}
          money={money}
          skeletonRows={tab === 'all' ? Math.min(limit, 10) : 4}
          selection={canExport && tab === 'all' ? selection : undefined}
          branchOf={picker ? branchOf : undefined}
          paidPercent={paidPercent}
          action={tab === 'todo' ? todoAction : undefined}
        />

        {receivedRows.length > 0 && (
          <div data-items-received-group>
            <h2 className="m-0 border-t border-ar-subtle bg-ar-unprepared-bg/60 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.06em] text-ar-unprepared">
              {t('received.group', { count: receivedCount })}
            </h2>
            <OrdersTable
              rows={receivedRows}
              loading={false}
              failed={false}
              onRetry={ops.reload}
              emptyText=""
              weekdays={weekdays}
              t={t}
              money={money}
              branchOf={picker ? branchOf : undefined}
              action={settleAction}
            />
          </div>
        )}

        {tab === 'all' && list.total > 0 && (
          <TableFooter
            page={Math.min(page, list.totalPages)}
            limit={limit}
            total={list.total}
            totalPages={list.totalPages}
            onPage={(p) => update({ page: p > 1 ? p : null })}
            onLimit={(n) => update({ limit: n === 10 ? null : n })}
            t={t}
          />
        )}
      </section>
    </div>
  );
}

/** Bảng | Lịch: the same page, two views. The calendar is the "Lịch giao trả" view without its own page chrome. */
export default function OrdersPage() {
  const searchParams = useSearchParams();
  const t = useTranslations('orders.web');
  const view: OrdersView = parseOrdersView(searchParams.get('view'));
  const switcher = <ViewSwitch view={view} />;
  if (view === 'table') return <OrdersListView switcher={switcher} />;
  return (
    <div className="mx-auto box-border flex w-full max-w-[1280px] flex-col gap-4 px-4 pb-12 pt-6 text-ar-ink sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="m-0 text-2xl font-bold text-ar-ink">{t('title')}</h1>
        {switcher}
      </div>
      <React.Suspense fallback={null}>
        <CalendarContent embedded />
      </React.Suspense>
    </div>
  );
}
