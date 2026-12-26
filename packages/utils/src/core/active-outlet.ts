/**
 * #1829 The outlet a staff / kho / branch-admin user picked on the web, sent as `X-Active-Outlet-Id` on every API call.
 * Kept in localStorage with the user it belongs to, so another account on the same browser never sends it.
 * The server decides: an outlet the merchant did not grant answers 403 OUTLET_OUTSIDE_GRANT (the fetch wrapper then forgets the choice).
 */

export const ACTIVE_OUTLET_STORAGE_KEY = 'anyrent.activeOutlet';
export const ACTIVE_OUTLET_HEADER = 'X-Active-Outlet-Id';
export const OUTLET_OUTSIDE_GRANT_CODE = 'OUTLET_OUTSIDE_GRANT';
export const ACTIVE_OUTLET_EVENT = 'active-outlet-change';

const WORKING_ROLES = ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY'];

export interface StoredActiveOutlet {
  userId: number;
  outletId: number;
}

type UserLike = { id?: number | null; role?: string | null; outletId?: number | null } | null | undefined;

export const isWorkingRole = (role: string | null | undefined): boolean => WORKING_ROLES.includes(String(role ?? '').toUpperCase());

/** The saved choice, or null when the text is missing or not `{ userId, outletId }` of positive integers */
export function parseActiveOutlet(text: string | null | undefined): StoredActiveOutlet | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as Partial<StoredActiveOutlet> | null;
    const userId = Number(raw?.userId);
    const outletId = Number(raw?.outletId);
    return Number.isInteger(userId) && userId > 0 && Number.isInteger(outletId) && outletId > 0 ? { userId, outletId } : null;
  } catch {
    return null;
  }
}

/**
 * The outlet to work in: the saved choice when it is this user's, this user is staff / kho, and it is not the home outlet.
 * null = no choice (the home outlet).
 */
export function activeOutletOf(user: UserLike, stored: StoredActiveOutlet | null): number | null {
  if (!user || !stored || !isWorkingRole(user.role)) return null;
  if (stored.userId !== user.id) return null;
  if (stored.outletId === (user.outletId ?? null)) return null;
  return stored.outletId;
}

/**
 * #1831 The outlet the user's screens work in: the picked outlet, else the stored (home) outlet. The create-order, availability
 * and calendar pages send this outlet; the API refuses an order whose outlet is not the one the request runs in.
 */
export function workingOutletId(user: UserLike, stored: StoredActiveOutlet | null): number | null {
  return activeOutletOf(user, stored) ?? user?.outletId ?? null;
}

/**
 * The user as the screens should see it: with a picked branch, `outletId` is that branch and `outlet` (the stored one) is
 * dropped. Screens that filter by `user.outletId` (stock table, product form, import, attendance) read this, so they work in
 * the same branch the API does. No choice, the home branch, owner / admin roles: the same object.
 */
export function asWorkingUser<U extends { id?: number | null; role?: string | null; outletId?: number | null } | null | undefined>(
  user: U,
  stored: StoredActiveOutlet | null
): U {
  if (!user) return user;
  const picked = activeOutletOf(user, stored);
  if (picked == null || picked === user.outletId) return user;
  return { ...user, outletId: picked, outlet: undefined } as U;
}

/** Header entry to spread into request headers; `{}` when there is no choice */
export function activeOutletHeaderFor(user: UserLike, stored: StoredActiveOutlet | null): Record<string, string> {
  const id = activeOutletOf(user, stored);
  return id ? { [ACTIVE_OUTLET_HEADER]: String(id) } : {};
}

/** Outlets a staff / kho user may pick: the ones the profile lists (home included); fewer than two = no switcher */
export function pickableOutlets<T extends { id: number }>(outlets: T[] | null | undefined): T[] {
  return Array.isArray(outlets) && outlets.length >= 2 ? outlets : [];
}

/** The outlet selected in the switcher: the saved choice when it is in the list, else the home outlet */
export function selectedOutletId(outlets: Array<{ id: number }>, homeId: number | null | undefined, stored: StoredActiveOutlet | null, userId: number | null | undefined): number | null {
  if (stored && stored.userId === userId && outlets.some((o) => o.id === stored.outletId)) return stored.outletId;
  return homeId ?? outlets[0]?.id ?? null;
}

// --- browser storage (thin; the rules above are tested) ---------------------------------------------------------------

export function readActiveOutlet(): StoredActiveOutlet | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseActiveOutlet(window.localStorage.getItem(ACTIVE_OUTLET_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveActiveOutlet(userId: number, outletId: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_OUTLET_STORAGE_KEY, JSON.stringify({ userId, outletId }));
    window.dispatchEvent(new Event(ACTIVE_OUTLET_EVENT));
  } catch {
    // private window or full storage: the choice is not kept
  }
}

export function clearActiveOutlet(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACTIVE_OUTLET_STORAGE_KEY);
    window.dispatchEvent(new Event(ACTIVE_OUTLET_EVENT));
  } catch {
    // nothing to clear
  }
}
