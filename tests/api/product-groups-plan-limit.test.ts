/**
 * #1305 rule 30: a main product with N variants adds N products to the plan count. The whole create is refused when
 * `current + N` passes the limit (never a half-created group). With no `adding` the check is the old one.
 */
const mockPrisma: any = { merchant: { findUnique: jest.fn() }, plan: { findUnique: jest.fn() } };
const mockDb: any = { planLimitAddons: { calculateTotal: jest.fn() } };
let counts = { outlets: 1, users: 1, products: 8, customers: 1, orders: 1 };
jest.mock('@rentalshop/database', () => ({ prisma: mockPrisma, db: mockDb }));
jest.mock('../../packages/utils/src/core/validation/entity-counts', () => ({
  getCurrentEntityCounts: jest.fn(async () => counts),
}));
jest.mock('../../packages/utils/src/core/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { validatePlanLimits } from '../../packages/utils/src/core/validation/plan-limits';

const withProductLimit = (products: number) => {
  mockPrisma.merchant.findUnique.mockResolvedValue({
    id: 2,
    subscription: { id: 1, planId: 1, status: 'active', plan: { id: 1, name: 'Basic', limits: { products }, features: [] } },
  });
  mockDb.planLimitAddons.calculateTotal.mockResolvedValue({ outlets: 0, users: 0, products: 0, customers: 0, orders: 0 });
};

describe('plan limit counts every variant (#1305)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    counts = { outlets: 1, users: 1, products: 8, customers: 1, orders: 1 };
  });

  it('8 of 10 products: a main product with 2 variants fits, 3 does not', async () => {
    withProductLimit(10);
    expect((await validatePlanLimits(2, 'products', 2)).isValid).toBe(true);
    const three = await validatePlanLimits(2, 'products', 3);
    expect(three.isValid).toBe(false);
    expect(three.error).toBe('PLAN_LIMIT_EXCEEDED');
  });

  it('without a count it is the old check: 8 of 10 allows one more, 10 of 10 does not', async () => {
    withProductLimit(10);
    expect((await validatePlanLimits(2, 'products')).isValid).toBe(true);
    counts.products = 10;
    expect((await validatePlanLimits(2, 'products')).isValid).toBe(false);
  });

  it('exactly to the limit is allowed', async () => {
    withProductLimit(10);
    expect((await validatePlanLimits(2, 'products', 2)).isValid).toBe(true);
    counts.products = 9;
    expect((await validatePlanLimits(2, 'products', 2)).isValid).toBe(false);
  });

  it('unlimited (-1) always allows', async () => {
    withProductLimit(-1);
    expect((await validatePlanLimits(2, 'products', 50)).isValid).toBe(true);
  });
});
