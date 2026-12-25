'use client';

/**
 * Sản phẩm (#526). Reads GET /api/products (one page) and GET /api/categories (the "Danh mục" menu with counts, #1536).
 * Row mapping and selection live in ./list/list-model (unit-tested). Every filter is kept in the URL.
 * Add / edit / detail are their own pages (/products/add, /products/[id]/edit, /products/[id]).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ImageSearchDialog, useFormatCurrency, useToast } from '@rentalshop/ui';
import { useApiError, useAuth, useCanExportData, useOutletsData, usePermissions } from '@rentalshop/hooks';
import { categoriesApi, formatDateKeyInTimeZone, isWorkingRole, productsApi, SHOP_TIMEZONE } from '@rentalshop/utils';
import type { Product, ProductFilters } from '@rentalshop/types';
import { AiScanIcon, ICONS, ShellIcon } from '../components/shell/Icon';
import { useOutletChoice } from '../components/shell/use-outlet-choice';
import { FilterMenu, TableFooter, cardClass, outlineBtn, primaryBtn, type T } from '../orders/list/parts';
import { Modal } from '../orders/create/parts';
import { ProductsTable, SelectionBar } from './list/parts';
import { CategoryFilter } from './list/CategoryFilter';
import { ProductsTabs } from './list/ProductsTabs';
import { StockValueTiles } from './list/StockValueTiles';
import { stockValueOutletId, stockValueVisible } from './list/stock-value-model';
import { BARCODE_ICON } from './labels/LabelSheet';
import {
  EMPTY_SELECTION,
  SORT_KEYS,
  expandPickedIds,
  branchColumnsFor,
  buildRow,
  categoryParam,
  filterKey,
  listedFilterFor,
  pageCheckState,
  parseListQuery,
  heldElsewhereParams,
  scopedOutletFor,
  selectedCount,
  singleCategory,
  toApiFilters,
  toggleOne,
  togglePage,
  type ProductLike,
  type ProductRow,
  type Selection,
  type SortKey,
} from './list/list-model';
import { sharedFieldsLockedFor, roleMayCreateProducts } from './form/form-model';
import { useProductVariantsEnabled } from './variants/useProductVariantsEnabled';
import { rememberProductsListQuery } from './list/useProductsListHref';
import { TransferDialog } from './list/TransferDialog';
import { MAX_TRANSFER_PRODUCTS, canOpenTransfer, openBranches } from './list/transfer-model';

/** Board icon paths that the shell icon set does not have. */
const menuItemClass = 'flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-ar-ink hover:bg-ar-subtle';
const UPLOAD_ICON = 'M12 20V9M7 14l5-5 5 5M5 4h14';

/** Most ids the export / delete of "all matching" collects (API page cap). */
const MAX_COLLECT = 3000;

interface ListState {
  products: ProductLike[];
  total: number;
  totalPages: number;
  loading: boolean;
  failed: boolean;
}

type ProductsData = { products?: ProductLike[]; total?: number; totalPages?: number };

function useProductsPage(filters: ProductFilters, nonce: number, ready: boolean): ListState {
  const [state, setState] = useState<ListState>({ products: [], total: 0, totalPages: 1, loading: true, failed: false });
  const key = JSON.stringify(filters);
  useEffect(() => {
    // #1305 the list waits for the answer of the `productVariants` flag, so it is asked once (grouped or not)
    if (!ready) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, failed: false }));
    productsApi
      .searchProducts(JSON.parse(key) as ProductFilters)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          const data = res.data as unknown as ProductsData;
          setState({ products: data.products || [], total: data.total || 0, totalPages: Math.max(1, data.totalPages || 1), loading: false, failed: false });
        } else setState((s) => ({ ...s, loading: false, failed: true }));
      })
      .catch(() => {
        if (!cancelled) setState((s) => ({ ...s, loading: false, failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [key, nonce, ready]);
  return state;
}

/** Categories with their product counts (search mode of GET /api/categories returns `_count`). */
function useCategoryChips(nonce: number) {
  const [state, setState] = useState<{ list: Array<{ id: number; name: string; count: number | null }>; total: number | null }>({ list: [], total: null });
  useEffect(() => {
    let cancelled = false;
    categoriesApi
      .getCategoriesPaginated(1, 100)
      .then((res) => {
        if (cancelled || !res.success || !res.data) return;
        const data = res.data as unknown as { categories?: Array<{ id: number; name: string; _count?: { products?: number } }>; total?: number };
        const list = (data.categories || []).map((c) => ({ id: c.id, name: c.name, count: typeof c._count?.products === 'number' ? c._count.products : null }));
        setState({ list, total: typeof data.total === 'number' ? data.total : list.length });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [nonce]);
  return state;
}

/**
 * Products in the shop (no filters), for the "Tất cả sản phẩm · N" tab: the list total when the list is
 * unfiltered, else one `limit=1` request (refreshed after deletes).
 */
function useCatalogTotal(filtered: boolean, unfilteredTotal: number | null, nonce: number, grouped: boolean): number | null {
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    if (unfilteredTotal !== null) setTotal(unfilteredTotal);
  }, [unfilteredTotal]);
  useEffect(() => {
    if (!filtered) return;
    let cancelled = false;
    productsApi
      .searchProducts({ page: 1, limit: 1, ...(grouped ? { grouped: true } : {}) } as ProductFilters)
      .then((res) => {
        if (!cancelled && res.success && res.data) setTotal((res.data as unknown as ProductsData).total ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [filtered, nonce, grouped]);
  return total;
}

function saveBlob(blob: Blob, name: string) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export default function ProductsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations('products.web') as unknown as T;
  const money = useFormatCurrency();
  const { toastSuccess, toastError } = useToast();
  const { translateError } = useApiError();
  const { user } = useAuth();
  const canExport = useCanExportData();
  const { canManageProducts, canCreateProducts, canUpdateProducts } = usePermissions();
  // #825: OUTLET_STAFF does not delete products (a product is shared by every branch)
  const canDeleteProducts = canManageProducts && !sharedFieldsLockedFor((user as unknown as { role?: string } | null)?.role);
  const { outlets } = useOutletsData();
  // #1831 a branch admin / staff / kho with two or more outlets picks the outlet they work in, here too (same switch as the top bar)
  const outletChoice = useOutletChoice();

  const query = useMemo(() => parseListQuery((k) => searchParams.get(k)), [searchParams]);
  const fkey = filterKey(query);
  // #1627 the product pages come back to these filters and this page
  useEffect(() => rememberProductsListQuery(searchParams.toString()), [searchParams]);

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

  // Data
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  // #1341 "Hiện ở chi nhánh": a branch (a branch role's own, or the one the owner picked) lists only what it sells
  const listUser = useMemo(() => {
    const u = user as unknown as { role?: string; outletId?: number; outlet?: { id?: number } } | null;
    return u ? { role: u.role, outletId: u.outletId ?? u.outlet?.id } : null;
  }, [user]);
  const listed = listedFilterFor(query, listUser);
  // #1305 flag on: one row per main product (its loại expand under it); flag off: the list is exactly as before
  const variantsOn = useProductVariantsEnabled();
  const grouped = variantsOn === true;
  const apiFilters = useMemo(() => toApiFilters(query, { listed, grouped }) as unknown as ProductFilters, [query, listed, grouped]);
  const list = useProductsPage(apiFilters, nonce, variantsOn !== null);
  const categories = useCategoryChips(nonce);
  const unfiltered = !query.q && query.categoryIds.length === 0;
  const catalogTotal = useCatalogTotal(!unfiltered, unfiltered && !list.loading && !list.failed ? list.total : null, nonce, grouped);

  // Photo search results replace the list until cleared
  const [imageOpen, setImageOpen] = useState(false);
  const [imageResults, setImageResults] = useState<ProductLike[] | null>(null);

  const typedUser = user as unknown as { role?: string; outletId?: number; outlet?: { id?: number } } | null;
  // the stock shown is that of the outlet the request runs in: the picked one (#1831), else the home outlet
  const pickedOutlet = isWorkingRole(typedUser?.role) && outletChoice.options.length > 1 ? outletChoice.selected : null;
  const scopedOutlet = scopedOutletFor(query.outletId, typedUser ? { role: typedUser.role, outletId: pickedOutlet ?? typedUser.outletId ?? typedUser.outlet?.id } : null);
  const source = imageResults ?? list.products;
  // #1341 "Tất cả chi nhánh" (owner): one column per open branch, each "Hiện · N" / "Chưa hiện"
  const branchColumns = useMemo(() => branchColumnsFor(query, listUser, outlets as Array<{ id: number; name: string; isActive?: boolean | null }>), [query, listUser, outlets]);
  // #1823 the products Chuyển kho already knows: the rows on the page and the loại inside the main products
  const transferKnown = useMemo(
    () => source.flatMap((p) => [p, ...(((p as unknown as { group?: { variants?: typeof source } | null }).group?.variants) ?? [])]),
    [source],
  );
  const rows: ProductRow[] = useMemo(() => source.map((p) => buildRow(p, scopedOutlet, branchColumns)), [source, scopedOutlet, branchColumns]);
  const total = imageResults ? imageResults.length : list.total;

  // #1305 main products open / closed; the loại ids of every main row seen so far (a pick on page 1 still expands on page 3)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const toggleExpand = useCallback(
    (id: number) =>
      setExpanded((cur) => {
        const next = new Set(cur);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const knownIds = useRef(new Map<number, number[]>());
  useEffect(() => {
    for (const r of rows) if (r.group) knownIds.current.set(r.id, r.group.variants.map((v) => v.id));
  }, [rows]);

  // A page past the end goes back to the last one
  useEffect(() => {
    if (!imageResults && !list.loading && !list.failed && query.page > list.totalPages) update({ page: list.totalPages > 1 ? list.totalPages : null });
  }, [imageResults, list.loading, list.failed, list.totalPages, query.page, update]);

  // Search box: typed text goes to the URL after a short pause
  // (the box follows the URL only when the URL changed from elsewhere, so typing is never overwritten)
  const [draft, setDraft] = useState(query.q);
  const pushedQ = useRef(query.q);
  useEffect(() => {
    if (query.q !== pushedQ.current) {
      pushedQ.current = query.q;
      setDraft(query.q);
    }
  }, [query.q]);
  const pushQ = useCallback(
    (value: string) => {
      pushedQ.current = value;
      update({ q: value || null });
    },
    [update],
  );
  useEffect(() => {
    if (draft.trim() === pushedQ.current) return;
    const id = window.setTimeout(() => pushQ(draft.trim()), 350);
    return () => window.clearTimeout(id);
  }, [draft, pushQ]);

  // Selection (cleared when the filters change)
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  useEffect(() => setSelection(EMPTY_SELECTION), [fkey, imageResults]);
  const pageIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const selCount = selectedCount(selection, total);
  const selectable = canExport || canManageProducts;

  /** Ids for "all matching" (export / delete without picking rows). */
  const collectIds = useCallback(async (): Promise<number[]> => {
    if (imageResults) return imageResults.map((p) => p.id);
    const res = await productsApi.searchProducts({ ...apiFilters, page: 1, limit: MAX_COLLECT } as ProductFilters);
    if (!res.success || !res.data) throw new Error('collect');
    const found = (res.data as unknown as ProductsData).products || [];
    // #1823 "all matching" with the flag on: remember the loại of every main product, so Chuyển kho can expand them
    for (const p of found) {
      const g = (p as unknown as { group?: { variants?: Array<{ id: number }> } | null }).group;
      if (g?.variants?.length) knownIds.current.set(p.id, g.variants.map((v) => v.id));
    }
    return found.map((p) => p.id);
  }, [apiFilters, imageResults]);

  const [exporting, setExporting] = useState(false);
  const exportExcel = async (useSelection: boolean) => {
    setExporting(true);
    try {
      const productIds = useSelection && !selection.all ? expandPickedIds(selection.ids, knownIds.current) : await collectIds();
      if (productIds.length === 0) return;
      // Ids travel in the query string: one file per 600 so the URL stays well under server header limits
      const day = formatDateKeyInTimeZone(new Date(), SHOP_TIMEZONE);
      const parts: number[][] = [];
      for (let i = 0; i < productIds.length; i += 600) parts.push(productIds.slice(i, i + 600));
      for (let i = 0; i < parts.length; i++) {
        const blob = await productsApi.exportProducts({ format: 'excel', productIds: parts[i] });
        saveBlob(blob, parts.length > 1 ? `san-pham-${day}-${i + 1}.xlsx` : `san-pham-${day}.xlsx`);
      }
      toastSuccess(t('exportDone'));
    } catch {
      toastError(t('exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  // Delete: one row from its menu, or the selection
  const [confirm, setConfirm] = useState<{ kind: 'one'; row: ProductRow } | { kind: 'many' } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const runDelete = async () => {
    if (!confirm) return;
    setDeleting(true);
    try {
      if (confirm.kind === 'one') {
        // #1305 a main product goes with all its loại (refused while one is on an open order); a loại alone as any product
        const res = confirm.row.group ? await productsApi.deleteProductGroup(confirm.row.group.id) : await productsApi.deleteProduct(confirm.row.id);
        if (!res.success) throw new Error('delete');
        toastSuccess(t('delete.done', { count: 1 }));
      } else {
        const ids = selection.all ? await collectIds() : expandPickedIds(selection.ids, knownIds.current);
        const res = await productsApi.batchDeleteProducts(ids);
        if (!res.success || !res.data) throw new Error('delete');
        const { deleted, failed } = res.data;
        if (deleted === 0) throw new Error('delete');
        if (failed > 0) toastError(t('delete.partial', { deleted, failed }));
        // #825: say which branches still hold the products that were not deleted
        const held = heldElsewhereParams((res.data as { errors?: Parameters<typeof heldElsewhereParams>[0] }).errors);
        if (held) toastError(translateError({ code: 'PRODUCT_HELD_BY_OTHER_OUTLETS', data: { messageParams: held } }));
        else toastSuccess(t('delete.done', { count: deleted }));
        setSelection(EMPTY_SELECTION);
      }
      setConfirm(null);
      if (imageResults) setImageResults(null);
      reload();
    } catch {
      toastError(t('delete.failed'));
    } finally {
      setDeleting(false);
    }
  };

  // #1823 Sửa on the selection bar = Chuyển kho (owner / ADMIN with two branches)
  const [transferIds, setTransferIds] = useState<number[] | null>(null);
  const openTransfer = async () => {
    if (selCount > MAX_TRANSFER_PRODUCTS) return toastError(t('selection.editMax', { max: MAX_TRANSFER_PRODUCTS }));
    try {
      // #1305 a main product row stands for all its loại: each loại is a product of its own to transfer
      const ids = expandPickedIds(selection.all ? await collectIds() : selection.ids, knownIds.current);
      if (ids.length > MAX_TRANSFER_PRODUCTS) return toastError(t('selection.editMax', { max: MAX_TRANSFER_PRODUCTS }));
      setTransferIds(ids);
    } catch {
      toastError(t('transfer.loadFailed'));
    }
  };

  // Image search index sync (was the "Sync image search" menu item)
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [moreOpen]);
  const [syncing, setSyncing] = useState(false);
  const syncImages = async () => {
    setMoreOpen(false);
    setSyncing(true);
    try {
      const res = await productsApi.syncEmbeddings();
      if (!res.success || !res.data) throw new Error('sync');
      const queued = res.data.queued;
      toastSuccess(queued === 0 ? t('sync.indexed') : t('sync.queued', { count: queued }));
    } catch {
      toastError(t('sync.failed'));
    } finally {
      setSyncing(false);
    }
  };

  // In tem: the picked rows come along (not "all matching", which can be thousands)
  const labelsHref = !selection.all && selection.ids.length > 0 ? `/products/labels?ids=${expandPickedIds(selection.ids, knownIds.current).slice(0, 100).join(',')}` : '/products/labels';

  const role = typedUser?.role;
  const showOutletFilter = (role === 'MERCHANT' || role === 'ADMIN') && outlets.length > 1;
  const showBranchPicker = isWorkingRole(role) && outletChoice.options.length > 1 && outletChoice.selected != null;

  return (
    <div className="mx-auto box-border flex w-full max-w-[1280px] flex-col gap-4 px-4 pb-12 pt-6 text-ar-ink sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-bold text-ar-ink">{t('title')}</h1>
        <div className="flex flex-wrap gap-2">
          {canCreateProducts && roleMayCreateProducts((user as unknown as { role?: string } | null)?.role) && (
            <Link href={query.outletId ? `/products/add?outlet=${query.outletId}` : '/products/add'} className={primaryBtn}>
              <ShellIcon d={ICONS.plus} size={18} />
              {t('add')}
            </Link>
          )}
          {/* #1827 In tem, Nhập từ Excel and the image-search sync live in ⋯; Xuất Excel only shows on the selection bar */}
          <div ref={moreRef} className="relative">
            <button
              type="button"
              aria-label={t('more.label')}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((o) => !o)}
              className={`${outlineBtn} w-10 px-0`}
            >
              <ShellIcon d={ICONS.more} size={18} />
            </button>
            {moreOpen && (
              <div role="menu" className="absolute right-0 z-30 mt-1 min-w-[220px] rounded-xl border border-ar-line-soft bg-ar-surface p-1 shadow-ar">
                <Link href={labelsHref} role="menuitem" onClick={() => setMoreOpen(false)} className={menuItemClass}>
                  <ShellIcon d={BARCODE_ICON} size={16} />
                  {t('labels.open')}
                </Link>
                {canManageProducts && (
                  <Link href="/products/import" role="menuitem" onClick={() => setMoreOpen(false)} className={menuItemClass}>
                    <ShellIcon d={UPLOAD_ICON} size={16} />
                    {t('importExcel')}
                  </Link>
                )}
                {canManageProducts && (
                  <button type="button" role="menuitem" disabled={syncing} onClick={syncImages} className={`${menuItemClass} w-full text-left disabled:opacity-50`}>
                    {syncing ? t('more.syncing') : t('more.syncImages')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ProductsTabs allCount={catalogTotal} categoryCount={categories.total} t={t} />

      {/* #1756 stock value (was the Vốn hàng tab): owner and branch manager, the branch of the list */}
      {stockValueVisible(role) && <StockValueTiles outletId={stockValueOutletId(role, query.outletId)} t={t} money={money} />}

      <section className={`${cardClass} overflow-hidden`}>
        {selectable && selCount > 0 && (
          <SelectionBar
            count={selCount}
            total={total}
            all={selection.all}
            onSelectAll={() => setSelection({ ids: pageIds, all: true })}
            onClear={() => setSelection(EMPTY_SELECTION)}
            canExport={canExport}
            exporting={exporting}
            onExport={() => exportExcel(true)}
            canDelete={canDeleteProducts}
            onDelete={() => setConfirm({ kind: 'many' })}
            onEdit={canOpenTransfer((user as unknown as { role?: string } | null)?.role, outlets as Array<{ isActive?: boolean | null }>) ? openTransfer : undefined}
            t={t}
          />
        )}

        <div className="flex flex-wrap items-center gap-2 border-b border-ar-subtle px-4 py-3.5">
          <label className="flex h-9 min-w-0 flex-[1_1_220px] items-center gap-2 rounded-[10px] border border-ar-line px-2.5 text-ar-muted sm:max-w-[300px]">
            <ShellIcon d={ICONS.search} size={16} />
            <input
              type="search"
              aria-label={t('search.label')}
              placeholder={t('search.placeholder')}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') pushQ(draft.trim());
              }}
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-ar-ink outline-none placeholder:text-ar-faint"
            />
          </label>
          <button type="button" onClick={() => setImageOpen(true)} className="flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-ar-ai-scan px-3 text-sm font-semibold text-ar-on-primary hover:opacity-95">
            <AiScanIcon size={16} />
            {t('imageSearch.open')}
          </button>
          {/* #1536 one "Danh mục" menu, several categories can be ticked (was a row of chips) */}
          <div className="flex flex-wrap gap-2">
            <CategoryFilter value={query.categoryIds} options={categories.list} onChange={(ids) => update({ category: categoryParam(ids) })} t={t} />
            {showOutletFilter && (
              <FilterMenu<string>
                label={t('outlet.label')}
                value={query.outletId ? String(query.outletId) : 'all'}
                options={[{ value: 'all', label: t('outlet.all') }, ...(outlets as Array<{ id: number; name: string }>).map((o) => ({ value: String(o.id), label: o.name }))]}
                onChange={(v) => update({ outlet: v === 'all' ? null : v })}
              />
            )}
            {showBranchPicker && (
              <FilterMenu<string>
                label={t('outlet.label')}
                value={String(outletChoice.selected)}
                options={outletChoice.options.map((o) => ({ value: String(o.id), label: o.name }))}
                onChange={(v) => outletChoice.change(Number(v))}
              />
            )}
            <FilterMenu<SortKey>
              label={t('sort.label')}
              value={query.sort}
              options={SORT_KEYS.map((v) => ({ value: v, label: t(`sort.${v}`) }))}
              onChange={(v) => update({ sort: v === 'name' ? null : v })}
            />
          </div>
        </div>

        {imageResults && (
          <div className="flex border-b border-ar-subtle px-4 py-2.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-ar-primary-soft py-1 pl-3 pr-1 text-sm font-semibold text-ar-primary-ink">
              {t('imageSearch.result', { count: imageResults.length })}
              <button
                type="button"
                aria-label={t('imageSearch.clear')}
                onClick={() => setImageResults(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-ar-surface"
              >
                <ShellIcon d={ICONS.close} size={14} />
              </button>
            </span>
          </div>
        )}

        <ProductsTable
          rows={rows}
          loading={!imageResults && list.loading}
          failed={!imageResults && list.failed}
          onRetry={reload}
          emptyText={unfiltered && !imageResults ? t('empty') : t('emptyFiltered')}
          selectable={selectable}
          selection={selection}
          pageState={pageCheckState(selection, pageIds)}
          onToggleRow={(id) => setSelection((s) => toggleOne(s, id, pageIds))}
          onTogglePage={() => setSelection((s) => togglePage(s, pageIds))}
          canEdit={canUpdateProducts}
          canDelete={canDeleteProducts}
          onDelete={(row) => setConfirm({ kind: 'one', row })}
          branchColumns={branchColumns}
          expanded={expanded}
          onToggleExpand={toggleExpand}
          t={t}
          money={money}
          skeletonRows={Math.min(query.limit, 10)}
        />

        {!imageResults && list.total > 0 && (
          <TableFooter
            page={Math.min(query.page, list.totalPages)}
            limit={query.limit}
            total={list.total}
            totalPages={list.totalPages}
            onPage={(p) => update({ page: p > 1 ? p : null })}
            onLimit={(n) => update({ limit: n === 10 ? null : n })}
            t={t}
          />
        )}
      </section>

      <Modal
        open={!!confirm}
        title={t('delete.title')}
        onClose={() => !deleting && setConfirm(null)}
        closeLabel={t('close')}
        footer={
          <>
            <button type="button" onClick={() => setConfirm(null)} disabled={deleting} className={outlineBtn}>
              {t('delete.cancel')}
            </button>
            <button
              type="button"
              onClick={runDelete}
              disabled={deleting}
              className="inline-flex h-10 items-center rounded-[10px] bg-ar-danger px-4 text-[15px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {deleting ? t('delete.deleting') : t('delete.confirm')}
            </button>
          </>
        }
      >
        <p className="m-0 text-[15px] text-ar-ink">
          {confirm?.kind === 'one' ? t('delete.one', { name: confirm.row.name }) : t('delete.many', { count: selCount })}
        </p>
      </Modal>

      {transferIds && (
        <TransferDialog
          ids={transferIds}
          known={transferKnown}
          branches={openBranches(outlets as Array<{ id: number; name?: string | null; isActive?: boolean | null }>)}
          listOutletId={query.outletId}
          onClose={() => setTransferIds(null)}
          onDone={(n) => {
            setTransferIds(null);
            setSelection(EMPTY_SELECTION);
            toastSuccess(t('transfer.done', { count: n }));
            reload();
          }}
          t={t}
        />
      )}

      {imageOpen && (
        <ImageSearchDialog
          open={imageOpen}
          onOpenChange={setImageOpen}
          categoryId={singleCategory(query.categoryIds)}
          onSearchResult={(products: Product[]) => setImageResults(products as unknown as ProductLike[])}
          onViewProduct={(p: Product) => router.push(`/products/${p.id}`)}
          onEditProduct={canUpdateProducts ? (p: Product) => router.push(`/products/${p.id}/edit`) : undefined}
        />
      )}
    </div>
  );
}
