/**
 * Writing `OutletStock` from a product form without losing the units out on rent (#359, #1339).
 *
 * Units out on rent stay rented: each outlet keeps its `renting`, `available = stock - renting` (never below 0), and
 * outlets that are not in the payload are left alone. Lowering a stock below `renting` is refused; the saved stock sent
 * back is not (#1788). Pure: the route checks that every outlet belongs to the shop and does the write.
 */

export interface ExistingOutletStockRow {
  outletId: number;
  stock?: number | null;
  renting?: number | null;
}

/**
 * #1788: is this stock refused? Only when it is below the units on rent AND lower than the stock saved now. The apps
 * send the whole product on every save, so a shop with more out on rent than in stock (a rental never marked
 * returned) could not even rename the product. An outlet without a row has 0 saved and nothing on rent.
 */
export function lowersStockBelowRenting(stock: number, renting: number, savedStock: number): boolean {
  return stock < renting && stock < savedStock;
}

/** `available` of a row: stock - renting, never below 0 */
export function availableStock(stock: number, renting: number): number {
  return Math.max(0, stock - renting);
}

export interface OutletStockEntry {
  outletId: number;
  stock: number;
}

/** Nested `prisma.product.update({ data: { outletStock: { upsert: [...] } } })` item. */
export interface OutletStockUpsert {
  where: { productId_outletId: { productId: number; outletId: number } };
  update: { stock: number; available: number };
  create: { outletId: number; stock: number; available: number; renting: number };
}

export type OutletStockPlan =
  | { ok: true; upserts: OutletStockUpsert[] }
  | { ok: false; code: 'STOCK_BELOW_RENTED'; outletId: number };

export function planOutletStockUpserts(
  productId: number,
  existingRows: ExistingOutletStockRow[],
  entries: OutletStockEntry[]
): OutletStockPlan {
  const savedByOutlet = new Map<number, ExistingOutletStockRow>((existingRows || []).map((row) => [row.outletId, row]));
  const upserts: OutletStockUpsert[] = [];
  for (const entry of entries) {
    const saved = savedByOutlet.get(entry.outletId);
    const renting = saved?.renting || 0;
    if (lowersStockBelowRenting(entry.stock, renting, saved?.stock || 0)) {
      return { ok: false, code: 'STOCK_BELOW_RENTED', outletId: entry.outletId };
    }
    upserts.push({
      where: { productId_outletId: { productId, outletId: entry.outletId } },
      update: { stock: entry.stock, available: availableStock(entry.stock, renting) },
      create: { outletId: entry.outletId, stock: entry.stock, available: entry.stock, renting: 0 },
    });
  }
  return { ok: true, upserts };
}
