/**
 * #1829 Staff and kho users work in the outlets the merchant grants.
 * Pure rules: packages/auth/src/active-outlet.ts (which outlet a request runs in), apps/api/lib/outlet-grants.ts
 * (who may store a grant for OUTLET_STAFF / OUTLET_INVENTORY).
 */
import { resolveActiveOutlet, OUTLET_OUTSIDE_GRANT } from '../packages/auth/src/active-outlet';
import { planGrantChange, scopeWithGrant, withManagedOutletIds } from '../apps/api/lib/outlet-grants';

const lookup = (extras: number[]) => jest.fn(async () => extras);

describe('resolveActiveOutlet', () => {
  it('keeps the home outlet when no header is sent, without reading the grant', async () => {
    const extras = lookup([3]);
    const r = await resolveActiveOutlet({ role: 'OUTLET_STAFF', homeOutletId: 1, header: null, extraOutletIds: extras });
    expect(r).toEqual({ ok: true, outletId: 1 });
    expect(extras).not.toHaveBeenCalled();
  });

  it('treats an empty header, or the home outlet, as no choice', async () => {
    const extras = lookup([3]);
    expect(await resolveActiveOutlet({ role: 'OUTLET_STAFF', homeOutletId: 1, header: '', extraOutletIds: extras })).toEqual({ ok: true, outletId: 1 });
    expect(await resolveActiveOutlet({ role: 'OUTLET_STAFF', homeOutletId: 1, header: '1', extraOutletIds: extras })).toEqual({ ok: true, outletId: 1 });
    expect(extras).not.toHaveBeenCalled();
  });

  it('moves a staff user to a granted outlet', async () => {
    const r = await resolveActiveOutlet({ role: 'OUTLET_STAFF', homeOutletId: 1, header: '3', extraOutletIds: lookup([3, 5]) });
    expect(r).toEqual({ ok: true, outletId: 3 });
  });

  it('does the same for OUTLET_INVENTORY', async () => {
    const r = await resolveActiveOutlet({ role: 'OUTLET_INVENTORY', homeOutletId: 1, header: '5', extraOutletIds: lookup([3, 5]) });
    expect(r).toEqual({ ok: true, outletId: 5 });
  });

  it('refuses an outlet outside the grant', async () => {
    const r = await resolveActiveOutlet({ role: 'OUTLET_STAFF', homeOutletId: 1, header: '9', extraOutletIds: lookup([3]) });
    expect(r).toEqual({ ok: false, code: OUTLET_OUTSIDE_GRANT });
  });

  it('refuses a header that is not an outlet id', async () => {
    for (const header of ['abc', '-2', '0', '3.5', '1e1']) {
      const r = await resolveActiveOutlet({ role: 'OUTLET_STAFF', homeOutletId: 1, header, extraOutletIds: lookup([3]) });
      expect(r).toEqual({ ok: false, code: OUTLET_OUTSIDE_GRANT });
    }
  });

  it('refuses any other outlet for a staff user without a home outlet', async () => {
    const r = await resolveActiveOutlet({ role: 'OUTLET_STAFF', homeOutletId: undefined, header: '3', extraOutletIds: lookup([3]) });
    expect(r).toEqual({ ok: false, code: OUTLET_OUTSIDE_GRANT });
  });

  it('ignores the header for every other role', async () => {
    for (const role of ['MERCHANT', 'OUTLET_ADMIN', 'ADMIN', 'OPS']) {
      const extras = lookup([3]);
      const r = await resolveActiveOutlet({ role, homeOutletId: 1, header: '3', extraOutletIds: extras });
      expect(r).toEqual({ ok: true, outletId: 1 });
      expect(extras).not.toHaveBeenCalled();
    }
  });
});

describe('planGrantChange for staff and kho users', () => {
  const base = { actorRole: 'MERCHANT', finalRole: 'OUTLET_STAFF', finalMerchantId: 2, finalOutletId: 1, currentRole: 'OUTLET_STAFF', outletMerchant: () => 2 };

  it('stores the extra outlets of an OUTLET_STAFF the merchant grants', () => {
    expect(planGrantChange({ ...base, requested: [3, 1] })).toEqual({ ok: true, extras: [3] });
  });

  it('stores them for OUTLET_INVENTORY too', () => {
    expect(planGrantChange({ ...base, finalRole: 'OUTLET_INVENTORY', currentRole: 'OUTLET_INVENTORY', requested: [1, 5] })).toEqual({ ok: true, extras: [5] });
  });

  it('refuses a list that leaves out the home outlet, or holds an outlet of another merchant', () => {
    expect(planGrantChange({ ...base, requested: [3] })).toMatchObject({ ok: false, status: 400 });
    expect(planGrantChange({ ...base, requested: [1, 7], outletMerchant: (id) => (id === 7 ? 99 : 2) })).toMatchObject({ ok: false, status: 400 });
  });

  it('refuses an OUTLET_ADMIN who sends a list for staff', () => {
    expect(planGrantChange({ ...base, actorRole: 'OUTLET_ADMIN', requested: [1, 3] })).toEqual({ ok: false, status: 403, code: 'FORBIDDEN' });
  });

  it('still refuses a list for a role that has no grant', () => {
    expect(planGrantChange({ ...base, finalRole: 'MERCHANT', requested: [1, 3] })).toMatchObject({ ok: false, status: 400 });
  });

  it('leaves the stored outlets alone when nothing is sent', () => {
    expect(planGrantChange({ ...base, requested: undefined })).toEqual({ ok: true, extras: null });
  });

  it('drops the stored outlets when a staff user changes role or merchant', () => {
    expect(planGrantChange({ ...base, finalRole: 'OUTLET_ADMIN', requested: undefined })).toEqual({ ok: true, extras: [] });
    expect(planGrantChange({ ...base, finalRole: 'MERCHANT', requested: undefined })).toEqual({ ok: true, extras: [] });
    expect(planGrantChange({ ...base, merchantChanged: true, requested: undefined })).toEqual({ ok: true, extras: [] });
  });
});

describe('what the user JSON and the scope carry', () => {
  const store = (extras: Record<number, number[]>) => ({
    extraOutletIds: jest.fn(async (ids: number[]) => new Map(ids.filter((id) => extras[id]).map((id) => [id, extras[id]]))),
    replaceExtraOutlets: jest.fn(async () => undefined),
  });

  it('adds managedOutletIds, home included, to OUTLET_STAFF and OUTLET_INVENTORY users', async () => {
    const out = await withManagedOutletIds(
      [
        { id: 10, role: 'OUTLET_STAFF', outletId: 1 },
        { id: 11, role: 'OUTLET_INVENTORY', outletId: 2 },
        { id: 12, role: 'MERCHANT', outletId: null },
      ],
      store({ 10: [3], 11: [] })
    );
    expect(out[0]).toMatchObject({ managedOutletIds: [1, 3] });
    expect(out[1]).toMatchObject({ managedOutletIds: [2] });
    expect(out[2]).not.toHaveProperty('managedOutletIds');
  });

  it('does not widen what a staff user manages: scopeWithGrant is for OUTLET_ADMIN only', async () => {
    const scope = { outletId: 1 };
    expect(await scopeWithGrant({ id: 10, role: 'OUTLET_STAFF' }, scope, store({ 10: [3] }))).toEqual(scope);
  });
});
