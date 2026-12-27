/**
 * #1841: the Extend dialog lists each add-on with the price it adds to this extension, or why and when it ends.
 * Renewal and price follow `addonRenewalLines` / `calculateExtensionTotal` (#870), the rule the extension applies.
 * Must give the same answers under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { addonExtensionLines, addonRenewalLines } from '../../../packages/utils/src/core/addon-pricing';
import { calculateExtensionTotal } from '../../../packages/utils/src/core/subscription-billing-calculations';
import { calculateSubscriptionPrice } from '../../../packages/utils/src/core/pricing-calculator';

// Period 1/12 → 31/12/2026 23:59:59.999 Vietnam time; today 26/12 10:00 Vietnam time
const periodStart = new Date('2026-11-30T17:00:00.000Z');
const storedEnd = new Date('2026-12-31T16:59:59.999Z');
const now = new Date('2026-12-26T03:00:00.000Z');
const newEnd = new Date('2027-01-31T16:59:59.999Z');

const catalog = new Map([
  [1, { id: 1, name: 'Thêm sản phẩm', monthlyPrice: 300, isActive: true, packSize: 1 }],
  [2, { id: 2, name: 'Chấm công', monthlyPrice: 50000, isActive: false, packSize: 1 }], // "Tạm tắt"
  [3, { id: 3, name: 'Gói 2 nhân viên', monthlyPrice: 40000, isActive: true, packSize: 2 }],
]);
const cols = { outlets: 0, users: 0, products: 0, customers: 0, orders: 0 };
const items = [
  // a later id first: the result is sorted by id
  { id: 17, addonPriceId: 3, name: null, limitKind: 'users', packSize: 2, packs: 3, nextPacks: 1, unitPrice: 40000, isActive: true, ...cols, users: 6 },
  { id: 10, addonPriceId: 1, name: 'Thêm sản phẩm', limitKind: 'products', packSize: 1, packs: 100, unitPrice: 300, isActive: true, ...cols, products: 100 },
  { id: 11, addonPriceId: 2, name: 'Chấm công', limitKind: 'feature', featureKey: 'attendance', packSize: 1, packs: 1, unitPrice: 50000, isActive: true, ...cols },
  { id: 12, addonPriceId: null, name: null, limitKind: null, packs: null, unitPrice: null, isActive: true, ...cols, outlets: 2, users: 1 },
  { id: 13, addonPriceId: 3, name: 'Gói 2 nhân viên', limitKind: 'users', packSize: 2, packs: 2, unitPrice: 40000, isActive: true, removeAtPeriodEnd: true, endsAt: storedEnd, ...cols, users: 4 },
  // marked earlier and its end passed inside this period: listed as ended
  { id: 14, addonPriceId: 1, name: 'Thêm sản phẩm', limitKind: 'products', packSize: 1, packs: 50, unitPrice: 300, isActive: true, removeAtPeriodEnd: true, endsAt: new Date('2026-12-20T16:59:59.999Z'), ...cols, products: 50 },
  // ended before this period: not listed
  { id: 15, addonPriceId: 1, name: 'Thêm sản phẩm', limitKind: 'products', packSize: 1, packs: 10, unitPrice: 300, isActive: true, removeAtPeriodEnd: true, endsAt: new Date('2026-11-15T16:59:59.999Z'), ...cols, products: 10 },
  // switched off: not listed
  { id: 16, addonPriceId: 1, name: 'Thêm sản phẩm', limitKind: 'products', packSize: 1, packs: 5, unitPrice: 300, isActive: false, ...cols, products: 5 },
];

const extension = (interval: string) => {
  const renewal = addonRenewalLines(items as any, catalog as any, now);
  const calc = calculateExtensionTotal({
    oldEndDate: storedEnd,
    newEndDate: newEnd,
    plan: { basePrice: 300000 },
    addonMonthlyTotal: renewal.monthlyTotal,
    selectedInterval: interval,
  });
  const lines = addonExtensionLines({
    items: items as any,
    catalog: catalog as any,
    now,
    periodStart,
    oldPeriodEnd: storedEnd,
    extensionDays: calc.extensionDays,
    selectedIntervalDays: calc.selectedIntervalDays,
    interval,
  });
  return { calc, lines };
};

describe('addonExtensionLines (#1841)', () => {
  it('lists the add-ons that count plus the one that ended in this period, sorted by id', () => {
    const { lines } = extension('monthly');
    expect(lines.map((l) => l.id)).toEqual([10, 11, 12, 13, 14, 17]);
  });

  it('renew and reason follow the renewal rule: paused row, marked, ended; old free item renews', () => {
    const { lines } = extension('monthly');
    const by = Object.fromEntries(lines.map((l) => [l.id, l]));
    expect([by[10].renew, by[10].endReason, by[10].endsAt]).toEqual([true, null, null]);
    expect([by[11].renew, by[11].endReason, by[11].endsAt]).toEqual([false, 'pricePaused', storedEnd.toISOString()]);
    expect([by[12].renew, by[12].endReason]).toEqual([true, null]);
    expect([by[13].renew, by[13].endReason, by[13].endsAt]).toEqual([false, 'removeAtPeriodEnd', storedEnd.toISOString()]);
    expect([by[14].renew, by[14].endReason, by[14].endsAt]).toEqual([false, 'ended', '2026-12-20T16:59:59.999Z']);
    expect([by[17].renew, by[17].endReason]).toEqual([true, null]);
  });

  it('a paused row on an expired plan (no own end) ends at the stored end, as applyRenewal writes it', () => {
    const lines = addonExtensionLines({
      items: [items[2]] as any,
      catalog: catalog as any,
      now: new Date('2027-01-05T03:00:00.000Z'),
      periodStart,
      oldPeriodEnd: storedEnd,
      extensionDays: 30,
      selectedIntervalDays: 31,
      interval: 'monthly',
    });
    expect(lines).toEqual([expect.objectContaining({ id: 11, renew: false, endReason: 'pricePaused', endsAt: storedEnd.toISOString(), price: 0 })]);
  });

  it('price: same formula as addonPrice; 0 when not renewed or free; the lines add up to addonPrice', () => {
    const { calc, lines } = extension('monthly');
    const by = Object.fromEntries(lines.map((l) => [l.id, l]));
    const share = calc.extensionDays / calc.selectedIntervalDays;
    expect(by[10].monthlyAmount).toBe(30000);
    expect(by[10].price).toBeCloseTo(share * 30000, 2);
    expect(by[17].monthlyAmount).toBe(40000); // pending reduction: 1 pack from the next period
    expect(by[17].price).toBeCloseTo(share * 40000, 2);
    for (const id of [11, 12, 13, 14]) expect(by[id].price).toBe(0);
    const sum = lines.reduce((s, l) => s + l.price, 0);
    expect(sum).toBeCloseTo(calc.addonPrice, 1);
  });

  it('a cycle with a discount prices each line with the same discount (annual)', () => {
    const { calc, lines } = extension('annual');
    const by = Object.fromEntries(lines.map((l) => [l.id, l]));
    const share = calc.extensionDays / calc.selectedIntervalDays;
    expect(by[10].price).toBeCloseTo(share * calculateSubscriptionPrice({ basePrice: 30000 } as any, 'annual' as any), 2);
    expect(lines.reduce((s, l) => s + l.price, 0)).toBeCloseTo(calc.addonPrice, 1);
  });

  it('name, kind, units for the next period and the current limit columns', () => {
    const { lines } = extension('monthly');
    const by = Object.fromEntries(lines.map((l) => [l.id, l]));
    expect([by[10].name, by[10].limitKind, by[10].units]).toEqual(['Thêm sản phẩm', 'products', 100]);
    expect([by[11].name, by[11].limitKind, by[11].units]).toEqual(['Chấm công', 'feature', null]);
    expect([by[12].name, by[12].limitKind, by[12].units]).toEqual([null, null, null]);
    expect(by[12].limits).toEqual({ outlets: 2, users: 1, products: 0, customers: 0, orders: 0 });
    // no own name: the price row's; 2 per pack × 1 pack next period
    expect([by[17].name, by[17].units]).toEqual(['Gói 2 nhân viên', 2]);
    expect(by[14].units).toBe(50);
  });

  it('without a period start an ended item that is still switched on is listed', () => {
    const lines = addonExtensionLines({
      items: [items[6]] as any,
      catalog: catalog as any,
      now,
      periodStart: null,
      oldPeriodEnd: storedEnd,
      extensionDays: 31,
      selectedIntervalDays: 31,
      interval: 'monthly',
    });
    expect(lines.map((l) => [l.id, l.endReason])).toEqual([[15, 'ended']]);
  });

  it('no add-ons: empty list', () => {
    expect(
      addonExtensionLines({ items: [], catalog: new Map(), now, extensionDays: 31, selectedIntervalDays: 31, interval: 'monthly' })
    ).toEqual([]);
  });
});
