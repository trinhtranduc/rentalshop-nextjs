/**
 * #1745 Vốn hàng (web): the Sản phẩm › Vốn hàng tab and the product detail box read
 * `GET /api/analytics/stock-value`. Same rules as iOS `StockValueLogic` and Android `StockValueLogic`.
 */

export type StockValueSummary = {
  productCount: number;
  unitCount: number;
  /** Σ cost × units of the products that have a cost */
  costTotal: number;
  missingCostCount: number;
  rentEarned: number;
};

export type StockValueItem = {
  id: number;
  name: string;
  image: string | null;
  category: string | null;
  units: number;
  /** null = no cost entered */
  costPrice: number | null;
  costTotal: number | null;
  rentEarned: number;
};

export type StockValuePage = {
  summary: StockValueSummary;
  items: StockValueItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export const STOCK_VALUE_DEFAULT_LIMIT = 50;
/** The API's own cap (`limit` ≤ 200); the rows-per-page box allows more, so a bigger number is cut */
export const STOCK_VALUE_MAX_LIMIT = 200;

/** The tab and the product detail box: owner and branch manager only (staff never see the cost price) */
export function stockValueVisible(role: string | null | undefined): boolean {
  return role === 'MERCHANT' || role === 'OUTLET_ADMIN';
}

/** Branch picker: an owner with two or more active branches; a branch manager is scoped to their own by the API */
export function canPickBranch(role: string | null | undefined, outlets: Array<{ isActive?: boolean | null }>): boolean {
  return role === 'MERCHANT' && outlets.filter((o) => o.isActive !== false).length > 1;
}

/** Every listed product lacks a cost: the total is "—" and the page says how to enter one */
export function lacksEveryCost(summary: StockValueSummary): boolean {
  return summary.productCount > 0 && summary.missingCostCount >= summary.productCount;
}

/** The Tổng vốn tile chip "n mẫu chưa có giá vốn" (#1756) when some (not all) products lack a cost; null otherwise */
export function missingCount(summary: StockValueSummary): number | null {
  return summary.missingCostCount > 0 && !lacksEveryCost(summary) ? summary.missingCostCount : null;
}

/** `?outlet=&page=&limit=` of the tab; no limit is the default, a limit past the API cap is cut to it */
export function parseValueQuery(get: (key: string) => string | null): { outletId: number | null; page: number; limit: number } {
  const int = (v: string | null) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  const limit = int(get('limit'));
  return {
    outletId: int(get('outlet')),
    page: int(get('page')) ?? 1,
    limit: limit === null ? STOCK_VALUE_DEFAULT_LIMIT : Math.min(limit, STOCK_VALUE_MAX_LIMIT),
  };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** `data` of the answer; anything missing reads as zero / empty, a null cost stays null */
export function parseStockValue(data: unknown): StockValuePage {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const s = (d.summary && typeof d.summary === 'object' ? d.summary : {}) as Record<string, unknown>;
  const rows = Array.isArray(d.items) ? d.items : [];
  const items: StockValueItem[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const id = num(r.id);
    if (id <= 0) continue;
    items.push({
      id,
      name: typeof r.name === 'string' ? r.name : '',
      image: strOrNull(r.image),
      category: strOrNull(r.category),
      units: num(r.units),
      costPrice: numOrNull(r.costPrice),
      costTotal: numOrNull(r.costTotal),
      rentEarned: num(r.rentEarned),
    });
  }
  return {
    summary: {
      productCount: num(s.productCount),
      unitCount: num(s.unitCount),
      costTotal: num(s.costTotal),
      missingCostCount: num(s.missingCostCount),
      rentEarned: num(s.rentEarned),
    },
    items,
    page: num(d.page) || 1,
    limit: num(d.limit) || STOCK_VALUE_DEFAULT_LIMIT,
    total: typeof d.total === 'number' ? d.total : items.length,
    totalPages: num(d.totalPages) || 1,
  };
}
