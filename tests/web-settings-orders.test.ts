/**
 * #1698 Settings › "Đơn hàng": the owner turns on "Cho chọn ngày quá khứ khi tạo đơn" to enter old orders; the create screen
 * then has no minimum day. Off or unknown keeps #1684 (a new rental starts from today); editing an order never has a minimum.
 */
import { describe, expect, it } from '@jest/globals';
import { canChangePastDates, resolveTab, tabsForRole } from '../apps/client/app/settings/settings-model';

describe('canChangePastDates (#1698)', () => {
  it('only the owner', () => {
    expect(canChangePastDates('MERCHANT')).toBe(true);
    expect(canChangePastDates('merchant')).toBe(true);
    for (const role of ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY', 'ADMIN', 'OPS', '', null, undefined]) {
      expect(canChangePastDates(role)).toBe(false);
    }
  });
});

describe('the "Đơn hàng" tab (#1698)', () => {
  it('is the owner\'s, between Thông tin cửa hàng and Thu tiền; nobody else sees it', () => {
    const ids = tabsForRole('MERCHANT').map((t) => t.id);
    expect(ids.indexOf('orders')).toBe(ids.indexOf('merchant') + 1);
    expect(ids.indexOf('payment')).toBe(ids.indexOf('orders') + 1);
    for (const role of ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY']) {
      expect(tabsForRole(role).some((t) => t.id === 'orders')).toBe(false);
      expect(resolveTab('orders', role).tab).toBe('outlet');
    }
    expect(resolveTab('orders', 'MERCHANT')).toEqual({ tab: 'orders' });
  });

  it('the old link ?tab=merchant still opens Thông tin cửa hàng', () => {
    expect(resolveTab('merchant', 'MERCHANT')).toEqual({ tab: 'merchant' });
  });
});
