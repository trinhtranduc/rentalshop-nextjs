/**
 * #1643 — pure rules of the public shop page for branches: which branch is shown, whether the picker appears,
 * (#1722: no Zalo button is made from the phone any more). No `@rentalshop/*` runtime imports (only types) so tests run under both TZ.
 */
import type { OutletLink } from '@rentalshop/utils';

export interface PickerOutlet {
  id: number;
  name: string;
  address?: string | null;
  phone?: string | null;
  city?: string | null;
  links?: OutletLink[] | null;
  isDefault?: boolean | null;
}

/** `?outlet=3` → 3, anything else → null */
export function parseOutletParam(value: string | string[] | null | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw.trim())) return null;
  const id = Number(raw.trim());
  return id > 0 ? id : null;
}

/** The branch the page shows: the asked one if the shop has it, else the main branch, else the first. */
export function pickOutlet<T extends PickerOutlet>(outlets: T[], wantedId: number | null): T | undefined {
  if (outlets.length === 0) return undefined;
  return (
    (wantedId != null ? outlets.find((o) => o.id === wantedId) : undefined) ??
    outlets.find((o) => o.isDefault === true) ??
    outlets[0]
  );
}

/** Branches in the order of the picker: the main branch first, the rest as the API listed them. */
export function orderOutlets<T extends PickerOutlet>(outlets: T[]): T[] {
  return [...outlets].sort((a, b) => Number(b.isDefault === true) - Number(a.isDefault === true));
}

/**
 * #1833 One branch for the whole public page: the product list, the product sheet and the cart all follow the page's branch
 * (the header). The booking panel and the sheet offer a branch only when the page's own branch does not take online
 * requests (`pageOutletId` null): then they list the branches that do (even one, so nobody is moved unseen) and picking
 * one switches the page. `acceptingCount` = branches that take requests.
 */
export function showsBranchChoice(pageOutletId: number | null | undefined, acceptingCount: number): boolean {
  return acceptingCount > 0 && pageOutletId == null;
}

/** The picker appears from 2 branches (the API sends only active ones) */
export const showsOutletPicker = (outlets: PickerOutlet[]): boolean => outlets.length >= 2;

/**
 * #1724 The branch whose products the page lists: the one the header shows, from 2 branches. One branch (or none):
 * null, no filter, the list as before.
 */
export function listOutletId<T extends PickerOutlet>(outlets: T[], wantedId: number | null): number | null {
  if (!showsOutletPicker(outlets)) return null;
  return pickOutlet(orderOutlets(outlets), wantedId)?.id ?? null;
}

/**
 * `/shop/products?x=1` + outlet 3 → `?x=1&outlet=3`; the main branch drops the parameter. #1724: another branch lists
 * other products, so the page number goes (back to page 1); category and search stay.
 */
export function outletSearch(currentSearch: string, outlet: { id: number; isDefault?: boolean | null }): string {
  const params = new URLSearchParams(currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch);
  params.delete('page');
  if (outlet.isDefault === true) params.delete('outlet');
  else params.set('outlet', String(outlet.id));
  const text = params.toString();
  return text ? `?${text}` : '';
}
