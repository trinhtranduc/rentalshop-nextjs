/**
 * #1741: the admin moves a subscription end back (a past day included) from the Extend dialog, to undo a mistaken
 * extension. `POST /api/subscriptions/[id]/extend` with `correction: true`: no Payment, no email, add-ons untouched,
 * one `subscription_end_corrected` activity; a past end leaves the row EXPIRED; a running store plan loses the removed
 * time from its credit. Without the flag the route refuses an earlier day as before.
 * Dates are Vietnam civil days; run under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

jest.mock('@rentalshop/auth/server', () => ({
  withAuthRoles: () => (handler: any) => (request: any) =>
    handler(request, { user: { id: 1, role: 'ADMIN', email: 'a@x', firstName: 'Ad', lastName: 'Min' }, userScope: {} }),
}));

const mockTx = { payment: { create: jest.fn() }, subscription: { update: jest.fn() } };
const mockPrisma: any = {
  subscription: { update: jest.fn() },
  payment: { create: jest.fn() },
  $transaction: jest.fn((fn: any) => fn(mockTx)),
};
const mockDb: any = {
  merchantAddons: {
    renewalItems: jest.fn(async () => ({ items: [], catalog: new Map() })),
    applyRenewal: jest.fn(),
  },
  subscriptions: { findById: jest.fn(), update: jest.fn(async () => ({ id: 70 })) },
  planLimitAddons: { findActiveByMerchant: jest.fn(async () => []), calculateTotal: jest.fn(async () => ({})) },
  subscriptionActivities: { create: jest.fn() },
};
jest.mock('@rentalshop/database', () => ({ db: mockDb, prisma: mockPrisma }));

const mockEmail = jest.fn(() => Promise.resolve({ success: true }));
jest.mock('@rentalshop/utils', () => ({
  ...jest.requireActual('../../packages/utils/src/core/billing-dates'),
  ...jest.requireActual('../../packages/utils/src/core/billing-interval'),
  ...jest.requireActual('../../packages/utils/src/core/pricing-calculator'),
  ...jest.requireActual('../../packages/utils/src/core/subscription-billing-calculations'),
  ...jest.requireActual('../../packages/utils/src/core/addon-pricing'),
  ...jest.requireActual('../../packages/utils/src/core/date-range'),
  SHOP_TIMEZONE: 'Asia/Ho_Chi_Minh',
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code }),
    success: (code: string, data: any) => ({ success: true, code, data }),
  },
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  sendSubscriptionExtensionEmail: (...a: any[]) => (mockEmail as any)(...a),
}));

import { POST as extend } from '../../apps/api/app/api/subscriptions/[id]/extend/route';
import { endCorrection } from '../../apps/api/lib/subscription-end-correction';
import {
  isEndCorrection,
  correctionDaysRemoved,
  correctionMinKey,
  extensionEndInstant,
} from '../../packages/ui/src/components/features/Subscriptions/components/subscription-dates';

const DAY = 86400000;
// 8 Dec 2026 10:00 Vietnam
const NOW = new Date('2026-12-08T03:00:00.000Z');
const endOf = (key: string) => extensionEndInstant(key); // 23:59:59.999 Vietnam time of that day

const MANUAL = {
  id: 70, merchantId: 7, planId: 2, status: 'ACTIVE', amount: 599000, currency: 'VND',
  currentPeriodStart: new Date('2026-09-12T03:00:00.000Z'),
  // mistakenly extended: 12/03/2027 + 30 days = 11/04/2027
  currentPeriodEnd: endOf('2027-04-11'),
  billingChannel: 'MANUAL', storeProductId: null, autoRenew: false, storeBonusMs: null, billingIssueAt: null,
  plan: { id: 2, name: 'Basic', basePrice: 599000, currency: 'VND' },
};
const STORE = {
  ...MANUAL,
  billingChannel: 'APP_STORE', storeProductId: 'anyrent_merchant_6m', autoRenew: true,
  // store paid until 12/03/2027; 30 days added by the admin on top = credit
  currentPeriodEnd: endOf('2027-04-11'), storeBonusMs: 30 * DAY,
};

const req = (body: any) => ({ json: async () => body, url: 'http://x/api/subscriptions/70/extend' } as any);
const post = (body: any) => extend(req(body), { params: { id: '70' } }) as any;

describe('endCorrection (pure)', () => {
  it('moves the end back to an earlier future day: end only, status kept, days in Vietnam days', () => {
    const r = endCorrection(MANUAL, endOf('2027-03-12'), NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.currentPeriodEnd.toISOString()).toBe('2027-03-12T16:59:59.999Z');
    expect(r.data).not.toHaveProperty('status');
    expect(r.data).not.toHaveProperty('storeBonusMs');
    expect(r.daysRemoved).toBe(30);
    expect(r.previousEnd?.toISOString()).toBe('2027-04-11T16:59:59.999Z');
  });

  it('a past day: the row ends now, EXPIRED like a plan that ran out', () => {
    const r = endCorrection(MANUAL, endOf('2026-12-01'), NOW);
    expect(r.ok && r.data.status).toBe('EXPIRED');
  });

  it('today (ends 23:59 tonight) is not past yet: status kept', () => {
    const r = endCorrection(MANUAL, endOf('2026-12-08'), NOW);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).not.toHaveProperty('status');
  });

  it('a later day is an extension, not a correction', () => {
    expect(endCorrection(MANUAL, endOf('2027-04-12'), NOW)).toEqual({ ok: false, code: 'INVALID_DATE_RANGE' });
  });

  it('the same end is allowed (nothing removed)', () => {
    const r = endCorrection(MANUAL, endOf('2027-04-11'), NOW);
    expect(r.ok && r.daysRemoved).toBe(0);
  });

  it('never at or before the period start', () => {
    expect(endCorrection(MANUAL, new Date('2026-09-12T03:00:00.000Z'), NOW)).toEqual({ ok: false, code: 'INVALID_DATE_RANGE' });
    expect(endCorrection(MANUAL, endOf('2026-09-11'), NOW)).toEqual({ ok: false, code: 'INVALID_DATE_RANGE' });
    expect(endCorrection(MANUAL, endOf('2026-09-12'), NOW).ok).toBe(true);
  });

  it('an expired plan: any day after its start up to now (the base is now, #779)', () => {
    const expired = { ...MANUAL, status: 'EXPIRED', currentPeriodEnd: endOf('2026-11-30') };
    expect(endCorrection(expired, endOf('2026-12-05'), NOW).ok).toBe(true);
    expect(endCorrection(expired, endOf('2026-12-08'), NOW).ok).toBe(false); // ends tonight: after now = an extension
  });

  it('a running store plan: the removed time comes off the credit', () => {
    const r = endCorrection(STORE, endOf('2027-03-22'), NOW);
    expect(r.ok && r.data.storeBonusMs).toBe(10 * DAY);
  });

  it('a running store plan moved back past its credit: credit 0, never negative', () => {
    const r = endCorrection(STORE, endOf('2027-01-01'), NOW);
    expect(r.ok && r.data.storeBonusMs).toBe(0);
  });

  it('a manual plan never gets a credit field', () => {
    const r = endCorrection({ ...MANUAL, storeBonusMs: 5 * DAY }, endOf('2027-03-12'), NOW);
    expect(r.ok && 'storeBonusMs' in r.data).toBe(false);
  });
});

describe('POST /api/subscriptions/[id]/extend with correction: true', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(NOW);
    mockDb.subscriptions.findById.mockResolvedValue({ ...MANUAL });
  });
  afterEach(() => jest.useRealTimers());

  it('moves the end back to a past day: EXPIRED, no Payment, no email, add-ons untouched, one history line', async () => {
    const res = await post({
      newEndDate: endOf('2026-12-01').toISOString(), correction: true,
      amount: 500000, method: 'PAYMENT_RECEIVED', sendEmail: true, description: 'Gia hạn nhầm',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, code: 'SUBSCRIPTION_END_CORRECTED' });
    expect(res.body.data.correctionDetails).toEqual({
      previousEndDate: '2027-04-11T16:59:59.999Z', newEndDate: '2026-12-01T16:59:59.999Z', daysRemoved: 131,
    });

    expect(mockPrisma.subscription.update).toHaveBeenCalledTimes(1);
    const { where, data } = mockPrisma.subscription.update.mock.calls[0][0];
    expect(where).toEqual({ id: 70 });
    expect(data.currentPeriodEnd.toISOString()).toBe('2026-12-01T16:59:59.999Z');
    expect(data.status).toBe('EXPIRED');
    expect(Object.keys(data).sort()).toEqual(['currentPeriodEnd', 'status', 'updatedAt']);

    expect(mockPrisma.payment.create).not.toHaveBeenCalled();
    expect(mockTx.payment.create).not.toHaveBeenCalled();
    expect(mockEmail).not.toHaveBeenCalled();
    expect(mockDb.merchantAddons.applyRenewal).not.toHaveBeenCalled();
    expect(mockDb.merchantAddons.renewalItems).not.toHaveBeenCalled();

    expect(mockDb.subscriptionActivities.create).toHaveBeenCalledTimes(1);
    const activity = mockDb.subscriptionActivities.create.mock.calls[0][0];
    expect(activity.type).toBe('subscription_end_corrected');
    expect(activity.description).toBe('Subscription end date corrected from 2027-04-11 to 2026-12-01 (131 days earlier)');
    expect(activity.metadata).toMatchObject({
      previousEndDate: '2027-04-11T16:59:59.999Z', newEndDate: '2026-12-01T16:59:59.999Z', daysRemoved: 131,
      status: 'EXPIRED', description: 'Gia hạn nhầm', source: 'admin_panel', category: 'billing',
    });
    expect(activity.metadata).not.toHaveProperty('amount');
    expect(activity.metadata).not.toHaveProperty('method');
  });

  it('undo a 30-day mistake: end back to 12/03/2027, still running', async () => {
    const res = await post({ newEndDate: endOf('2027-03-12').toISOString(), correction: true });
    expect(res.status).toBe(200);
    const data = mockPrisma.subscription.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('status');
    expect(mockDb.subscriptionActivities.create.mock.calls[0][0].description)
      .toBe('Subscription end date corrected from 2027-04-11 to 2027-03-12 (30 days earlier)');
  });

  it('a running App Store plan: store fields kept, credit lowered', async () => {
    mockDb.subscriptions.findById.mockResolvedValue({ ...STORE });
    const res = await post({ newEndDate: endOf('2027-03-22').toISOString(), correction: true });
    expect(res.status).toBe(200);
    const data = mockPrisma.subscription.update.mock.calls[0][0].data;
    expect(Object.keys(data).sort()).toEqual(['currentPeriodEnd', 'storeBonusMs', 'updatedAt']);
    expect(data.storeBonusMs).toBe(10 * DAY);
    expect(mockDb.subscriptionActivities.create.mock.calls[0][0].metadata).toMatchObject({ previousStoreBonusMs: 30 * DAY, storeBonusMs: 10 * DAY });
  });

  it('a later day with correction: 400 INVALID_DATE_RANGE, nothing written', async () => {
    const res = await post({ newEndDate: endOf('2027-05-01').toISOString(), correction: true });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_DATE_RANGE');
    expect(mockPrisma.subscription.update).not.toHaveBeenCalled();
    expect(mockDb.subscriptionActivities.create).not.toHaveBeenCalled();
  });

  it('before the period start: 400 INVALID_DATE_RANGE', async () => {
    const res = await post({ newEndDate: endOf('2026-08-01').toISOString(), correction: true });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_DATE_RANGE');
  });

  it('unknown subscription: 404', async () => {
    mockDb.subscriptions.findById.mockResolvedValue(null);
    const res = await post({ newEndDate: endOf('2027-03-12').toISOString(), correction: true });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('SUBSCRIPTION_NOT_FOUND');
  });

  it('bad date: 400 INVALID_DATE_FORMAT before anything else', async () => {
    const res = await post({ newEndDate: 'not a date', correction: true });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_DATE_FORMAT');
  });
});

describe('without the flag the route is unchanged', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(NOW);
    mockDb.subscriptions.findById.mockResolvedValue({ ...MANUAL });
  });
  afterEach(() => jest.useRealTimers());

  it('an earlier future day: 400 INVALID_EXTENSION_DURATION', async () => {
    const res = await post({ newEndDate: endOf('2027-03-12').toISOString() });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_EXTENSION_DURATION');
    expect(mockPrisma.subscription.update).not.toHaveBeenCalled();
  });

  it('a past day: 400 INVALID_END_DATE', async () => {
    const res = await post({ newEndDate: endOf('2026-12-01').toISOString() });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_END_DATE');
  });

  it('correction: "true" (a string) is not the flag', async () => {
    const res = await post({ newEndDate: endOf('2027-03-12').toISOString(), correction: 'true' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_EXTENSION_DURATION');
  });

  it('a later day still extends and writes the extension activity', async () => {
    const res = await post({ newEndDate: endOf('2027-05-11').toISOString(), method: 'ADMIN_EXTENSION', amount: 0, sendEmail: false });
    expect(res.status).toBe(200);
    expect(res.body.code).toBe('SUBSCRIPTION_EXTENDED_SUCCESS');
    expect(mockDb.subscriptionActivities.create.mock.calls[0][0].type).toBe('subscription_extended');
  });
});

describe('admin dialog day rules (subscription-dates)', () => {
  const end = '2027-04-11T16:59:59.999Z'; // 11/04/2027 23:59:59.999 VN

  it('a day before the current end day is a correction; that day and later are not', () => {
    expect(isEndCorrection('2027-04-10', end, NOW)).toBe(true);
    expect(isEndCorrection('2026-12-01', end, NOW)).toBe(true);
    expect(isEndCorrection('2027-04-11', end, NOW)).toBe(false);
    expect(isEndCorrection('2027-05-11', end, NOW)).toBe(false);
    expect(isEndCorrection('', end, NOW)).toBe(false);
  });

  it('an expired plan: days before Vietnam today are corrections, today extends', () => {
    const lapsed = '2026-11-30T16:59:59.999Z';
    expect(isEndCorrection('2026-12-07', lapsed, NOW)).toBe(true);
    expect(isEndCorrection('2026-12-08', lapsed, NOW)).toBe(false);
  });

  it('days removed are Vietnam days from the current end day', () => {
    expect(correctionDaysRemoved('2027-03-12', end)).toBe(30);
    expect(correctionDaysRemoved('2026-12-01', end)).toBe(131);
    expect(correctionDaysRemoved('2027-03-12', null)).toBe(0);
  });

  it('earliest pickable day is the Vietnam day the period started', () => {
    expect(correctionMinKey('2026-09-11T18:00:00.000Z')).toBe('2026-09-12'); // 01:00 VN on 12/09
    expect(correctionMinKey(null)).toBeUndefined();
  });
});
