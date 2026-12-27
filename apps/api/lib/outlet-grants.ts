import { z } from 'zod';

/**
 * #1763 Outlet grants of an OUTLET_ADMIN (users only: create, edit, list; never orders or products).
 * Grant = the home `User.outletId` + the extra outlets stored in `UserOutletGrant`. No row = today's single outlet.
 * Only a MERCHANT of the same merchant or platform ADMIN / OPS sets it, with `managedOutletIds` (whole list) on a user
 * create or update. It is read apart from the shared zod schemas so it never reaches `db.users.create` / `update`.
 */

const OUTLET_ADMIN = 'OUTLET_ADMIN';
const GRANTORS = ['MERCHANT', 'ADMIN', 'OPS'];
/** #1829 Roles that carry a grant: an admin manages users in it, staff and kho users work in it */
const GRANT_ROLES = [OUTLET_ADMIN, 'OUTLET_STAFF', 'OUTLET_INVENTORY'];
const hasGrant = (role: string | null | undefined) => GRANT_ROLES.includes(upper(role));

export const MANAGED_OUTLETS_INVALID = 'MANAGED_OUTLETS_INVALID' as const;

/** Body field: 1–50 outlet ids */
export const managedOutletIdsSchema = z.array(z.coerce.number().int().positive()).min(1).max(50);

export interface GrantStore {
  extraOutletIds(userIds: number[]): Promise<Map<number, number[]>>;
  replaceExtraOutlets(userId: number, outletIds: number[]): Promise<void>;
}

const upper = (role?: string | null) => String(role ?? '').toUpperCase();

/** Home outlet + extras, unique and sorted; [] when there is neither */
export function grantOf(homeOutletId: number | null | undefined, extras: number[] = []): number[] {
  const ids = new Set<number>(extras.filter((id) => Number.isInteger(id) && id > 0));
  if (homeOutletId != null && Number.isInteger(homeOutletId) && homeOutletId > 0) ids.add(homeOutletId);
  return Array.from(ids).sort((a, b) => a - b);
}

/**
 * The caller's scope with its grant (`managedOutletIds`) when the caller is an OUTLET_ADMIN; other callers unchanged.
 * Read from the database on every request, so nothing in a token can widen it. #1831 An admin who picked another outlet
 * keeps the home outlet in the grant (`homeOutletId`).
 */
export async function scopeWithGrant<S extends { outletId?: number | null }>(
  actor: { id?: number | null; role: string; homeOutletId?: number | null },
  scope: S,
  store: GrantStore
): Promise<S & { managedOutletIds?: number[] }> {
  if (upper(actor.role) !== OUTLET_ADMIN || !actor.id) return scope;
  const extras = (await store.extraOutletIds([actor.id])).get(actor.id) ?? [];
  return { ...scope, managedOutletIds: grantOf(actor.homeOutletId ?? scope.outletId, extras) };
}

type UserLike = { id?: number | null; role?: string | null; outletId?: number | null; outlet?: { id?: number | null } | null };

/** OUTLET_ADMIN / OUTLET_STAFF / OUTLET_INVENTORY user objects get `managedOutletIds` (home included); others are returned as they are */
export async function withManagedOutletIds<T extends UserLike>(users: T[], store: GrantStore): Promise<Array<T & { managedOutletIds?: number[] }>> {
  const granted = users.filter((u) => u && hasGrant(u.role) && Number.isInteger(u.id));
  if (granted.length === 0) return users;
  const extras = await store.extraOutletIds(granted.map((u) => u.id as number));
  return users.map((u) =>
    u && hasGrant(u.role) && Number.isInteger(u.id)
      ? { ...u, managedOutletIds: grantOf(u.outletId ?? u.outlet?.id ?? null, extras.get(u.id as number) ?? []) }
      : u
  );
}

export async function withManagedOutletIdsOne<T extends UserLike>(user: T, store: GrantStore): Promise<T & { managedOutletIds?: number[] }> {
  if (!user) return user;
  const [out] = await withManagedOutletIds([user], store);
  return out;
}

export type GrantPlan =
  | { ok: true; extras: number[] | null }
  | { ok: false; status: 400 | 403; code: 'FORBIDDEN' | typeof MANAGED_OUTLETS_INVALID };

export interface GrantChangeInput {
  actorRole: string;
  /** `body.managedOutletIds`; undefined = not sent */
  requested: unknown;
  /** The user's role, merchant and home outlet after the request */
  finalRole: string | null | undefined;
  finalMerchantId: number | null | undefined;
  finalOutletId: number | null | undefined;
  /** The role before the request; null on create */
  currentRole: string | null;
  /** The request moves the user to another merchant */
  merchantChanged?: boolean;
  /** Merchant of each requested outlet (undefined = no such outlet) */
  outletMerchant: (outletId: number) => number | null | undefined;
}

/**
 * What a create or update does to the stored extra outlets: `extras: null` = leave them, a list = store exactly it.
 * - sent by an OUTLET_ADMIN (or any caller that is not MERCHANT / ADMIN / OPS) → 403 FORBIDDEN;
 * - sent for a user who is not OUTLET_ADMIN / OUTLET_STAFF / OUTLET_INVENTORY after the request, an empty or bad list, the home outlet missing from it,
 *   or an outlet of another merchant → 400 MANAGED_OUTLETS_INVALID;
 * - not sent: kept, except that a user who changes role or merchant loses them (#1829: an admin's grant is for managing
 *   users, a staff user's is for working, so it does not carry over).
 */
export function planGrantChange(input: GrantChangeInput): GrantPlan {
  const finalRole = upper(input.finalRole);
  if (input.requested === undefined) {
    // A grant means something different for an admin (manage users) and for staff (work there): a role change drops it
    const had = hasGrant(input.currentRole);
    if (had && (finalRole !== upper(input.currentRole) || input.merchantChanged)) return { ok: true, extras: [] };
    return { ok: true, extras: null };
  }
  if (!GRANTORS.includes(upper(input.actorRole))) return { ok: false, status: 403, code: 'FORBIDDEN' };
  const parsed = managedOutletIdsSchema.safeParse(input.requested);
  const invalid = { ok: false as const, status: 400 as const, code: MANAGED_OUTLETS_INVALID as typeof MANAGED_OUTLETS_INVALID };
  if (!parsed.success || !hasGrant(finalRole)) return invalid;
  const list = Array.from(new Set(parsed.data));
  const home = input.finalOutletId ?? null;
  if (home == null || !list.includes(home)) return invalid;
  if (input.finalMerchantId == null) return invalid;
  if (list.some((id) => input.outletMerchant(id) !== input.finalMerchantId)) return invalid;
  return { ok: true, extras: list.filter((id) => id !== home).sort((a, b) => a - b) };
}

/** `planGrantChange` with the requested outlets looked up first (`findOutlet` as the user routes use it) */
export async function resolveGrantChange(
  input: Omit<GrantChangeInput, 'outletMerchant'>,
  findOutlet: (id: number) => Promise<{ merchantId: number } | null>
): Promise<GrantPlan> {
  const merchants = new Map<number, number | null>();
  if (input.requested !== undefined && GRANTORS.includes(upper(input.actorRole))) {
    const parsed = managedOutletIdsSchema.safeParse(input.requested);
    if (parsed.success) {
      for (const id of Array.from(new Set(parsed.data))) {
        const outlet = await findOutlet(id);
        merchants.set(id, outlet ? outlet.merchantId : null);
      }
    }
  }
  return planGrantChange({ ...input, outletMerchant: (id) => merchants.get(id) });
}

/** Role, merchant and home outlet a user has once `updateData` (normalised by `applyUserAccessChange`) is saved */
export function afterUpdate(
  existing: { role?: string | null; merchantId?: number | null; outletId?: number | null },
  updateData: { role?: string | null; merchantId?: number | null; outletId?: number | null }
): { role: string | null; merchantId: number | null; outletId: number | null } {
  return {
    role: updateData.role ?? existing.role ?? null,
    merchantId: updateData.merchantId !== undefined ? updateData.merchantId ?? null : existing.merchantId ?? null,
    outletId: updateData.outletId !== undefined ? updateData.outletId ?? null : existing.outletId ?? null,
  };
}

/**
 * An OUTLET_ADMIN's update never moves a user to another outlet (#1763). Before the grant it could only send its own
 * outlet for users of that outlet, so nothing moved; installed Android builds still send the caller's own `outletId` on
 * every edit and lock (SettingsScreens.kt:326 on main-real), which would now pull a granted outlet's staff to the home
 * outlet. Call after the placement check: an outlet outside the grant is still refused.
 */
export function keepOutletOnUpdate(actorRole: string, updateData: { outletId?: unknown }): void {
  if (upper(actorRole) === OUTLET_ADMIN) delete updateData.outletId;
}
