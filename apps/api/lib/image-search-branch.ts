/**
 * #1825 image search for a branch role: what the branch lists, with the branch's own numbers.
 *
 * `POST /api/products/searchByImage` used to keep every product that has a stock ROW at the caller's branch, but the
 * server adds a 0 row (not listed, #1341) for every other branch of the shop, so a product only B sells showed up for
 * A's staff, with stock / renting / available summed over the whole shop and B's row in `outletStock`. Same rule as
 * `GET /api/products?listed=true`: the row must be listed (`isListed !== false`, a row from before the column reads as
 * listed). `totalStock` keeps its shop-wide meaning. Pure: the route decides when it applies (a branch role, and a shop
 * with two open branches or more).
 */

interface StockRowLike {
  stock?: number | null;
  renting?: number | null;
  isListed?: boolean | null;
  outlet?: { id?: number | null } | null;
}

interface ProductLike {
  outletStock?: StockRowLike[] | null;
}

/** The branch's row of a product, or undefined */
function rowAt(product: ProductLike, outletId: number): StockRowLike | undefined {
  return (product.outletStock || []).find((row) => row?.outlet?.id === outletId);
}

/** Does this branch list the product (a row that is not unticked)? */
export function listedAtBranch(product: ProductLike, outletId: number): boolean {
  const row = rowAt(product, outletId);
  return !!row && row.isListed !== false;
}

/** The branch's own stock / renting / available, from its row (no row = 0) */
export function branchNumbers(product: ProductLike, outletId: number): { stock: number; renting: number; available: number } {
  const row = rowAt(product, outletId);
  const stock = row?.stock ?? 0;
  const renting = row?.renting ?? 0;
  return { stock, renting, available: Math.max(0, stock - renting) };
}
