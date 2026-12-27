/**
 * #1831 Nhân viên list: a user who works in several branches shows all of them, home first, not only the home branch.
 */
import { staffOutletsText } from '../apps/client/app/users/users-model';

const names = new Map<number, string>([
  [1, 'HBT'],
  [3, 'Cầu Giấy'],
  [4, 'Đống Đa'],
]);

describe('staffOutletsText', () => {
  it('home branch first, then the other granted branches', () => {
    expect(staffOutletsText({ id: 1, outlet: { id: 3, name: 'Cầu Giấy' }, managedOutletIds: [1, 3, 4] }, names)).toBe('Cầu Giấy, HBT, Đống Đa');
  });
  it('one branch or no grant list: the home branch name as before', () => {
    expect(staffOutletsText({ id: 1, outlet: { id: 1, name: 'HBT' }, managedOutletIds: [1] }, names)).toBe('HBT');
    expect(staffOutletsText({ id: 1, outlet: { id: 1, name: 'HBT' } }, names)).toBe('HBT');
  });
  it('an id with no known name is left out; the home name comes from the row', () => {
    expect(staffOutletsText({ id: 1, outlet: { id: 1, name: 'HBT' }, managedOutletIds: [1, 99] }, names)).toBe('HBT');
    expect(staffOutletsText({ id: 1, outlet: { id: 7, name: 'Q7' }, managedOutletIds: [7, 3] }, names)).toBe('Q7, Cầu Giấy');
  });
  it('nothing known: a dash', () => {
    expect(staffOutletsText({ id: 1 }, names)).toBe('—');
    expect(staffOutletsText({ id: 1, managedOutletIds: [99] }, new Map())).toBe('—');
  });
});
