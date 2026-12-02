/**
 * #1710 "Cách tính giá" of the public shop page (Theo lần / Theo block ngày) and the shop-side
 * "Trang shop đang hiện" line. Numbers from the owner's table (issue #1710). Run under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
jest.mock('@rentalshop/utils', () => ({
  ...(jest.requireActual('../packages/utils/src/core/block-pricing') as object),
}));
import {
  blockSummary,
  bookingPrice,
  dependsOnDays,
  estimateFor,
  priceForDays,
  priceKinds,
  publicPriceFor,
  publicPriceModeOf,
  shopPageStatus,
  type PublicPrice,
} from '../apps/client/app/[tenantKey]/products/lib/public-price';
import { nightsBetween } from '../apps/client/app/[tenantKey]/products/lib/booking';

const block = (tiers: number[], extra: Partial<{ blockStartDay: number; blockExtraMode: string; blockExtraPrice: number | string | null }> = {}) => ({
  type: 'BLOCK',
  price: tiers[0],
  blockTiers: tiers,
  blockStartDay: 1,
  blockExtraMode: 'EXTRA_PER_DAY',
  blockExtraPrice: 100000,
  ...extra,
});

// The four products of the mockup
const AO_DAI = { rentPrice: 300000, pricingType: 'FIXED', pricingOptions: [{ type: 'FIXED', price: 500000 }, block([300000, 450000, 550000])] };
const VEST = { rentPrice: 400000, pricingType: 'FIXED', pricingOptions: [{ type: 'FIXED', price: 400000 }] };
const VAY = { rentPrice: 200000, pricingType: 'FIXED', pricingOptions: [block([200000, 350000, 450000], { blockExtraMode: 'HOLD_LAST', blockExtraPrice: null })] };
const MAY_ANH = { rentPrice: 100000, pricingType: 'DAILY', pricingOptions: [{ type: 'DAILY', price: 100000 }] };

const amount = (price: PublicPrice | null, days: number) => (price ? priceForDays(price, days)?.amount ?? 'Liên hệ' : 'chưa chọn');

describe('owner table (#1710)', () => {
  it('Theo lần: one price per rental, Liên hệ without one', () => {
    expect(publicPriceFor(AO_DAI, 'FIXED')).toEqual({ kind: 'once', amount: 500000 });
    expect(publicPriceFor(VEST, 'FIXED')).toEqual({ kind: 'once', amount: 400000 });
    expect(publicPriceFor(VAY, 'FIXED')).toEqual({ kind: 'contact' });
    expect(publicPriceFor(MAY_ANH, 'FIXED')).toEqual({ kind: 'contact' });
    for (const days of [1, 3, 5]) expect(amount(publicPriceFor(AO_DAI, 'FIXED'), days)).toBe(500000);
  });

  it('Theo block ngày: the table for 1 / 3 / 5 days; per day × days; Liên hệ without either', () => {
    const rows = [AO_DAI, VEST, VAY, MAY_ANH].map((p) => [1, 3, 5].map((d) => amount(publicPriceFor(p, 'BLOCK'), d)));
    expect(rows).toEqual([
      [300000, 550000, 750000], // 550.000 + 2 × 100.000
      ['Liên hệ', 'Liên hệ', 'Liên hệ'],
      [200000, 450000, 450000], // hold the last block
      [100000, 300000, 500000],
    ]);
  });

  it('Theo ngày: per day × days; Liên hệ without a per-day price (a block table does not count)', () => {
    const rows = [AO_DAI, VEST, VAY, MAY_ANH].map((p) => [1, 3, 5].map((d) => amount(publicPriceFor(p, 'DAILY'), d)));
    expect(rows).toEqual([
      ['Liên hệ', 'Liên hệ', 'Liên hệ'],
      ['Liên hệ', 'Liên hệ', 'Liên hệ'],
      ['Liên hệ', 'Liên hệ', 'Liên hệ'],
      [100000, 300000, 500000],
    ]);
    const both = { pricingOptions: [{ type: 'DAILY', price: 120000 }, block([300000, 450000])] };
    expect(publicPriceFor(both, 'DAILY')).toEqual({ kind: 'daily', perDay: 120000 });
    expect(dependsOnDays(publicPriceFor(MAY_ANH, 'DAILY'))).toBe(true);
    expect(estimateFor(publicPriceFor(MAY_ANH, 'DAILY')!, 4, 2)).toBe(800000);
  });

  it('not chosen: null, so the page keeps its old display', () => {
    for (const p of [AO_DAI, VEST, VAY, MAY_ANH]) expect(publicPriceFor(p, null)).toBeNull();
  });

  it('past the table: the explanation pieces (base days, base price, extra days × extra price)', () => {
    expect(priceForDays(publicPriceFor(AO_DAI, 'BLOCK')!, 5)).toEqual({
      amount: 750000, days: 5, baseDays: 3, basePrice: 550000, extraDays: 2, extraPrice: 100000,
    });
    expect(priceForDays(publicPriceFor(AO_DAI, 'BLOCK')!, 2)).toEqual({
      amount: 450000, days: 2, baseDays: null, basePrice: null, extraDays: 0, extraPrice: null,
    });
    expect(priceForDays(publicPriceFor(VAY, 'BLOCK')!, 5)!.extraDays).toBe(0);
  });

  it('a block table that starts later: every day up to the start costs the first tier', () => {
    const p = { pricingOptions: [block([500000, 600000], { blockStartDay: 3, blockExtraPrice: 50000 })] };
    expect([1, 2, 3, 4, 5, 6].map((d) => amount(publicPriceFor(p, 'BLOCK'), d))).toEqual([500000, 500000, 500000, 600000, 650000, 700000]);
  });

  it('the price card only where the price depends on the days', () => {
    expect(dependsOnDays(publicPriceFor(AO_DAI, 'BLOCK'))).toBe(true);
    expect(dependsOnDays(publicPriceFor(MAY_ANH, 'BLOCK'))).toBe(true);
    expect(dependsOnDays(publicPriceFor(AO_DAI, 'FIXED'))).toBe(false);
    expect(dependsOnDays(publicPriceFor(VEST, 'BLOCK'))).toBe(false);
    expect(dependsOnDays(null)).toBe(false);
  });

  it('booking estimate: one unit for the days × quantity; none for Liên hệ', () => {
    expect(estimateFor(publicPriceFor(AO_DAI, 'BLOCK')!, 5, 2)).toBe(1500000);
    expect(estimateFor(publicPriceFor(AO_DAI, 'FIXED')!, 5, 2)).toBe(1000000);
    expect(estimateFor(publicPriceFor(MAY_ANH, 'BLOCK')!, 4, 1)).toBe(400000);
    expect(estimateFor(publicPriceFor(VEST, 'BLOCK')!, 4, 1)).toBeNull();
  });
});

describe('price kinds of a product (#1710)', () => {
  it('a block table wins over a per-day price in block mode', () => {
    const both = { pricingOptions: [{ type: 'DAILY', price: 120000 }, block([300000, 450000])] };
    expect(publicPriceFor(both, 'BLOCK')).toMatchObject({ kind: 'block', from: 300000 });
  });

  it('legacy products (no options) read rentPrice by pricingType', () => {
    expect(priceKinds({ rentPrice: 350000, pricingType: 'FIXED' })).toEqual({ perRental: 350000, perDay: null, block: null });
    expect(priceKinds({ rentPrice: '80000', pricingType: 'DAILY' })).toEqual({ perRental: null, perDay: 80000, block: null });
    expect(priceKinds({ rentPrice: 0 })).toEqual({ perRental: null, perDay: null, block: null });
  });

  it('a BLOCK-default product does not read its synced rentPrice as a per-rental price', () => {
    // #1189: the default BLOCK option copies its day-1 price into rentPrice with pricingType FIXED
    expect(priceKinds(VAY).perRental).toBeNull();
  });

  it('inactive options, zero prices and broken tables are ignored', () => {
    const p = {
      pricingOptions: [
        { type: 'FIXED', price: 500000, isActive: false },
        { type: 'DAILY', price: 0 },
        block([300000, -1]),
      ],
    };
    expect(priceKinds(p)).toEqual({ perRental: null, perDay: null, block: null });
    expect(priceKinds({ pricingOptions: [block([300000, 'x' as any])] }).block).toBeNull();
    expect(priceKinds({ pricingOptions: [block([300000], { blockExtraMode: 'WEEKLY' })] }).block).toBeNull();
  });

  it('prices hidden by the API (null) read as no price', () => {
    const hidden = { rentPrice: null, pricingOptions: [{ type: 'FIXED', price: null }, { ...block([1]), blockTiers: null, blockExtraPrice: null }] };
    expect(publicPriceFor(hidden, 'FIXED')).toEqual({ kind: 'contact' });
    expect(publicPriceFor(hidden, 'BLOCK')).toEqual({ kind: 'contact' });
  });

  it('decimal strings from the API are money too', () => {
    const p = { pricingOptions: [block([300000, 450000], { blockExtraPrice: '100000.00' })] };
    expect(amount(publicPriceFor(p, 'BLOCK'), 4)).toBe(650000); // 450.000 + 2 × 100.000
  });
});

describe('helpers (#1710)', () => {
  it('publicPriceModeOf: exact values only', () => {
    expect(publicPriceModeOf('FIXED')).toBe('FIXED');
    expect(publicPriceModeOf('BLOCK')).toBe('BLOCK');
    expect(publicPriceModeOf('DAILY')).toBe('DAILY');
    for (const v of [null, undefined, 'block', 'daily', 'HOURLY', 1, {}]) expect(publicPriceModeOf(v)).toBeNull();
  });

});

// #1718: no "Số ngày thuê" stepper; the days are the calendar's, the card follows them
describe('days from the calendar (#1718)', () => {
  const GOPRO = { rentPrice: 300000, pricingType: 'FIXED', pricingOptions: [block([300000], { blockStartDay: 3 })] };

  it('mockup: 09/12 → 17/12 is 9 days (both ends, as orders count) = 900.000đ; × 2 = 1.800.000đ', () => {
    const days = nightsBetween('2026-12-09', '2026-12-17');
    expect(days).toBe(9);
    const price = bookingPrice(publicPriceFor(GOPRO, 'BLOCK'), null, true);
    expect(priceForDays(price, days)).toEqual({ amount: 900000, days: 9, baseDays: 3, basePrice: 300000, extraDays: 6, extraPrice: 100000 });
    expect(estimateFor(price, days, 2)).toBe(1800000);
    expect(nightsBetween('2026-12-09', '2026-12-09')).toBe(1);
  });

  it('card before dates: first tier, the other tiers, then the rule past the table', () => {
    expect(blockSummary(priceKinds(GOPRO).block!)).toEqual({ first: { days: 3, price: 300000 }, more: [], extra: { kind: 'perDay', price: 100000 } });
    expect(blockSummary(priceKinds(AO_DAI).block!)).toEqual({
      first: { days: 1, price: 300000 },
      more: [{ days: 2, price: 450000 }, { days: 3, price: 550000 }],
      extra: { kind: 'perDay', price: 100000 },
    });
    expect(blockSummary(priceKinds(VAY).block!)).toEqual({
      first: { days: 1, price: 200000 },
      more: [{ days: 2, price: 350000 }, { days: 3, price: 450000 }],
      extra: { kind: 'hold', days: 3, price: 450000 },
    });
  });

  it('bookingPrice: the mode price; without a mode the old main price; Liên hệ when hidden or missing', () => {
    expect(bookingPrice(publicPriceFor(MAY_ANH, 'DAILY'), { amount: 1, unit: 'rent' }, true)).toEqual({ kind: 'daily', perDay: 100000 });
    expect(bookingPrice(publicPriceFor(VEST, 'BLOCK'), { amount: 400000, unit: 'rent' }, true)).toEqual({ kind: 'contact' });
    expect(bookingPrice(null, { amount: 100000, unit: 'day' }, true)).toEqual({ kind: 'daily', perDay: 100000 });
    expect(bookingPrice(null, { amount: 400000, unit: 'rent' }, true)).toEqual({ kind: 'once', amount: 400000 });
    expect(bookingPrice(null, null, true)).toEqual({ kind: 'contact' });
    expect(bookingPrice(publicPriceFor(MAY_ANH, 'DAILY'), null, false)).toEqual({ kind: 'contact' });
    // the same numbers as the old picker estimate (per day × days, per rental once)
    expect(estimateFor(bookingPrice(null, { amount: 100000, unit: 'day' }, true), 9, 2)).toBe(1800000);
    expect(estimateFor(bookingPrice(null, { amount: 400000, unit: 'rent' }, true), 9, 2)).toBe(800000);
  });
});

describe('shop-side "Trang shop đang hiện" (#1710)', () => {
  it('follows the spec table', () => {
    expect(shopPageStatus(AO_DAI, false, 'BLOCK')).toEqual({ tone: 'warn', shows: 'contact', reason: 'pricesOff' });
    expect(shopPageStatus(AO_DAI, false, null)).toEqual({ tone: 'warn', shows: 'contact', reason: 'pricesOff' });
    expect(shopPageStatus(AO_DAI, true, null)).toBeNull();
    expect(shopPageStatus(AO_DAI, true, 'FIXED')).toEqual({ tone: 'ok', shows: 'once', amount: 500000 });
    expect(shopPageStatus(VAY, true, 'FIXED')).toEqual({ tone: 'warn', shows: 'contact', reason: 'noFixed' });
    expect(shopPageStatus(AO_DAI, true, 'BLOCK')).toEqual({ tone: 'ok', shows: 'block', from: 300000 });
    expect(shopPageStatus(MAY_ANH, true, 'BLOCK')).toEqual({ tone: 'ok', shows: 'daily', perDay: 100000 });
    expect(shopPageStatus(VEST, true, 'BLOCK')).toEqual({ tone: 'warn', shows: 'contact', reason: 'noBlock' });
    expect(shopPageStatus(MAY_ANH, true, 'DAILY')).toEqual({ tone: 'ok', shows: 'daily', perDay: 100000 });
    expect(shopPageStatus(AO_DAI, true, 'DAILY')).toEqual({ tone: 'warn', shows: 'contact', reason: 'noDaily' });
    expect(shopPageStatus(MAY_ANH, false, 'DAILY')).toEqual({ tone: 'warn', shows: 'contact', reason: 'pricesOff' });
  });
});
