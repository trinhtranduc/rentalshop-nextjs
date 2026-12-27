/**
 * #1841: text of the add-on rows in the admin Extend Subscription dialog (English, like the dialog).
 * TARASTORE case: the Chấm công row was paused, the dialog said "Addons will remain active after extension".
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  addonLineLabel,
  addonLineStatus,
  addonLinesNote,
  addonFormulaSteps,
} from '../../../packages/ui/src/components/features/Subscriptions/components/extend-addon-lines';

const cols = { outlets: 0, users: 0, products: 0, customers: 0, orders: 0 };
const line = (o: Record<string, unknown>) =>
  ({ id: 1, name: null, limitKind: null, units: null, limits: cols, renew: true, endReason: null, endsAt: null, monthlyAmount: 0, price: 0, ...o }) as any;

const products = line({ id: 10, name: 'Thêm sản phẩm', limitKind: 'products', units: 100, monthlyAmount: 30000, price: 30000 });
const attendance = line({ id: 11, name: 'Chấm công', limitKind: 'feature', renew: false, endReason: 'pricePaused', endsAt: '2026-12-31T16:59:59.999Z' });
const legacy = line({ id: 12, limits: { ...cols, outlets: 2, users: 1 } });
const marked = line({ id: 13, name: 'Gói 2 nhân viên', limitKind: 'users', units: 4, renew: false, endReason: 'removeAtPeriodEnd', endsAt: '2026-12-31T16:59:59.999Z' });
const ended = line({ id: 14, limitKind: 'products', units: 1, renew: false, endReason: 'ended', endsAt: '2026-12-20T16:59:59.999Z' });

const now = new Date('2026-12-26T03:00:00.000Z');
const fmt = (iso: string) => `<${iso.slice(0, 10)}>`;
const money = (n: number) => `${n}đ`;

describe('addonLineLabel', () => {
  it('feature: its name; limit kind: name and +units; old add-on: its limits; nothing known: "Add-on"', () => {
    expect(addonLineLabel(attendance)).toBe('Chấm công');
    expect(addonLineLabel(products)).toBe('Thêm sản phẩm (+100 products)');
    expect(addonLineLabel(legacy)).toBe('+2 outlets, +1 user');
    expect(addonLineLabel(ended)).toBe('+1 product');
    expect(addonLineLabel(line({ units: null }))).toBe('Add-on');
    expect(addonLineLabel(line({ limitKind: 'products', units: 1000 }))).toBe('+1,000 products');
  });
});

describe('addonLineStatus', () => {
  it('Renews, or Ends <date> · reason; Ended once the date has passed', () => {
    expect(addonLineStatus(products, now, fmt)).toEqual({ renews: true, text: 'Renews' });
    expect(addonLineStatus(attendance, now, fmt)).toEqual({ renews: false, text: 'Ends <2026-12-31> · price row paused' });
    expect(addonLineStatus(marked, now, fmt).text).toBe('Ends <2026-12-31> · marked to remove at period end');
    expect(addonLineStatus(ended, now, fmt).text).toBe('Ended <2026-12-20> · ended before this extension');
    // a paused row on an expired plan ends at a past date
    expect(addonLineStatus(attendance, new Date('2027-01-05T00:00:00Z'), fmt).text).toBe('Ended <2026-12-31> · price row paused');
  });
});

describe('addonLinesNote (replaces "Addons will remain active after extension")', () => {
  it('true for the case', () => {
    expect(addonLinesNote([])).toBeNull();
    expect(addonLinesNote([products, legacy])).toBe('All add-ons renew with this extension.');
    expect(addonLinesNote([attendance])).toBe('No add-on renews: none is charged, each stops on the date shown.');
    expect(addonLinesNote([products, attendance, legacy])).toBe('Not renewed (not charged): Chấm công. The others renew.');
  });
});

describe('addonFormulaSteps: plan + add-ons = total', () => {
  const totals = { planPrice: 300000, addonPrice: 30000, totalPrice: 330000 };

  it('lists the renewed lines with their price (0đ shown), then the total line', () => {
    expect(addonFormulaSteps([products, attendance, legacy], totals, money)).toEqual({
      addons: 'Add-ons renewed: Thêm sản phẩm (+100 products) 30000đ + +2 outlets, +1 user 0đ = 30000đ',
      total: 'Total: plan 300000đ + add-ons 30000đ = 330000đ',
    });
  });

  it('none renewed: subtotal 0; no add-ons at all: nothing (the API step 3 shows as before)', () => {
    expect(addonFormulaSteps([attendance], { planPrice: 300000, addonPrice: 0, totalPrice: 300000 }, money)).toEqual({
      addons: 'Add-ons renewed: none = 0đ',
      total: 'Total: plan 300000đ + add-ons 0đ = 300000đ',
    });
    expect(addonFormulaSteps([], totals, money)).toBeNull();
  });
});

describe('dialog wiring', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '../../../packages/ui/src/components/features/Subscriptions/components/SubscriptionExtendDialogEnhanced.tsx'),
    'utf8'
  );

  it('the false sentence is gone and the rows come from the calculate response', () => {
    expect(src).not.toContain('Addons will remain active after extension');
    expect(src).toContain('result.data.addonLines');
    expect(src).toContain('addonLinesNote(addonLines)');
    expect(src).not.toContain('getMerchantPlanLimitAddons');
  });
});
