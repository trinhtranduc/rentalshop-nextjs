/**
 * #1745 stock value, shown since #1756 as three tiles on top of Sản phẩm › Tất cả sản phẩm (the Vốn hàng tab and its
 * per-product table are gone). Reads the summary of `GET /api/analytics/stock-value`. Same rules as iOS and Android
 * `StockValueLogic`.
 */

export type StockValueSummary = {
  productCount: number;
  unitCount: number;
  /** Σ cost × units of the products that have a cost */
  costTotal: number;
  missingCostCount: number;
  rentEarned: number;
};

/** The tiles: owner and branch manager only (staff never see the cost price) */
export function stockValueVisible(role: string | null | undefined): boolean {
  return role === 'MERCHANT' || role === 'OUTLET_ADMIN';
}

/**
 * The tiles follow the branch the list shows: the owner's `?outlet=` (none = the whole shop). A branch manager sends
 * none; the API keeps them to their own branch.
 */
export function stockValueOutletId(role: string | null | undefined, listOutletId: number | null | undefined): number | null {
  return role === 'MERCHANT' ? (listOutletId ?? null) : null;
}

/** Every listed product lacks a cost: Tổng vốn is "—" with the line "Chưa có sản phẩm nào có giá vốn" */
export function lacksEveryCost(summary: StockValueSummary): boolean {
  return summary.productCount > 0 && summary.missingCostCount >= summary.productCount;
}

/** The Tổng vốn tile chip "n mẫu chưa có giá vốn" (#1756) when some (not all) products lack a cost; null otherwise */
export function missingCount(summary: StockValueSummary): number | null {
  return summary.missingCostCount > 0 && !lacksEveryCost(summary) ? summary.missingCostCount : null;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** `data.summary` of the answer; anything missing reads as zero */
export function parseStockValueSummary(data: unknown): StockValueSummary {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const s = (d.summary && typeof d.summary === 'object' ? d.summary : {}) as Record<string, unknown>;
  return {
    productCount: num(s.productCount),
    unitCount: num(s.unitCount),
    costTotal: num(s.costTotal),
    missingCostCount: num(s.missingCostCount),
    rentEarned: num(s.rentEarned),
  };
}
