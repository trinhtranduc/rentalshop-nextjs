/**
 * #1823 Stock transfer between two branches of a shop: the pure rules.
 *
 * A branch can send `stock - renting` of a product (the units out on rent stay rented, same spirit as #1788).
 * Sending takes `q` off `stock`, receiving adds `q`; `renting` never changes, `available = max(0, stock - renting)`,
 * and the total stock of the two branches stays the same. Pure: the route reads the rows, the write is one
 * transaction whose update re-checks `stock - renting >= q` in the statement itself.
 */
import { z } from 'zod';
import { availableStock } from './outlet-stock-upsert';

export const STOCK_TRANSFER_MAX_ITEMS = 200;

/**
 * Body of POST /api/products/stock-transfer; ids are the numeric public ids. Kept next to the planner (not in
 * `packages/validation`, whose tracked `dist` the API reads) so the route needs no package rebuild.
 */
export const stockTransferSchema = z.object({
  fromOutletId: z.number().int().positive(),
  toOutletId: z.number().int().positive(),
  items: z
    .array(z.object({ productId: z.number().int().positive(), quantity: z.number().int().min(1).max(1_000_000) }))
    .min(1)
    .max(STOCK_TRANSFER_MAX_ITEMS),
});

export interface TransferItem {
  productId: number;
  quantity: number;
}

export interface StockRowLike {
  productId: number;
  stock?: number | null;
  renting?: number | null;
}

export interface StockSide {
  stock: number;
  renting: number;
  available: number;
}

export interface TransferLine {
  productId: number;
  name: string;
  quantity: number;
  from: { before: StockSide; after: StockSide };
  /** `exists`: the receiving branch already has a row (else it is created) */
  to: { before: StockSide; after: StockSide; exists: boolean };
}

export type TransferPlan =
  | { ok: true; lines: TransferLine[] }
  | { ok: false; code: 'STOCK_TRANSFER_INVALID' | 'STOCK_TRANSFER_SAME_OUTLET' }
  | { ok: false; code: 'PRODUCT_NOT_FOUND'; productId: number }
  | { ok: false; code: 'STOCK_TRANSFER_INSUFFICIENT'; productId: number; name: string; transferable: number };

/** Units a branch can send: stock minus the units out on rent, never below 0. A branch without a row sends 0. */
export function transferableOf(row: { stock?: number | null; renting?: number | null } | null | undefined): number {
  return Math.max(0, (row?.stock || 0) - (row?.renting || 0));
}

const side = (stock: number, renting: number): StockSide => ({ stock, renting, available: availableStock(stock, renting) });

export function planStockTransfer(input: {
  fromOutletId: number;
  toOutletId: number;
  items: TransferItem[];
  products: Array<{ id: number; name: string }>;
  fromRows: StockRowLike[];
  toRows: StockRowLike[];
}): TransferPlan {
  const { fromOutletId, toOutletId, items } = input;
  if (fromOutletId === toOutletId) return { ok: false, code: 'STOCK_TRANSFER_SAME_OUTLET' };
  if (!Array.isArray(items) || items.length < 1 || items.length > STOCK_TRANSFER_MAX_ITEMS) return { ok: false, code: 'STOCK_TRANSFER_INVALID' };
  const seen = new Set<number>();
  for (const item of items) {
    if (!Number.isInteger(item.productId) || !Number.isInteger(item.quantity) || item.quantity < 1 || seen.has(item.productId)) {
      return { ok: false, code: 'STOCK_TRANSFER_INVALID' };
    }
    seen.add(item.productId);
  }

  const nameOf = new Map(input.products.map((p) => [p.id, p.name]));
  const fromOf = new Map(input.fromRows.map((r) => [r.productId, r]));
  const toOf = new Map(input.toRows.map((r) => [r.productId, r]));
  const lines: TransferLine[] = [];
  for (const { productId, quantity } of items) {
    const name = nameOf.get(productId);
    if (name === undefined) return { ok: false, code: 'PRODUCT_NOT_FOUND', productId };
    const from = fromOf.get(productId);
    const transferable = transferableOf(from);
    if (quantity > transferable) return { ok: false, code: 'STOCK_TRANSFER_INSUFFICIENT', productId, name, transferable };
    const fromStock = from?.stock || 0;
    const fromRenting = from?.renting || 0;
    const to = toOf.get(productId);
    const toStock = to?.stock || 0;
    const toRenting = to?.renting || 0;
    lines.push({
      productId,
      name,
      quantity,
      from: { before: side(fromStock, fromRenting), after: side(fromStock - quantity, fromRenting) },
      to: { before: side(toStock, toRenting), after: side(toStock + quantity, toRenting), exists: !!to },
    });
  }
  return { ok: true, lines };
}
