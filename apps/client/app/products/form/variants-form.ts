/**
 * #1305 child products (loại) in the product form. Pure logic, no @rentalshop/* import, so it is unit-tested in
 * tests/web-products-variants.test.ts. The form keeps a list of loại drafts next to the usual FormState; what is
 * saved is the difference between the drafts as loaded and as edited (`diffVariants`).
 *
 * API calls (spec rules 21, 22, 24):
 * - create a main product: POST /api/products with `variants`;
 * - a plain product gets its first loại: PUT as today, then POST /api/products/{id}/variants { variantName, variants };
 * - more loại for a main product: POST /api/products/{id}/variants { variants };
 * - one loại's own data (stock, barcode, "Giá riêng"): PUT /api/products/{id}; its name does not change (the API ignores it);
 * - delete one loại: DELETE /api/products/{id}; rename the main product: PUT /api/product-groups/{groupId} { name }.
 */
import { buildPayload, type FormState } from './form-model';

export const MAX_VARIANTS = 50;
export const MAX_VARIANT_NAME = 40;

export interface VariantDraft {
  /** client key (stable while editing) */
  key: string;
  /** saved loại id; null = not saved yet */
  id: number | null;
  name: string;
  barcode: string;
  /** one row per outlet of the shop */
  stock: Array<{ outletId: number; stock: number }>;
  /** units on rent, read only (saved loại) */
  renting: number;
  /** "Giá riêng cho loại này" */
  ownPrice: boolean;
  /** the own price (per rental, or per day when the product's default is "Theo mỗi ngày"); null = empty box */
  price: number | null;
  /** the plain product that becomes the first loại: keeps its id, stock, barcode and orders ("Loại đầu tiên = sản phẩm đang có") */
  existing?: boolean;
}

export type VariantErrorCode = 'nameRequired' | 'nameTooLong' | 'nameDuplicate' | 'priceNegative';

let counter = 0;
const nextKey = () => `v${++counter}`;

export function newDraft(outletIds: number[], init: Partial<VariantDraft> = {}): VariantDraft {
  return {
    key: nextKey(),
    id: null,
    name: '',
    barcode: '',
    stock: outletIds.map((outletId) => ({ outletId, stock: 0 })),
    renting: 0,
    ownPrice: false,
    price: null,
    ...init,
  };
}

const num = (n: unknown): number => {
  const v = typeof n === 'string' ? Number(n) : (n as number);
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};

export const draftTotal = (d: Pick<VariantDraft, 'stock'>): number => d.stock.reduce((sum, r) => sum + Math.max(0, num(r.stock)), 0);

/** Main quantity = the sum of the loại (spec rule 7). */
export const variantsTotal = (drafts: VariantDraft[]): number => drafts.reduce((sum, d) => sum + draftTotal(d), 0);

/** The loại added up per outlet: what the main product shows on its own branch rows. */
export function outletSums(drafts: VariantDraft[], outletIds: number[]): Array<{ outletId: number; stock: number }> {
  return outletIds.map((outletId) => ({
    outletId,
    stock: drafts.reduce((sum, d) => sum + Math.max(0, num(d.stock.find((r) => r.outletId === outletId)?.stock)), 0),
  }));
}

/** The form's quantity fields follow the loại (the main quantity is locked and equals the sum). */
export function syncMainStock(form: FormState, drafts: VariantDraft[]): FormState {
  if (drafts.length === 0) return form;
  const outletStock = outletSums(drafts, form.outletStock.map((r) => r.outletId));
  return { ...form, outletStock, totalStock: variantsTotal(drafts) };
}

/**
 * "+ Thêm loại" on a product without loại: the product itself becomes the first loại (it keeps the quantity and the
 * code of the form; the owner names it) and an empty second one is added. Later clicks add one empty loại.
 */
export function addVariant(drafts: VariantDraft[], form: FormState): VariantDraft[] {
  const outletIds = form.outletStock.map((r) => r.outletId);
  if (drafts.length >= MAX_VARIANTS) return drafts;
  if (drafts.length === 0) {
    const first = newDraft(outletIds, {
      existing: true,
      barcode: form.barcode,
      stock: form.outletStock.map((r) => ({ outletId: r.outletId, stock: r.stock })),
    });
    return [first, newDraft(outletIds)];
  }
  return [...drafts, newDraft(outletIds)];
}

/** The note "Loại đầu tiên = sản phẩm đang có" shows on the first loại while it is the plain product that carries a quantity. */
export function showsFirstNote(drafts: VariantDraft[]): boolean {
  return drafts.length > 0 && drafts[0].existing === true && drafts[0].id === null;
}

/**
 * ✕ on an unsaved loại. When only the product itself is left the form goes back to a plain product: its quantity and
 * code come back to the main fields. Returns the drafts and the form (unchanged unless it collapsed).
 */
export function removeUnsaved(drafts: VariantDraft[], key: string, form: FormState): { drafts: VariantDraft[]; form: FormState } {
  const rest = drafts.filter((d) => d.key !== key);
  const onlyThePlainProduct = rest.length === 1 && rest[0].existing === true && rest[0].id === null;
  if (!onlyThePlainProduct) return { drafts: rest, form };
  const back = rest[0];
  return { drafts: [], form: { ...form, barcode: back.barcode, outletStock: back.stock.map((r) => ({ ...r })), totalStock: draftTotal(back) } };
}

export function validateVariants(drafts: VariantDraft[]): Record<string, VariantErrorCode> {
  const errors: Record<string, VariantErrorCode> = {};
  const seen = new Set<string>();
  for (const d of drafts) {
    const name = d.name.trim();
    if (!name) errors[d.key] = 'nameRequired';
    else if (name.length > MAX_VARIANT_NAME) errors[d.key] = 'nameTooLong';
    else if (seen.has(name.toLowerCase())) errors[d.key] = 'nameDuplicate';
    else if (d.ownPrice && d.price != null && d.price < 0) errors[d.key] = 'priceNegative';
    seen.add(name.toLowerCase());
  }
  return errors;
}

/** Stock rows as sent: a branch role sends its own outlet only (same rule as the product form, #825). */
function stockRows(d: VariantDraft, branchOutletId?: number, ticks?: Record<number, boolean>) {
  return d.stock
    .filter((r) => branchOutletId == null || r.outletId === branchOutletId)
    .map((r) => ({ outletId: r.outletId, stock: Math.max(0, num(r.stock)), ...(ticks ? { isListed: ticks[r.outletId] === true } : {}) }));
}

export interface VariantPayloadOptions {
  canEditPricing: boolean;
  branchOutletId?: number;
  /** a new main product with several branches carries the "Hiện ở chi nhánh" ticks */
  ticks?: Record<number, boolean>;
}

/** One loại as POST /api/products (`variants`) and POST /api/products/{id}/variants take it. */
export function variantInput(d: VariantDraft, opts: VariantPayloadOptions): Record<string, unknown> {
  return {
    variantName: d.name.trim(),
    ...(d.barcode.trim() ? { barcode: d.barcode.trim() } : {}),
    // prices only with price rights (OUTLET_STAFF never sends one, rule 25)
    ...(opts.canEditPricing && d.ownPrice && d.price != null ? { ownPrice: true, rentPrice: d.price } : {}),
    outletStock: stockRows(d, opts.branchOutletId, opts.ticks),
  };
}

/** `variants` of the create body (every loại is new; the first one may carry the quantity typed before the first "+ Thêm loại"). */
export function createVariants(drafts: VariantDraft[], opts: VariantPayloadOptions): Array<Record<string, unknown>> {
  return drafts.map((d) => variantInput(d, opts));
}

export interface VariantUpdate {
  id: number;
  /** body of PUT /api/products/{id} for this loại's own data */
  body: Record<string, unknown>;
}

export interface VariantsDiff {
  updates: VariantUpdate[];
  /** loại to add with POST /api/products/{id}/variants */
  adds: Array<Record<string, unknown>>;
  /** saved loại removed in the form: DELETE /api/products/{id} */
  removes: number[];
}

const sameStock = (a: VariantDraft, b: VariantDraft) =>
  a.stock.length === b.stock.length && a.stock.every((r, i) => r.outletId === b.stock[i].outletId && num(r.stock) === num(b.stock[i].stock));

export interface DiffOptions extends VariantPayloadOptions {
  /** OUTLET_STAFF / a branch that does not hold the product: only the stock may change */
  stockOnly?: boolean;
  /** "Theo mỗi ngày" is the default: an own price is then a per-day price */
  ownPriceMode?: 'FIXED' | 'DAILY';
}

/**
 * What to send after an edit. `saved` = the loại as loaded (all have an id), `current` = the form's loại.
 * A loại is only written when something of it changed. The first loại of a plain product (`existing`) is not in `saved`:
 * the caller sends `variantName` with the add call, so it is returned in `adds` first, flagged by `convert`.
 */
export function diffVariants(saved: VariantDraft[], current: VariantDraft[], opts: DiffOptions): VariantsDiff {
  const out: VariantsDiff = { updates: [], adds: [], removes: [] };
  const byId = new Map(saved.filter((s) => s.id != null).map((s) => [s.id as number, s]));
  const keptIds = new Set<number>();
  for (const d of current) {
    if (d.id == null) {
      // the plain product itself is not an "add": it is the product the add call is made on
      if (!d.existing && !opts.stockOnly) out.adds.push(variantInput(d, opts));
      continue;
    }
    keptIds.add(d.id);
    const before = byId.get(d.id);
    if (!before) continue;
    const body: Record<string, unknown> = {};
    if (!sameStock(before, d)) {
      body.outletStock = stockRows(d, opts.branchOutletId);
      body.totalStock = draftTotal(d);
    }
    if (!opts.stockOnly) {
      if (before.barcode.trim() !== d.barcode.trim() && d.barcode.trim()) body.barcode = d.barcode.trim();
      if (opts.canEditPricing) {
        if (d.ownPrice && (!before.ownPrice || before.price !== d.price) && d.price != null) {
          const type = opts.ownPriceMode === 'DAILY' ? 'DAILY' : 'FIXED';
          Object.assign(body, {
            ownPrice: true,
            rentPrice: d.price,
            pricingOptions: [{ type, price: d.price, isDefault: true }],
            pricingSchemaVersion: 2,
          });
        } else if (!d.ownPrice && before.ownPrice) {
          body.ownPrice = false;
        }
      }
    }
    if (Object.keys(body).length > 0) out.updates.push({ id: d.id, body: { id: d.id, ...body } });
  }
  if (!opts.stockOnly) for (const s of saved) if (s.id != null && !keptIds.has(s.id)) out.removes.push(s.id);
  return out;
}

/** Group-wide price edit: the saved loại that follow the shared price (no "Giá riêng"). */
export function sharedPriceTargets(current: VariantDraft[]): number[] {
  return current.filter((d) => d.id != null && !d.ownPrice).map((d) => d.id as number);
}

/** A saved loại as a draft (GET /api/product-groups/{id}). */
export interface GroupVariantSource {
  id: number;
  variantName?: string | null;
  barcode?: string | null;
  ownPrice?: boolean | null;
  rentPrice?: number | null;
  outletStock?: Array<{ outletId?: number | null; stock?: number | null; renting?: number | null }> | null;
}

export function draftsFromGroup(variants: GroupVariantSource[], outletIds: number[]): VariantDraft[] {
  return variants.map((v) => {
    const rows = v.outletStock || [];
    return {
      key: nextKey(),
      id: v.id,
      name: (v.variantName || '').trim(),
      barcode: (v.barcode || '').trim(),
      stock: outletIds.map((outletId) => ({ outletId, stock: Math.max(0, num(rows.find((r) => r.outletId === outletId)?.stock)) })),
      renting: rows.reduce((sum, r) => sum + Math.max(0, num(r.renting)), 0),
      ownPrice: v.ownPrice === true,
      price: v.ownPrice === true ? num(v.rentPrice) : null,
    };
  });
}

export const cloneDrafts = (list: VariantDraft[]): VariantDraft[] => list.map((d) => ({ ...d, stock: d.stock.map((r) => ({ ...r })) }));

const PRICE_KEYS = ['salePrice', 'rentPrice', 'pricingOptions', 'pricingSchemaVersion', 'costPrice'] as const;

/**
 * The shared price as PUT /api/products/{id} takes it (a loại without "Giá riêng"). Written to every such loại, one call
 * each, so a day-block table travels with it (PUT /api/product-groups/{id} knows only per-rental and per-day prices).
 */
export function variantsPriceBody(form: FormState): Record<string, unknown> {
  const all = buildPayload(form, { canEditPricing: true, productId: 0 });
  return Object.fromEntries(PRICE_KEYS.filter((k) => k in all).map((k) => [k, all[k]]));
}

/** Changes when the shared price (any kind, sale, cost, day table) changes. */
export const priceKey = (form: FormState): string => JSON.stringify(variantsPriceBody(form));
