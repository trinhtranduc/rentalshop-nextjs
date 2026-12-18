/**
 * #1305 product detail of a main product (spec rule 23): the "Sản phẩm con (N)" table and the 7-day free calendar with
 * its "Tất cả" / per-loại chooser. Pure, no app imports (unit-tested in tests/web-products-variants.test.ts).
 */

interface StockRow {
  outletId?: number | null;
  stock?: number | null;
  available?: number | null;
  renting?: number | null;
}

export interface GroupVariantLike {
  id: number;
  variantName?: string | null;
  name?: string | null;
  barcode?: string | null;
  outletStock?: StockRow[] | null;
}

const n = (v: unknown): number => {
  const x = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(x) ? Math.max(0, x) : 0;
};

export interface VariantLine {
  id: number;
  name: string;
  barcode: string;
  total: number;
  renting: number;
  /** free today */
  available: number;
}

/**
 * One line per loại. `outletIds` limits the quantities to those branches (a branch role sees its own); null = every branch.
 */
export function variantLines(variants: GroupVariantLike[], outletIds: number[] | null): VariantLine[] {
  return variants.map((v) => {
    const rows = (v.outletStock || []).filter((r) => outletIds == null || (typeof r.outletId === 'number' && outletIds.includes(r.outletId)));
    const total = rows.reduce((sum, r) => sum + n(r.stock), 0);
    const renting = rows.reduce((sum, r) => sum + n(r.renting), 0);
    const available = rows.reduce((sum, r) => sum + (r.available != null ? n(r.available) : Math.max(0, n(r.stock) - n(r.renting))), 0);
    return { id: v.id, name: (v.variantName || v.name || '').trim(), barcode: (v.barcode || '').trim(), total, renting, available };
  });
}

/** Totals of the loại lines ("Tất cả"). */
export function sumLines(lines: VariantLine[]): { total: number; renting: number; available: number } {
  return lines.reduce((acc, l) => ({ total: acc.total + l.total, renting: acc.renting + l.renting, available: acc.available + l.available }), { total: 0, renting: 0, available: 0 });
}

export interface OutletRow {
  stock?: number | null;
  available?: number | null;
  renting?: number | null;
  isListed?: boolean | null;
  outlet?: { id?: number | null; name?: string | null } | null;
}

/** The branch table of the main product: the rows of this loại with the numbers of every loại added up. */
export function mainOutletRows<R extends OutletRow>(rows: R[], variants: GroupVariantLike[]): R[] {
  return rows.map((row) => {
    const id = row.outlet?.id;
    const mine = variants.flatMap((v) => (v.outletStock || []).filter((r) => r.outletId === id));
    const stock = mine.reduce((sum, r) => sum + n(r.stock), 0);
    const renting = mine.reduce((sum, r) => sum + n(r.renting), 0);
    const available = mine.reduce((sum, r) => sum + (r.available != null ? n(r.available) : Math.max(0, n(r.stock) - n(r.renting))), 0);
    return { ...row, stock, renting, available };
  });
}

/** `key` plus `days` civil days (YYYY-MM-DD in, YYYY-MM-DD out; no time zone involved). */
export function addDaysKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** The 7 days the calendar shows, from today (a Vietnam civil day key). */
export function weekWindow(todayKey: string, count = 7): { from: string; to: string; days: string[] } {
  const days = Array.from({ length: count }, (_, i) => addDaysKey(todayKey, i));
  return { from: days[0], to: days[days.length - 1], days };
}

export interface CalendarDay {
  date: string;
  available: number;
  booked?: number;
}

/**
 * Free units per day. "Tất cả" (`only` = null) adds every loại; a loại id shows that loại. A loại that failed to load
 * (missing from `byVariant`) counts as 0 free, never as free.
 */
export function freeByDay(days: string[], byVariant: ReadonlyMap<number, CalendarDay[]>, only: number | null): Array<{ date: string; free: number }> {
  const ids = only == null ? [...byVariant.keys()] : [only];
  return days.map((date) => ({
    date,
    free: ids.reduce((sum, id) => sum + n((byVariant.get(id) || []).find((d) => d.date === date)?.available), 0),
  }));
}

/** The branch the calendar opens on: a branch role's own; else the default open branch, else the first open one. */
export function calendarOutletId(
  outlets: Array<{ id: number; isDefault?: boolean | null; isActive?: boolean | null }>,
  own: number | null | undefined
): number | null {
  if (own) return own;
  const open = outlets.filter((o) => o.isActive !== false);
  return (open.find((o) => o.isDefault) ?? open[0] ?? outlets[0])?.id ?? null;
}
