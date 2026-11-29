/**
 * #1698 `Merchant.settings.orders.allowPastDates`: missing or anything but `true` is off; writing keeps every other key.
 */
import { mergeOrderSettings, readOrderSettings } from '../apps/api/lib/order-settings';
import { rejectsPastPickup } from '../apps/api/lib/order-pickup-day';

const NOW = new Date('2026-11-29T03:00:00.000Z'); // 29/11 10:00 VN
const yesterday = '2026-11-28T05:00:00.000Z';
const req = (value?: string) => ({ headers: { get: (n: string) => (n.toLowerCase() === 'x-client-capabilities' && value !== undefined ? value : null) } });

describe('readOrderSettings', () => {
  it.each([[null], [undefined], [{}], [{ orders: null }], [{ orders: {} }], [{ orders: { allowPastDates: 'true' } }], [{ orders: { allowPastDates: 1 } }], [[]], ['x']])(
    '%j is off',
    (value) => expect(readOrderSettings(value)).toEqual({ allowPastDates: false })
  );
  it('true is on', () => expect(readOrderSettings({ orders: { allowPastDates: true } })).toEqual({ allowPastDates: true }));
});

describe('mergeOrderSettings', () => {
  it('keeps payment, blockPricing and other orders keys', () => {
    const before = { payment: { v: 1 }, blockPricing: { oldApps: 'block' }, orders: { other: 1 } };
    expect(mergeOrderSettings(before, { allowPastDates: true })).toEqual({
      payment: { v: 1 },
      blockPricing: { oldApps: 'block' },
      orders: { other: 1, allowPastDates: true },
    });
    expect(before.orders).toEqual({ other: 1 });
  });
  it('works on an empty or broken column', () => {
    expect(mergeOrderSettings(null, { allowPastDates: false })).toEqual({ orders: { allowPastDates: false } });
    expect(mergeOrderSettings('x', { allowPastDates: true })).toEqual({ orders: { allowPastDates: true } });
  });
});

describe('rejectsPastPickup with the shop switch', () => {
  it('off (default): a capable client is still refused', () => {
    expect(rejectsPastPickup(req('no-past-orders'), 'RENT', yesterday, NOW)).toBe(true);
    expect(rejectsPastPickup(req('no-past-orders'), 'RENT', yesterday, NOW, false)).toBe(true);
  });
  it('on: nobody is refused', () => {
    expect(rejectsPastPickup(req('no-past-orders'), 'RENT', yesterday, NOW, true)).toBe(false);
  });
});
