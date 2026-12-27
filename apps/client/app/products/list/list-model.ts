/**
 * #526 shop web Sản phẩm: pure mapping from GET /api/products rows and the URL to what the list shows.
 * No app imports, so it runs in Jest under any TZ.
 */

type Num = number | null | undefined;

// ----------------------------------------------------------------------------
// URL state
// ----------------------------------------------------------------------------

// #1362: rows per page is any whole number 1..3000 (shared with every list)
import { parsePageSize } from '../../orders/page-size';
export { DEFAULT_PAGE_SIZE, PAGE_SIZE_PRESETS, PAGE_SIZE_PRESETS as PAGE_SIZES, parsePageSize } from '../../orders/page-size';

export function parsePage(raw: string | null | undefined): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** A positive integer id from the URL, else undefined. */
export function parseId(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * #1536 `category=3,7` → [3, 7] (the old `category=3` → [3]): positive whole numbers, first occurrence kept, junk dropped.
 */
export function parseCategoryIds(raw: string | null | undefined): number[] {
  if (!raw) return [];
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const t = part.trim();
    if (!/^\d+$/.test(t)) continue;
    const n = Number(t);
    if (Number.isSafeInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** URL value for the picked categories; null removes `category`. */
export function categoryParam(ids: number[]): string | null {
  return ids.length > 0 ? ids.join(',') : null;
}

export function toggleCategory(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** The one category for photo search ("Tìm bằng ảnh" takes a single category), else undefined. */
export function singleCategory(ids: number[]): number | undefined {
  return ids.length === 1 ? ids[0] : undefined;
}

export interface CategoryOption {
  id: number;
  name: string;
  count: number | null;
}

/** What the "Danh mục" button says: Tất cả, the name of the one picked, or "N danh mục". */
export function categoryButtonLabel(ids: number[], list: CategoryOption[]): { kind: 'all' } | { kind: 'one'; name: string } | { kind: 'many'; count: number } {
  if (ids.length === 0) return { kind: 'all' };
  const one = ids.length === 1 ? list.find((c) => c.id === ids[0]) : undefined;
  return one ? { kind: 'one', name: one.name } : { kind: 'many', count: ids.length };
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();

/** Categories whose name contains the typed text, ignoring accents and case. */
export function matchCategories<C extends { name: string }>(list: C[], term: string): C[] {
  const t = fold(term);
  return t ? list.filter((c) => fold(c.name).includes(t)) : list;
}

export const SORTS = {
  name: { sortBy: 'name', sortOrder: 'asc' },
  newest: { sortBy: 'createdAt', sortOrder: 'desc' },
  priceAsc: { sortBy: 'rentPrice', sortOrder: 'asc' },
  priceDesc: { sortBy: 'rentPrice', sortOrder: 'desc' },
} as const;
export type SortKey = keyof typeof SORTS;
export const SORT_KEYS = Object.keys(SORTS) as SortKey[];

export function parseSort(raw: string | null | undefined): SortKey {
  return raw && raw in SORTS ? (raw as SortKey) : 'name';
}

export interface ListQuery {
  q: string;
  /** #1536 picked categories, in the order they were picked; [] = all */
  categoryIds: number[];
  outletId?: number;
  sort: SortKey;
  page: number;
  limit: number;
}

export function parseListQuery(get: (key: string) => string | null): ListQuery {
  return {
    q: (get('q') || '').trim(),
    categoryIds: parseCategoryIds(get('category')),
    outletId: parseId(get('outlet')),
    sort: parseSort(get('sort')),
    page: parsePage(get('page')),
    limit: parsePageSize(get('limit')),
  };
}

/** #1627 the URL keys of the list (search, categories, branch, sort, page, rows per page) */
const LIST_KEYS = ['q', 'category', 'outlet', 'sort', 'page', 'limit'] as const;

/** #1627 where the list saves its query for this tab (`sessionStorage`) */
export const LIST_RETURN_KEY = 'anyrent.products.listQuery';

/**
 * #1627 the way back to the list from a product page: `/products` with the filters and page this tab last showed
 * (`saved` = the list's query string). Only the list keys are kept.
 */
export function productsListHref(saved: string | null | undefined): string {
  const from = new URLSearchParams(saved || '');
  const kept = new URLSearchParams();
  for (const [key, value] of from) if ((LIST_KEYS as readonly string[]).includes(key) && value) kept.append(key, value);
  const qs = kept.toString();
  return qs ? `/products?${qs}` : '/products';
}

/**
 * Filters for `productsApi.searchProducts` (the client sends `search` as `q`).
 * #1341 `listed: true` keeps only the products listed at the branch ("Hiện ở chi nhánh"); without it the call is as before.
 */
export function toApiFilters(query: ListQuery, opts?: { listed?: boolean; grouped?: boolean }) {
  return {
    search: query.q || undefined,
    // #1536 one category stays `categoryId` (an older API understands it); several go as `categoryIds`
    categoryId: query.categoryIds.length === 1 ? query.categoryIds[0] : undefined,
    ...(query.categoryIds.length > 1 ? { categoryIds: query.categoryIds } : {}),
    outletId: query.outletId,
    page: query.page,
    limit: query.limit,
    ...SORTS[query.sort],
    ...(opts?.listed ? { listed: true } : {}),
    // #1305 flag on: one row per main product, its loại in `group.variants`; flag off: the call is as before
    ...(opts?.grouped ? { grouped: true } : {}),
  };
}

const OUTLET_ROLES = ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY'];

/**
 * #1341: the list shows one branch (only what that branch lists) for a branch role, and for the owner who picked a branch in
 * the filter. The owner without a branch sees every product ("Tất cả chi nhánh"). The API ignores `listed` for a
 * shop with one active branch, so the web does not have to count them.
 */
export function listedFilterFor(query: ListQuery, user: { role?: string | null; outletId?: number | null } | null | undefined): boolean {
  if (!user) return false;
  if (OUTLET_ROLES.includes(user.role || '')) return true;
  return (user.role === 'MERCHANT' || user.role === 'ADMIN') && query.outletId != null;
}

export interface BranchColumn {
  id: number;
  name: string;
}

/**
 * #1341 "Tất cả chi nhánh" (owner, web): one column per open branch, each cell "Hiện · 8" / "Chưa hiện". Null for a
 * branch role, with a branch chosen in the filter, or when the shop has fewer than two open branches.
 */
export function branchColumnsFor(
  query: ListQuery,
  user: { role?: string | null; outletId?: number | null } | null | undefined,
  outlets: Array<{ id: number; name: string; isActive?: boolean | null }>
): BranchColumn[] | null {
  if (!user || (user.role !== 'MERCHANT' && user.role !== 'ADMIN') || query.outletId != null) return null;
  const open = (outlets || []).filter((o) => o && o.isActive !== false).map((o) => ({ id: o.id, name: o.name }));
  return open.length >= 2 ? open : null;
}

/** Same filters without paging, used to count or collect every matching product. */
export function filterKey(query: ListQuery): string {
  return JSON.stringify([query.q, query.categoryIds, query.outletId ?? null]);
}

// ----------------------------------------------------------------------------
// Rows
// ----------------------------------------------------------------------------

export interface PricingOptionLike {
  type?: string | null;
  price?: Num;
  unit?: string | null;
  isActive?: boolean | null;
}

export interface OutletStockLike {
  stock?: Num;
  renting?: Num;
  available?: Num;
  /** #1341 "Hiện ở chi nhánh"; an API from before the column sends none (read as listed) */
  isListed?: boolean | null;
  outlet?: { id?: number | null; name?: string | null } | null;
}

/** #830: another active outlet of the shop, sent to OUTLET_ADMIN / OUTLET_INVENTORY only (read only). */
export interface OtherOutletLike {
  outletId: number;
  outletName?: string | null;
  stock?: Num;
  available?: Num;
  renting?: Num;
}

export interface ProductLike {
  id: number;
  name?: string | null;
  barcode?: string | null;
  images?: unknown;
  rentPrice?: Num;
  salePrice?: Num;
  pricingType?: string | null;
  pricingOptions?: PricingOptionLike[] | null;
  category?: { id?: number | null; name?: string | null } | null;
  totalStock?: Num;
  stock?: Num;
  renting?: Num;
  available?: Num;
  outletStock?: OutletStockLike[] | null;
  otherOutlets?: OtherOutletLike[] | null;
  isActive?: boolean | null;
  /** #1305 loại: a row of the ungrouped list carries these (null for a plain product) */
  groupId?: number | null;
  variantName?: string | null;
  ownPrice?: boolean | null;
  /** #1305 `grouped=1`: on the first loại of a main product, the main product and every loại as a list row */
  group?: { id: number; name?: string | null; variants?: ProductLike[] | null } | null;
}

export interface ProductPrices {
  /** "Thuê theo lần" (FIXED). */
  once: number | null;
  /** "Thuê theo ngày" (DAILY per day). */
  day: number | null;
  /** Older hourly products; shown in the "lần" column with "/giờ". */
  hour: number | null;
  /** #1189 "Giá theo khối ngày": the price of day 1 (the table is on the detail page); null without a BLOCK option. */
  block: number | null;
  sale: number | null;
}

const pos = (n: Num): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);
const toNum = (n: unknown): number => {
  const v = typeof n === 'string' ? Number(n) : (n as number);
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};

/** Rent prices by kind: pricing options when the product has them, else rentPrice by pricingType. */
export function productPrices(p: ProductLike): ProductPrices {
  const out: ProductPrices = { once: null, day: null, hour: null, block: null, sale: pos(toNum(p.salePrice)) };
  const options = (p.pricingOptions || []).filter((o) => o && o.isActive !== false);
  if (options.length > 0) {
    for (const o of options) {
      // #951: an option priced 0 is a 0đ price (shown "0 ₫"); a missing or negative price is skipped
      const price = o.price == null || (o.price as unknown) === '' || toNum(o.price) < 0 ? null : toNum(o.price);
      if (price == null) continue;
      const type = String(o.type || '').toUpperCase();
      const unit = String(o.unit || '').toUpperCase();
      if (type === 'BLOCK') out.block ??= price;
      else if (type === 'FIXED') out.once ??= price;
      else if (type === 'HOURLY' || (type === 'DAILY' && unit === 'HOUR')) out.hour ??= price;
      else if (type === 'DAILY') out.day ??= price;
    }
    return out;
  }
  const rent = pos(toNum(p.rentPrice));
  const type = String(p.pricingType || 'FIXED').toUpperCase();
  if (type === 'DAILY') out.day = rent;
  else if (type === 'HOURLY') out.hour = rent;
  else out.once = rent;
  return out;
}

export interface StockView {
  total: number;
  available: number;
  renting: number;
  /** "Hết": nothing free today. */
  out: boolean;
}

/**
 * Today's stock for the list. With an outlet in scope (URL filter, or the outlet of an outlet user) use
 * that outlet's row; otherwise the product rollup the API sends (same rule as the old list).
 */
export function stockView(p: ProductLike, scopedOutletId?: number): StockView {
  const rows = p.outletStock || [];
  const scoped = scopedOutletId != null ? rows.find((r) => r?.outlet?.id === scopedOutletId) : undefined;
  const total = Math.max(0, toNum(scoped ? scoped.stock : p.totalStock ?? p.stock));
  const renting = Math.max(0, toNum(scoped ? scoped.renting : p.renting));
  const available = Math.max(0, toNum(scoped ? scoped.available : p.available));
  return { total, available, renting, out: available <= 0 };
}

/** Outlet users see their outlet's stock; a merchant picks one with the outlet filter. */
export function scopedOutletFor(filterOutletId: number | undefined, user: { role?: string | null; outletId?: number | null } | null | undefined): number | undefined {
  if (filterOutletId != null) return filterOutletId;
  if ((user?.role === 'OUTLET_ADMIN' || user?.role === 'OUTLET_STAFF' || user?.role === 'OUTLET_INVENTORY') && typeof user.outletId === 'number') return user.outletId;
  return undefined;
}

/** First image URL, if any (`images` is an array of URLs, or a comma string on older rows). */
export function firstImage(images: unknown): string | null {
  const list = Array.isArray(images) ? images : typeof images === 'string' ? images.split(',') : [];
  const url = list.map((x) => (typeof x === 'string' ? x.trim() : '')).find((x) => /^https?:\/\//.test(x) || x.startsWith('/'));
  return url || null;
}

export interface ProductRow {
  id: number;
  name: string;
  code: string;
  category: string;
  image: string | null;
  prices: ProductPrices;
  stock: StockView;
  /** #830: units free at the other outlets of the shop; null when the API sends none (staff, merchant). */
  otherAvailable: number | null;
  /** #1341: one cell per branch column of "Tất cả chi nhánh" (owner); null in a one-branch view */
  branches: BranchCell[] | null;
  /**
   * #1305 a main product (flag on, `grouped=1`): `id` is its first loại, `name` the main name, `prices` the lowest price
   * of each kind, `stock` the sum of its loại. Its loại are rows of their own. Absent for a plain product.
   */
  group?: MainGroup | null;
  /** #1305 main product: which prices differ between its loại, shown "từ …" */
  priceFrom?: { once: boolean; day: boolean; sale: boolean; block: boolean };
  /** #1305 a loại shown under its main product: the part after "main · " */
  variantName?: string | null;
}

export interface MainGroup {
  id: number;
  /** number of loại */
  count: number;
  variants: ProductRow[];
}

/** Sum of `available` over `otherOutlets`, or null when the field is missing or empty. */
export function otherOutletsAvailable(p: ProductLike): number | null {
  const rows = Array.isArray(p.otherOutlets) ? p.otherOutlets.filter(Boolean) : [];
  if (rows.length === 0) return null;
  return rows.reduce((sum, r) => sum + Math.max(0, toNum(r.available)), 0);
}

const BRANCH_ROLES = ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY'];

/**
 * Rows of the detail page's stock table: a branch user sees only its own outlet (other outlets come from
 * `otherOutlets`, for OUTLET_ADMIN / kho only); a merchant sees every outlet.
 */
export function ownStockRows<R extends OutletStockLike>(
  rows: Array<R | null | undefined> | null | undefined,
  user: { role?: string | null; outletId?: number | null } | null | undefined
): R[] {
  const list = (rows || []).filter((r): r is R => Boolean(r));
  if (!user || !BRANCH_ROLES.includes(user.role || '') || typeof user.outletId !== 'number') return list;
  return list.filter((r) => r.outlet?.id === user.outletId);
}

export interface BranchCell {
  outletId: number;
  /** "Hiện" (true) or "Chưa hiện" (false, also a branch without a row) */
  listed: boolean;
  total: number;
  available: number;
  /** nothing free today at this branch */
  out: boolean;
}

/** #1341: the cells of the "Tất cả chi nhánh" columns for one product. */
export function branchCells(p: ProductLike, columns: BranchColumn[]): BranchCell[] {
  const rows = p.outletStock || [];
  return columns.map((c) => {
    const row = rows.find((r) => r?.outlet?.id === c.id);
    if (!row) return { outletId: c.id, listed: false, total: 0, available: 0, out: true };
    const total = Math.max(0, toNum(row.stock));
    const renting = Math.max(0, toNum(row.renting));
    const available = row.available != null ? Math.max(0, toNum(row.available)) : Math.max(0, total - renting);
    return { outletId: c.id, listed: row.isListed !== false, total, available, out: available <= 0 };
  });
}

function buildPlainRow(p: ProductLike, scopedOutletId?: number, columns?: BranchColumn[] | null): ProductRow {
  return {
    id: p.id,
    name: (p.name || '').trim(),
    code: (p.barcode || '').trim(),
    category: (p.category?.name || '').trim(),
    image: firstImage(p.images),
    prices: productPrices(p),
    stock: stockView(p, scopedOutletId),
    otherAvailable: otherOutletsAvailable(p),
    branches: columns ? branchCells(p, columns) : null,
    ...(p.variantName ? { variantName: p.variantName } : {}),
  };
}

const PRICE_KINDS = ['once', 'day', 'hour', 'block', 'sale'] as const;

/** #1305 the lowest price of each kind over the loại; `from` marks the kinds whose prices differ ("từ …"). */
export function lowestPrices(list: ProductPrices[]): { prices: ProductPrices; from: { once: boolean; day: boolean; sale: boolean; block: boolean } } {
  const prices: ProductPrices = { once: null, day: null, hour: null, block: null, sale: null };
  const from = { once: false, day: false, sale: false, block: false };
  for (const kind of PRICE_KINDS) {
    const values = list.map((x) => x[kind]).filter((v): v is number => v != null);
    if (values.length === 0) continue;
    prices[kind] = Math.min(...values);
    if (kind !== 'hour' && (values.length !== list.length || values.some((v) => v !== values[0]))) from[kind] = true;
  }
  return { prices, from };
}

/** #1305 today's stock of a main product: the loại added up ("Còn x/y hôm nay"). */
export function sumStock(list: StockView[]): StockView {
  const total = list.reduce((n, s) => n + s.total, 0);
  const available = list.reduce((n, s) => n + s.available, 0);
  const renting = list.reduce((n, s) => n + s.renting, 0);
  return { total, available, renting, out: available <= 0 };
}

function sumBranches(list: Array<BranchCell[] | null>): BranchCell[] | null {
  const cols = list.filter((c): c is BranchCell[] => c != null);
  if (cols.length === 0) return null;
  return cols[0].map((cell, i) => {
    const cells = cols.map((c) => c[i]);
    const total = cells.reduce((n, c) => n + c.total, 0);
    const available = cells.reduce((n, c) => n + c.available, 0);
    return { outletId: cell.outletId, listed: cells.some((c) => c.listed), total, available, out: available <= 0 };
  });
}

export function buildRow(p: ProductLike, scopedOutletId?: number, columns?: BranchColumn[] | null): ProductRow {
  const variants = p.group?.variants;
  if (!p.group || !Array.isArray(variants) || variants.length === 0) return buildPlainRow(p, scopedOutletId, columns);
  // #1305 main product: one row, its loại under it
  const rows = variants.map((v) => buildPlainRow(v, scopedOutletId, columns));
  const { prices, from } = lowestPrices(rows.map((r) => r.prices));
  const others = rows.map((r) => r.otherAvailable).filter((n): n is number => n != null);
  return {
    id: p.id,
    name: (p.group.name || p.name || '').trim(),
    code: '',
    category: (p.category?.name || '').trim(),
    image: firstImage(p.images),
    prices,
    priceFrom: from,
    stock: sumStock(rows.map((r) => r.stock)),
    otherAvailable: others.length ? others.reduce((n, x) => n + x, 0) : null,
    branches: columns ? sumBranches(rows.map((r) => r.branches)) : null,
    group: { id: p.group.id, count: rows.length, variants: rows },
  };
}

/** #1305 the product ids a row stands for: a main product = all its loại. */
export function rowProductIds(row: Pick<ProductRow, 'id' | 'group'>): number[] {
  return row.group ? row.group.variants.map((v) => v.id) : [row.id];
}

/**
 * #1305 the ids to export / delete / label for the picked rows: a picked main product brings every loại. `known` maps a
 * picked row id to its loại ids (kept from the pages already seen, so a pick on page 1 still expands from page 3).
 */
export function expandPickedIds(picked: number[], known: ReadonlyMap<number, number[]>): number[] {
  const out: number[] = [];
  for (const id of picked) for (const x of known.get(id) ?? [id]) if (!out.includes(x)) out.push(x);
  return out;
}

// ----------------------------------------------------------------------------
// Selection
// ----------------------------------------------------------------------------

export interface Selection {
  ids: number[];
  /** "Chọn cả N sản phẩm": every product matching the filters, across pages. */
  all: boolean;
}

export const EMPTY_SELECTION: Selection = { ids: [], all: false };

export function toggleOne(sel: Selection, id: number, pageIds: number[]): Selection {
  if (sel.all) return { ids: pageIds.filter((x) => x !== id), all: false };
  return sel.ids.includes(id) ? { ids: sel.ids.filter((x) => x !== id), all: false } : { ids: [...sel.ids, id], all: false };
}

/** Header checkbox state for the rows on this page. */
export function pageCheckState(sel: Selection, pageIds: number[]): 'all' | 'some' | 'none' {
  if (pageIds.length === 0) return 'none';
  if (sel.all) return 'all';
  const n = pageIds.filter((id) => sel.ids.includes(id)).length;
  return n === 0 ? 'none' : n === pageIds.length ? 'all' : 'some';
}

/** Header checkbox: select every row on the page, or clear them when all are already selected. */
export function togglePage(sel: Selection, pageIds: number[]): Selection {
  if (pageCheckState(sel, pageIds) === 'all') {
    return sel.all ? EMPTY_SELECTION : { ids: sel.ids.filter((id) => !pageIds.includes(id)), all: false };
  }
  return { ids: Array.from(new Set([...sel.ids, ...pageIds])), all: false };
}

export function selectedCount(sel: Selection, total: number): number {
  return sel.all ? total : sel.ids.length;
}


/**
 * #825: batch delete by OUTLET_ADMIN / kho reports products another branch still holds
 * (`errors[].code = PRODUCT_HELD_BY_OTHER_OUTLETS`, `errors[].outlets`). Parameters for that error's sentence,
 * "Main (3), Kho (0)" with the stock per branch summed over the products; null when there is none.
 */
export function heldElsewhereParams(
  errors: Array<{ code?: string; outlets?: Array<{ id: number; name: string; stock: number }> }> | null | undefined
): { outlets: string } | null {
  const byId = new Map<number, { name: string; stock: number }>();
  for (const e of errors || []) {
    if (e?.code !== 'PRODUCT_HELD_BY_OTHER_OUTLETS') continue;
    for (const o of e.outlets || []) {
      const cur = byId.get(o.id) || { name: o.name, stock: 0 };
      cur.stock += Number(o.stock) || 0;
      byId.set(o.id, cur);
    }
  }
  if (byId.size === 0) return null;
  return { outlets: [...byId.values()].map((o) => `${o.name} (${o.stock})`).join(', ') };
}
