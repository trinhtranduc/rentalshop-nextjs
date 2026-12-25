/**
 * #1643 public shop page: which branch is shown, when the picker appears, when the phone-derived Zalo button stays,
 * and what the URL says. Pure (no dates): same answers under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it } from '@jest/globals';
import {
  listOutletId,
  orderOutlets,
  outletSearch,
  parseOutletParam,
  pickOutlet,
  showsBranchChoice,
  showsOutletPicker,
} from '../apps/client/app/[tenantKey]/products/lib/outlet-picker';

const A = { id: 3, name: 'Thủ Đức', isDefault: false };
const B = { id: 4, name: 'Quận 1', isDefault: true };
const C = { id: 7, name: 'Bình Thạnh' };

describe('parseOutletParam', () => {
  it('a positive integer', () => {
    expect(parseOutletParam('3')).toBe(3);
    expect(parseOutletParam(' 12 ')).toBe(12);
    expect(parseOutletParam(['5', '6'])).toBe(5);
  });
  it('anything else is no choice', () => {
    for (const v of [undefined, null, '', '0', '-2', '3.5', 'abc', '3; drop', '1234567890123']) expect(parseOutletParam(v as any)).toBeNull();
  });
});

describe('pickOutlet', () => {
  it('the asked branch when the shop has it', () => {
    expect(pickOutlet([A, B, C], 7)).toBe(C);
  });
  it('an unknown or inactive id falls back to the main branch (not the first in the list, the old bug)', () => {
    expect(pickOutlet([A, B, C], 99)).toBe(B);
    expect(pickOutlet([A, B, C], null)).toBe(B);
  });
  it('no main branch flagged (older data): the first one', () => {
    expect(pickOutlet([A, C], null)).toBe(A);
  });
  it('no branches: nothing', () => {
    expect(pickOutlet([], 3)).toBeUndefined();
  });
});

describe('orderOutlets', () => {
  it('the main branch first, the others keep the API order', () => {
    expect(orderOutlets([A, C, B]).map((o) => o.id)).toEqual([4, 3, 7]);
  });
  it('does not change the list it is given', () => {
    const list = [A, B];
    orderOutlets(list);
    expect(list.map((o) => o.id)).toEqual([3, 4]);
  });
});

describe('picker', () => {
  it('the picker needs 2 or more branches', () => {
    expect(showsOutletPicker([])).toBe(false);
    expect(showsOutletPicker([A])).toBe(false);
    expect(showsOutletPicker([A, B])).toBe(true);
  });
});

describe('outletSearch (the URL after a pick)', () => {
  it('adds ?outlet= for a branch, keeps the other filters', () => {
    expect(outletSearch('', A)).toBe('?outlet=3');
    expect(outletSearch('?categoryId=2&search=ao', A)).toBe('?categoryId=2&search=ao&outlet=3');
    expect(outletSearch('?outlet=7&categoryId=2', A)).toBe('?outlet=3&categoryId=2');
  });
  it('the main branch drops the parameter', () => {
    expect(outletSearch('?outlet=3', B)).toBe('');
    expect(outletSearch('?outlet=3&search=ao', B)).toBe('?search=ao');
  });
  it('#1724 another branch lists other products: back to page 1', () => {
    expect(outletSearch('?outlet=7&page=2', A)).toBe('?outlet=3');
    expect(outletSearch('?outlet=3&page=3&categoryId=2', B)).toBe('?categoryId=2');
  });
});

describe('listOutletId (#1724: the branch whose products the server page lists)', () => {
  it('2+ branches: the branch the header shows', () => {
    expect(listOutletId([A, B, C], 7)).toBe(7);
    expect(listOutletId([A, B, C], null)).toBe(4);
    expect(listOutletId([A, B, C], 99)).toBe(4);
    expect(listOutletId([A, C], null)).toBe(3);
  });
  it('one branch or none: no filter (as before)', () => {
    expect(listOutletId([A], 3)).toBeNull();
    expect(listOutletId([], null)).toBeNull();
  });
});

describe('showsBranchChoice (#1833: one branch for the whole public page; the panel and the sheet follow it)', () => {
  it('the page branch takes requests: no second branch choice, whatever the number of branches', () => {
    expect(showsBranchChoice(3, 1)).toBe(false);
    expect(showsBranchChoice(3, 2)).toBe(false);
    expect(showsBranchChoice(3, 5)).toBe(false);
  });
  it('the page branch does not take requests: show the branches that do, even one', () => {
    expect(showsBranchChoice(null, 1)).toBe(true);
    expect(showsBranchChoice(null, 2)).toBe(true);
    expect(showsBranchChoice(undefined, 2)).toBe(true);
  });
  it('no branch takes requests: nothing to show', () => {
    expect(showsBranchChoice(null, 0)).toBe(false);
  });
});
