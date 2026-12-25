/**
 * #1831 An OUTLET_ADMIN with granted outlets works in the outlet they pick, like staff (#1829), and keeps managing users
 * in every outlet of the grant, home included.
 */
import { resolveActiveOutlet, OUTLET_OUTSIDE_GRANT } from '../packages/auth/src/active-outlet';
import { scopeWithGrant } from '../apps/api/lib/outlet-grants';
import { activeOutletHeaderFor, activeOutletOf, isWorkingRole } from '../packages/utils/src/core/active-outlet';

const lookup = (extras: number[]) => jest.fn(async () => extras);
const store = (map: Record<number, number[]>) => ({
  extraOutletIds: async (ids: number[]) => new Map(ids.map((id) => [id, map[id] ?? []] as [number, number[]])),
  replaceExtraOutlets: async () => undefined,
});

describe('resolveActiveOutlet for OUTLET_ADMIN', () => {
  it('moves the admin to a granted outlet', async () => {
    const r = await resolveActiveOutlet({ role: 'OUTLET_ADMIN', homeOutletId: 1, header: '3', extraOutletIds: lookup([3, 5]) });
    expect(r).toEqual({ ok: true, outletId: 3 });
  });

  it('refuses an outlet outside the grant', async () => {
    const r = await resolveActiveOutlet({ role: 'OUTLET_ADMIN', homeOutletId: 1, header: '9', extraOutletIds: lookup([3]) });
    expect(r).toEqual({ ok: false, code: OUTLET_OUTSIDE_GRANT });
  });

  it('keeps the home outlet without a header, and still ignores the header for the owner and platform roles', async () => {
    const extras = lookup([3]);
    expect(await resolveActiveOutlet({ role: 'OUTLET_ADMIN', homeOutletId: 1, header: null, extraOutletIds: extras })).toEqual({ ok: true, outletId: 1 });
    for (const role of ['MERCHANT', 'ADMIN', 'OPS']) {
      expect(await resolveActiveOutlet({ role, homeOutletId: 1, header: '3', extraOutletIds: extras })).toEqual({ ok: true, outletId: 1 });
    }
    expect(extras).not.toHaveBeenCalled();
  });
});

describe('scopeWithGrant when the admin picked another outlet', () => {
  it('still lists the home outlet with the extras', async () => {
    const scope = await scopeWithGrant({ id: 7, role: 'OUTLET_ADMIN', homeOutletId: 1 }, { outletId: 3 }, store({ 7: [3, 5] }));
    expect(scope.managedOutletIds).toEqual([1, 3, 5]);
  });

  it('is as before when no outlet was picked', async () => {
    const scope = await scopeWithGrant({ id: 7, role: 'OUTLET_ADMIN' }, { outletId: 1 }, store({ 7: [3] }));
    expect(scope.managedOutletIds).toEqual([1, 3]);
  });
});

describe('web choice for OUTLET_ADMIN', () => {
  const admin = { id: 7, role: 'OUTLET_ADMIN', outletId: 1 };

  it('is a working role', () => {
    expect(isWorkingRole('OUTLET_ADMIN')).toBe(true);
    expect(isWorkingRole('MERCHANT')).toBe(false);
  });

  it('sends the saved outlet of the admin when it is not home', () => {
    expect(activeOutletOf(admin, { userId: 7, outletId: 3 })).toBe(3);
    expect(activeOutletHeaderFor(admin, { userId: 7, outletId: 3 })).toEqual({ 'X-Active-Outlet-Id': '3' });
    expect(activeOutletHeaderFor(admin, { userId: 7, outletId: 1 })).toEqual({});
  });
});
