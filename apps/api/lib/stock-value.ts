/**
 * #1745 Vốn hàng: products, units, cost total and the money earned from rentals, for the outlets in scope.
 *
 * - units = Σ OutletStock.stock over the outlets (rented units included)
 * - cost = costPrice when > 0, else missing (null): not added to the total, counted in `missingCostCount`
 * - earned = Σ OrderItem.totalPrice of RENT orders that were handed over (PICKUPED, RETURNED), not deleted, from the
 *   shop's start. Reserved, cancelled and sale orders add nothing; deposits, collateral and fees are not line totals.
 * - deleted products are left out; hidden ones count; a product with 0 units and 0 earned is left out
 * - rows: cost total high first, missing cost last (earned high first), then name
 *
 * `buildStockValue` is pure so the test and the route agree on one rule; `loadStockValue` runs the three queries.
 */
import { ORDER_STATUS, ORDER_TYPE } from '@rentalshop/constants';
import { parseProductImages } from '@rentalshop/utils';

export interface StockValueProduct {
  id: number;
  name: string;
  costPrice: number | null;
  images?: unknown;
  category?: { name: string } | null;
}

export interface StockValueItem {
  id: number;
  name: string;
  image: string | null;
  category: string | null;
  units: number;
  /** null = no cost entered (empty or 0) */
  costPrice: number | null;
  /** costPrice × units; null when the cost is missing */
  costTotal: number | null;
  rentEarned: number;
}

export interface StockValueSummary {
  productCount: number;
  unitCount: number;
  /** Σ costTotal of the rows with a cost */
  costTotal: number;
  missingCostCount: number;
  rentEarned: number;
}

export interface StockValueResult {
  summary: StockValueSummary;
  items: StockValueItem[];
}

/** Money sums without float dust (0.1 + 0.2) */
const money = (n: number) => Math.round(n * 100) / 100;

export function buildStockValue(
  stockRows: Array<{ productId: number; stock: number | null }>,
  earnedRows: Array<{ productId: number | null; total: number | null }>,
  products: StockValueProduct[]
): StockValueResult {
  const units = new Map<number, number>();
  for (const row of stockRows) units.set(row.productId, (units.get(row.productId) ?? 0) + Math.max(0, row.stock ?? 0));
  const earned = new Map<number, number>();
  for (const row of earnedRows) {
    if (row.productId == null) continue;
    earned.set(row.productId, (earned.get(row.productId) ?? 0) + (row.total ?? 0));
  }

  const items: StockValueItem[] = [];
  for (const product of products) {
    const count = units.get(product.id) ?? 0;
    const rentEarned = money(earned.get(product.id) ?? 0);
    if (count === 0 && rentEarned === 0) continue;
    const cost = typeof product.costPrice === 'number' && product.costPrice > 0 ? product.costPrice : null;
    const images = parseProductImages(product.images);
    items.push({
      id: product.id,
      name: product.name,
      image: images.length > 0 ? images[0] : null,
      category: product.category?.name ?? null,
      units: count,
      costPrice: cost,
      costTotal: cost == null ? null : money(cost * count),
      rentEarned,
    });
  }

  items.sort((a, b) => {
    if ((a.costTotal == null) !== (b.costTotal == null)) return a.costTotal == null ? 1 : -1;
    const byCost = (b.costTotal ?? 0) - (a.costTotal ?? 0);
    if (byCost !== 0) return byCost;
    const byEarned = b.rentEarned - a.rentEarned;
    if (byEarned !== 0) return byEarned;
    return a.name.localeCompare(b.name, 'vi');
  });

  const summary: StockValueSummary = { productCount: items.length, unitCount: 0, costTotal: 0, missingCostCount: 0, rentEarned: 0 };
  for (const item of items) {
    summary.unitCount += item.units;
    summary.rentEarned += item.rentEarned;
    if (item.costTotal == null) summary.missingCostCount += 1;
    else summary.costTotal += item.costTotal;
  }
  summary.costTotal = money(summary.costTotal);
  summary.rentEarned = money(summary.rentEarned);
  return { summary, items };
}

/** Orders whose rent lines count as earned: rentals that were handed over, not deleted */
export const EARNED_ORDER_WHERE = {
  deletedAt: null,
  orderType: ORDER_TYPE.RENT,
  status: { in: [ORDER_STATUS.PICKUPED, ORDER_STATUS.RETURNED] },
};

/** The three Prisma models used (method syntax, so the real client and a test fake both fit) */
interface PrismaLike {
  outletStock: { findMany(args: object): Promise<Array<{ productId: number; stock: number | null }>> };
  orderItem: { groupBy(args: object): Promise<unknown> };
  product: { findMany(args: object): Promise<StockValueProduct[]> };
}

type GroupedRow = { productId: number | null; _sum?: { totalPrice?: number | null } | null };

/**
 * `outletFilter` must name outlets (`{ outletId: 3 }` or `{ outletId: { in: [...] } }`); the route never passes `{}`.
 * `productId` limits everything to one product (the product detail box).
 */
export async function loadStockValue(
  prisma: PrismaLike,
  outletFilter: Record<string, unknown>,
  productId?: number
): Promise<StockValueResult> {
  const productWhere = { deletedAt: null, ...(productId ? { id: productId } : {}) };
  const [stockRows, grouped] = await Promise.all([
    prisma.outletStock.findMany({
      where: { ...outletFilter, product: productWhere },
      select: { productId: true, stock: true },
    }),
    prisma.orderItem.groupBy({
      by: ['productId'],
      where: {
        productId: productId ?? { not: null },
        product: { deletedAt: null },
        order: { ...outletFilter, ...EARNED_ORDER_WHERE },
      },
      _sum: { totalPrice: true },
    }),
  ]);
  const earnedRows = (grouped as GroupedRow[]).map((row) => ({ productId: row.productId, total: row._sum?.totalPrice ?? null }));

  const ids = [...new Set([...stockRows.map((r) => r.productId), ...earnedRows.map((r) => r.productId)])].filter(
    (id): id is number => typeof id === 'number'
  );
  if (ids.length === 0) return buildStockValue([], [], []);
  const products = await prisma.product.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, name: true, costPrice: true, images: true, category: { select: { name: true } } },
  });
  return buildStockValue(stockRows, earnedRows, products);
}
