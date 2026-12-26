/**
 * #1829 The outlet an OUTLET_ADMIN / OUTLET_STAFF / OUTLET_INVENTORY request runs in.
 * The web sends `X-Active-Outlet-Id` with the outlet the user picked (#1831: an OUTLET_ADMIN too). It counts only when the outlet is the user's home
 * outlet or one the merchant granted (`UserOutletGrant`, read from the database on every request, never from the token).
 * Other roles ignore the header. Installed apps send nothing, so they stay on the home outlet.
 */

export const OUTLET_OUTSIDE_GRANT = 'OUTLET_OUTSIDE_GRANT' as const;
export const ACTIVE_OUTLET_HEADER = 'x-active-outlet-id';

const WORKING_ROLES = ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY'];

export type ActiveOutlet =
  | { ok: true; outletId: number | undefined }
  | { ok: false; code: typeof OUTLET_OUTSIDE_GRANT };

export interface ActiveOutletInput {
  role: string | null | undefined;
  homeOutletId: number | null | undefined;
  /** Raw header value; null / undefined / '' = no choice */
  header: string | null | undefined;
  /** Extra outlets stored for the user; called only when the header names an outlet other than home */
  extraOutletIds: () => Promise<number[]>;
}

export async function resolveActiveOutlet(input: ActiveOutletInput): Promise<ActiveOutlet> {
  const home = input.homeOutletId ?? undefined;
  const raw = (input.header ?? '').trim();
  if (!WORKING_ROLES.includes(String(input.role ?? '').toUpperCase()) || raw === '') return { ok: true, outletId: home };
  if (!/^[1-9][0-9]*$/.test(raw)) return { ok: false, code: OUTLET_OUTSIDE_GRANT };
  const wanted = Number(raw);
  if (!Number.isSafeInteger(wanted)) return { ok: false, code: OUTLET_OUTSIDE_GRANT };
  if (wanted === home) return { ok: true, outletId: home };
  if (home === undefined) return { ok: false, code: OUTLET_OUTSIDE_GRANT };
  const extras = await input.extraOutletIds();
  return extras.includes(wanted) ? { ok: true, outletId: wanted } : { ok: false, code: OUTLET_OUTSIDE_GRANT };
}
