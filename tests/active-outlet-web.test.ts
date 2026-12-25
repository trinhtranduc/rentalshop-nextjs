/**
 * #1829 Web side of "staff work in granted outlets": which outlet the web sends, and which ones the switcher lists.
 */
import {
  activeOutletHeaderFor,
  activeOutletOf,
  parseActiveOutlet,
  pickableOutlets,
  selectedOutletId,
} from '../packages/utils/src/core/active-outlet';

const staff = { id: 10, role: 'OUTLET_STAFF', outletId: 1 };

describe('parseActiveOutlet', () => {
  it('reads { userId, outletId } and nothing else', () => {
    expect(parseActiveOutlet('{"userId":10,"outletId":3}')).toEqual({ userId: 10, outletId: 3 });
    for (const bad of [null, undefined, '', 'x', '{}', '{"userId":10}', '{"userId":0,"outletId":3}', '{"userId":10,"outletId":-1}', '{"userId":1.5,"outletId":3}', '[]']) {
      expect(parseActiveOutlet(bad)).toBeNull();
    }
  });
});

describe('activeOutletOf / activeOutletHeaderFor', () => {
  it('sends the saved outlet of a staff user when it is not home', () => {
    expect(activeOutletOf(staff, { userId: 10, outletId: 3 })).toBe(3);
    expect(activeOutletHeaderFor(staff, { userId: 10, outletId: 3 })).toEqual({ 'X-Active-Outlet-Id': '3' });
  });

  it('sends nothing for the home outlet, no choice, or no user', () => {
    expect(activeOutletHeaderFor(staff, { userId: 10, outletId: 1 })).toEqual({});
    expect(activeOutletHeaderFor(staff, null)).toEqual({});
    expect(activeOutletHeaderFor(null, { userId: 10, outletId: 3 })).toEqual({});
  });

  it("never sends another account's choice", () => {
    expect(activeOutletHeaderFor(staff, { userId: 11, outletId: 3 })).toEqual({});
  });

  it('works for OUTLET_INVENTORY and OUTLET_ADMIN (#1831), not for the owner or platform roles', () => {
    expect(activeOutletOf({ ...staff, role: 'OUTLET_INVENTORY' }, { userId: 10, outletId: 3 })).toBe(3);
    for (const role of ['MERCHANT', 'ADMIN']) {
      expect(activeOutletOf({ ...staff, role }, { userId: 10, outletId: 3 })).toBeNull();
    }
  });
});

describe('the switcher list', () => {
  const outlets = [{ id: 1, name: 'A' }, { id: 3, name: 'B' }];

  it('shows with two or more outlets only', () => {
    expect(pickableOutlets(outlets)).toEqual(outlets);
    expect(pickableOutlets([outlets[0]])).toEqual([]);
    expect(pickableOutlets(undefined)).toEqual([]);
  });

  it('selects the saved outlet when it is listed and is this user’s, else home', () => {
    expect(selectedOutletId(outlets, 1, { userId: 10, outletId: 3 }, 10)).toBe(3);
    expect(selectedOutletId(outlets, 1, { userId: 10, outletId: 9 }, 10)).toBe(1);
    expect(selectedOutletId(outlets, 1, { userId: 11, outletId: 3 }, 10)).toBe(1);
    expect(selectedOutletId(outlets, 1, null, 10)).toBe(1);
  });
});
