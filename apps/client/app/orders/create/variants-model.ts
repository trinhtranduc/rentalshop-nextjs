/**
 * #1305 loại in Tạo đơn (spec rules 18, 19, 20): the product grid shows one card per main product, "+" opens "Chọn loại"
 * with the free units of each loại for the order's days, and a scanned or typed loại code adds that loại. Pure, no app
 * imports (unit-tested in tests/web-products-variants.test.ts).
 */
import type { ProductLike } from './create-model';

/** A grid row: the product, plus `group` on the first loại of a main product (GET /api/products?grouped=1). */
export type GridRow = ProductLike & {
  group?: { id: number; name?: string | null; variants?: ProductLike[] | null } | null;
};

type Free = { kind: 'stock'; stock: { free: number; total: number } } | { kind: 'loading' } | { kind: 'noDays' } | { kind: 'unknown' };

/** The loại of a main product (first one included); [] for a plain product. */
export function loaiOf(row: GridRow): ProductLike[] {
  const v = row.group?.variants;
  return Array.isArray(v) && v.length > 0 ? v : [];
}

export const isMainProduct = (row: GridRow): boolean => loaiOf(row).length > 0;

/** Every product id the grid needs free counts for: the rows, and the loại of each main product. */
export function gridProductIds(rows: GridRow[]): number[] {
  const ids = new Set<number>();
  for (const r of rows) {
    ids.add(r.id);
    for (const v of loaiOf(r)) ids.add(v.id);
  }
  return [...ids];
}

/**
 * A code typed or scanned in the search box: the product, or the loại of a main product, whose barcode is exactly it.
 * Returns the loại itself (its full name "Áo dài · S"), so it goes straight into the cart without the picker.
 */
export function findLoaiByBarcode(rows: GridRow[], text: string): ProductLike | null {
  const code = text.trim().toLowerCase();
  if (!code) return null;
  const same = (p: ProductLike) => (p.barcode || '').trim().toLowerCase() === code;
  for (const r of rows) {
    const hit = loaiOf(r).find(same);
    if (hit) return hit;
    if (!isMainProduct(r) && same(r)) return r;
  }
  return null;
}

/** The free units of a main product on the card: the loại added up (loading / no days while any of them is). */
export function sumFree(views: Free[]): Free {
  if (views.length === 0) return { kind: 'unknown' };
  if (views.some((v) => v.kind === 'noDays')) return { kind: 'noDays' };
  if (views.some((v) => v.kind === 'loading')) return { kind: 'loading' };
  const known = views.filter((v): v is Extract<Free, { kind: 'stock' }> => v.kind === 'stock');
  if (known.length === 0) return { kind: 'unknown' };
  return { kind: 'stock', stock: { free: known.reduce((n, v) => n + v.stock.free, 0), total: known.reduce((n, v) => n + v.stock.total, 0) } };
}

export interface PickRow {
  id: number;
  name: string;
  /** free units for the order's days; null = not known (no days chosen, still loading) */
  free: number | null;
  qty: number;
  /** nothing free and the shop does not allow overlapping orders */
  dim: boolean;
  /** "+" is allowed */
  canAdd: boolean;
}

/** The part of a loại name after "main · " is the loại name. */
export function loaiLabel(p: Pick<ProductLike, 'name'> & { variantName?: string | null }): string {
  return (p.variantName || p.name || '').trim();
}

/** Rows of the "Chọn loại" dialog. */
export function pickerRows(
  variants: Array<ProductLike & { variantName?: string | null }>,
  freeOf: (id: number) => number | null,
  qtys: Readonly<Record<number, number>>,
  allowOverlap: boolean
): PickRow[] {
  return variants.map((v) => {
    const free = freeOf(v.id);
    const qty = qtys[v.id] ?? 0;
    const dim = free != null && free <= 0 && !allowOverlap;
    const canAdd = allowOverlap || free == null || qty < free;
    return { id: v.id, name: loaiLabel(v), free, qty, dim, canAdd };
  });
}

/** "+" / "−" of one row; a count never goes below 0 or above the free units (unless the shop allows overlap). */
export function stepQty(qtys: Readonly<Record<number, number>>, row: Pick<PickRow, 'id' | 'free'>, delta: 1 | -1, allowOverlap: boolean): Record<number, number> {
  const cur = qtys[row.id] ?? 0;
  const max = allowOverlap || row.free == null ? Infinity : Math.max(0, row.free);
  const next = Math.min(max, Math.max(0, cur + delta));
  const out = { ...qtys };
  if (next === 0) delete out[row.id];
  else out[row.id] = next;
  return out;
}

/** "Thêm vào giỏ · N món": the units picked. */
export const pickedCount = (qtys: Readonly<Record<number, number>>): number => Object.values(qtys).reduce((n, q) => n + q, 0);

/** The loại to put in the cart, in the dialog's order, with their counts. */
export function pickedItems(variants: ProductLike[], qtys: Readonly<Record<number, number>>): Array<{ product: ProductLike; quantity: number }> {
  return variants.flatMap((v) => ((qtys[v.id] ?? 0) > 0 ? [{ product: v, quantity: qtys[v.id] }] : []));
}
