/**
 * #1763 Pure rules of an OUTLET_ADMIN's outlet grant (apps/api/lib/outlet-grants.ts, user-scope.ts).
 */
import { grantOf, planGrantChange, scopeWithGrant, withManagedOutletIds, afterUpdate } from '../apps/api/lib/outlet-grants';
import { actorOutletIds, canAccessUser, isAllowedPlacement } from '../apps/api/lib/user-scope';

const store = (extras: Record<number, number[]>) => ({
  extraOutletIds: jest.fn(async (ids: number[]) => new Map(ids.filter((id) => extras[id]).map((id) => [id, extras[id]]))),
  replaceExtraOutlets: jest.fn(async () => undefined),
});
const OUTLETS: Record<number, number> = { 1: 2, 3: 2, 5: 2, 7: 99 };
const base = {
  actorRole: 'MERCHANT',
  finalRole: 'OUTLET_ADMIN',
  finalMerchantId: 2,
  finalOutletId: 1,
  currentRole: 'OUTLET_ADMIN',
  outletMerchant: (id: number) => OUTLETS[id],
};

describe('grantOf', () => {
  it('is the home outlet plus extras, unique and sorted', () => {
    expect(grantOf(3, [5, 1, 3])).toEqual([1, 3, 5]);
    expect(grantOf(1)).toEqual([1]);
    expect(grantOf(null)).toEqual([]);
  });
});

describe('planGrantChange', () => {
  it('leaves stored outlets alone when nothing is sent', () => {
    expect(planGrantChange({ ...base, requested: undefined })).toEqual({ ok: true, extras: null });
  });

  it('clears them when the user changes role (admin <-> staff) or merchant', () => {
    expect(planGrantChange({ ...base, requested: undefined, finalRole: 'OUTLET_STAFF' })).toEqual({ ok: true, extras: [] });
    expect(planGrantChange({ ...base, requested: undefined, merchantChanged: true })).toEqual({ ok: true, extras: [] });
  });

  it('stores the list minus the home outlet', () => {
    expect(planGrantChange({ ...base, requested: [5, 1, 3, 3] })).toEqual({ ok: true, extras: [3, 5] });
    expect(planGrantChange({ ...base, requested: [1] })).toEqual({ ok: true, extras: [] });
  });

  it('refuses an outlet admin or outlet staff as grantor', () => {
    for (const actorRole of ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY']) {
      expect(planGrantChange({ ...base, actorRole, requested: [1] })).toEqual({ ok: false, status: 403, code: 'FORBIDDEN' });
    }
  });

  it('accepts ADMIN and OPS as grantors', () => {
    expect(planGrantChange({ ...base, actorRole: 'ADMIN', requested: [1, 3] }).ok).toBe(true);
    expect(planGrantChange({ ...base, actorRole: 'OPS', requested: [1, 3] }).ok).toBe(true);
  });

  it('refuses bad lists', () => {
    const bad = { ok: false, status: 400, code: 'MANAGED_OUTLETS_INVALID' };
    expect(planGrantChange({ ...base, requested: [3] })).toEqual(bad); // home missing
    expect(planGrantChange({ ...base, requested: [1, 7] })).toEqual(bad); // other merchant
    expect(planGrantChange({ ...base, requested: [1, 404] })).toEqual(bad); // no such outlet
    expect(planGrantChange({ ...base, requested: [] })).toEqual(bad);
    expect(planGrantChange({ ...base, requested: 'x' })).toEqual(bad);
    expect(planGrantChange({ ...base, requested: Array.from({ length: 51 }, (_, i) => i + 1) })).toEqual(bad);
    expect(planGrantChange({ ...base, requested: [1], finalRole: 'MERCHANT' })).toEqual(bad); // a role with no grant
    expect(planGrantChange({ ...base, requested: [1], finalRole: 'OUTLET_STAFF' })).toEqual({ ok: true, extras: [] }); // #1829 staff have one
    expect(planGrantChange({ ...base, requested: [1], finalOutletId: null })).toEqual(bad);
  });
});

describe('afterUpdate', () => {
  it('takes each value from the update when present, else from the user', () => {
    const existing = { role: 'OUTLET_ADMIN', merchantId: 2, outletId: 1 };
    expect(afterUpdate(existing, {})).toEqual({ role: 'OUTLET_ADMIN', merchantId: 2, outletId: 1 });
    expect(afterUpdate(existing, { outletId: 3, role: 'OUTLET_STAFF' })).toEqual({ role: 'OUTLET_STAFF', merchantId: 2, outletId: 3 });
    expect(afterUpdate(existing, { merchantId: null, outletId: null })).toEqual({ role: 'OUTLET_ADMIN', merchantId: null, outletId: null });
  });
});

describe('scopeWithGrant and user-scope checks', () => {
  const admin = { id: 13, role: 'OUTLET_ADMIN' };
  const staff = { id: 11, role: 'OUTLET_STAFF' };

  it('adds the grant to an outlet admin scope, read from the store', async () => {
    const s = store({ 13: [3] });
    const scope = await scopeWithGrant(admin, { merchantId: 2, outletId: 1 }, s);
    expect(scope.managedOutletIds).toEqual([1, 3]);
    expect(s.extraOutletIds).toHaveBeenCalledWith([13]);
  });

  it('leaves other callers untouched and does not read the store', async () => {
    const s = store({ 11: [3] });
    const scope = await scopeWithGrant(staff, { merchantId: 2, outletId: 1 }, s);
    expect(scope).toEqual({ merchantId: 2, outletId: 1 });
    expect(s.extraOutletIds).not.toHaveBeenCalled();
  });

  it('an outlet admin reaches users and places them on every granted outlet only', async () => {
    const scope = { merchantId: 2, outletId: 1, managedOutletIds: [1, 3] };
    expect(actorOutletIds(admin, scope)).toEqual([1, 3]);
    expect(canAccessUser(admin, scope, { merchantId: 2, outletId: 3 })).toBe(true);
    expect(canAccessUser(admin, scope, { merchantId: 2, outletId: 5 })).toBe(false);
    const find = async (id: number) => (OUTLETS[id] ? { merchantId: OUTLETS[id] } : null);
    expect(await isAllowedPlacement(admin, scope, { outletId: 3 }, find)).toBe(true);
    expect(await isAllowedPlacement(admin, scope, { outletId: 5 }, find)).toBe(false);
  });

  it('outlet staff ignore a grant list', () => {
    const scope = { merchantId: 2, outletId: 1, managedOutletIds: [1, 3] };
    expect(actorOutletIds(staff, scope)).toEqual([1]);
    expect(canAccessUser(staff, scope, { merchantId: 2, outletId: 3 })).toBe(false);
  });

  it('without a grant an outlet admin keeps its single outlet', () => {
    expect(actorOutletIds(admin, { merchantId: 2, outletId: 1 })).toEqual([1]);
    expect(canAccessUser(admin, { merchantId: 2, outletId: 1 }, { merchantId: 2, outletId: 3 })).toBe(false);
  });
});

describe('withManagedOutletIds', () => {
  it('adds managedOutletIds to outlet admins, staff and kho users (#1829), nobody else', async () => {
    const rows = await withManagedOutletIds(
      [
        { id: 13, role: 'OUTLET_ADMIN', outletId: 1 },
        { id: 14, role: 'OUTLET_ADMIN', outlet: { id: 5 } },
        { id: 11, role: 'OUTLET_STAFF', outletId: 1 },
        { id: 12, role: 'MERCHANT', outletId: null },
      ],
      store({ 13: [3], 11: [5] })
    );
    expect(rows[0].managedOutletIds).toEqual([1, 3]);
    expect(rows[1].managedOutletIds).toEqual([5]);
    expect(rows[2].managedOutletIds).toEqual([1, 5]);
    expect(rows[3]).not.toHaveProperty('managedOutletIds');
  });

  it('does not read the store when nobody with a grant is in the list', async () => {
    const s = store({});
    await withManagedOutletIds([{ id: 12, role: 'MERCHANT', outletId: null }], s);
    expect(s.extraOutletIds).not.toHaveBeenCalled();
  });
});
