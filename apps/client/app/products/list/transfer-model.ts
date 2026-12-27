/**
 * #1823 Chuyển kho: pure rules of the "Chuyển kho" dialog (products list, Sửa on the selection bar).
 * A branch can send `stock - renting` of a product (units out on rent stay rented); an empty box moves nothing;
 * the server checks it all again. Unit-tested in tests/products-transfer-model.test.ts.
 */

/** Most products one transfer can carry (the API takes 1..200) */
export const MAX_TRANSFER_PRODUCTS = 200;

type Num = number | string | null | undefined;

export interface TransferStockRow {
  outletId: number;
  stock: number;
  renting: number;
}

export interface TransferProduct {
  id: number;
  name: string;
  rows: TransferStockRow[];
}

export interface TransferBranch {
  id: number;
  name: string;
}

interface ProductInput {
  id: number;
  name?: string | null;
  outletStock?: Array<{
    stock?: Num;
    renting?: Num;
    outletId?: number | null;
    outlet?: { id?: number | null } | null;
  }> | null;
}

const num = (v: Num): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

/** A list row or a product detail → the stock rows per branch (rows without a branch id are dropped) */
export function toTransferProduct(p: ProductInput): TransferProduct {
  const rows: TransferStockRow[] = [];
  for (const os of p.outletStock || []) {
    const outletId = os.outlet?.id ?? os.outletId;
    if (typeof outletId === 'number') rows.push({ outletId, stock: num(os.stock), renting: num(os.renting) });
  }
  return { id: p.id, name: (p.name || '').trim(), rows };
}

/** Units the branch can send: stock minus the units on rent, never below 0; no row = 0 */
export function transferableAt(p: TransferProduct, outletId: number | null): number {
  if (outletId == null) return 0;
  const row = p.rows.find((r) => r.outletId === outletId);
  return row ? Math.max(0, row.stock - row.renting) : 0;
}

/** Stock and units on rent of a product at a branch (shown under the name); no row = 0 / 0 */
export function stockAt(p: TransferProduct, outletId: number | null): { stock: number; renting: number } {
  const row = outletId == null ? undefined : p.rows.find((r) => r.outletId === outletId);
  return { stock: row?.stock ?? 0, renting: row?.renting ?? 0 };
}

/** "Chuyển hết": the box text that moves everything the branch can send ('' when it can send nothing) */
export function fillAllText(p: TransferProduct, outletId: number | null): string {
  const max = transferableAt(p, outletId);
  return max > 0 ? String(max) : '';
}

/** Who sees "Sửa" (spec rule 8): the owner and ADMIN of a shop with two open branches or more */
export function canOpenTransfer(role: string | null | undefined, branches: Array<{ isActive?: boolean | null }>): boolean {
  if (role !== 'MERCHANT' && role !== 'ADMIN') return false;
  return (branches || []).filter((b) => b && b.isActive !== false).length >= 2;
}

/** Open branches, for the two pickers */
export function openBranches(branches: Array<{ id: number; name?: string | null; isActive?: boolean | null }>): TransferBranch[] {
  return (branches || []).filter((b) => b && b.isActive !== false).map((b) => ({ id: b.id, name: (b.name || '').trim() || `#${b.id}` }));
}

/**
 * Typed quantities by product id. `''` / missing = not moved.
 * 'empty' | 'ok' (whole number 1..transferable) | 'invalid' (anything else, shown red, blocks Chuyển)
 */
export type LineState = 'empty' | 'ok' | 'invalid';

export function lineState(text: string | undefined, transferable: number): LineState {
  const s = (text ?? '').trim();
  if (s === '') return 'empty';
  if (!/^\d+$/.test(s)) return 'invalid';
  const n = Number(s);
  return n >= 1 && n <= transferable ? 'ok' : 'invalid';
}

export function buildItems(
  products: TransferProduct[],
  fromId: number | null,
  qty: Record<number, string>
): Array<{ productId: number; quantity: number }> {
  const out: Array<{ productId: number; quantity: number }> = [];
  for (const p of products) {
    if (lineState(qty[p.id], transferableAt(p, fromId)) === 'ok') out.push({ productId: p.id, quantity: Number(qty[p.id]) });
  }
  return out;
}

/** "N sản phẩm, M cái" */
export function transferTotals(items: Array<{ quantity: number }>): { products: number; units: number } {
  return { products: items.length, units: items.reduce((sum, i) => sum + i.quantity, 0) };
}

/** Chuyển is on when both branches are picked and differ, at least one line is ok and none is invalid */
export function canSubmit(
  products: TransferProduct[],
  fromId: number | null,
  toId: number | null,
  qty: Record<number, string>
): boolean {
  if (fromId == null || toId == null || fromId === toId) return false;
  let ok = 0;
  for (const p of products) {
    const state = lineState(qty[p.id], transferableAt(p, fromId));
    if (state === 'invalid') return false;
    if (state === 'ok') ok++;
  }
  return ok > 0 && ok <= MAX_TRANSFER_PRODUCTS;
}

/** The sending branch changed: "Chuyển được" is new, so numbers above it are cleared (the others stay) */
export function clearAboveTransferable(
  products: TransferProduct[],
  fromId: number | null,
  qty: Record<number, string>
): Record<number, string> {
  const next: Record<number, string> = {};
  for (const p of products) {
    const text = qty[p.id];
    if (text === undefined || text === '') continue;
    if (/^\d+$/.test(text.trim()) && Number(text) <= transferableAt(p, fromId)) next[p.id] = text;
  }
  return next;
}

/** Picking a branch that the other box already holds swaps it out: the other box is emptied */
export function pickBranch(
  which: 'from' | 'to',
  id: number | null,
  current: { fromId: number | null; toId: number | null }
): { fromId: number | null; toId: number | null } {
  if (which === 'from') return { fromId: id, toId: id != null && id === current.toId ? null : current.toId };
  return { toId: id, fromId: id != null && id === current.fromId ? null : current.fromId };
}

/** Start branches: the branch the list is filtered to as sender when there is one, else none (the owner picks) */
export function initialBranches(branches: TransferBranch[], listOutletId: number | null | undefined): { fromId: number | null; toId: number | null } {
  const fromId = listOutletId != null && branches.some((b) => b.id === listOutletId) ? listOutletId : null;
  return { fromId, toId: null };
}
