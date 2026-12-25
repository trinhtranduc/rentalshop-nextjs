/**
 * #1831 authenticateRequest runs an OUTLET_ADMIN request in the granted outlet named by `X-Active-Outlet-Id`, and keeps the
 * home outlet in `homeOutletId` so user management still reaches the whole grant.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

const mockDb: any = {
  users: { findById: jest.fn() },
  userOutletGrants: { workOutletIds: jest.fn() },
  sessions: { getSessionStatus: jest.fn(async () => 'active') },
};
jest.mock('@rentalshop/database', () => ({ db: mockDb, prisma: {} }));
jest.mock('../../packages/database/src/client', () => ({ prisma: {} }));
jest.mock('@rentalshop/utils', () => ({
  PlanLimitError: class PlanLimitError extends Error {},
  ResponseBuilder: { error: (code: string) => ({ success: false, code, message: code, error: code }) },
  removeVietnameseDiacritics: (s: string) => s,
}));
const mockVerifyTokenSimple = jest.fn();
jest.mock('../../packages/auth/src/jwt', () => ({
  verifyTokenSimple: (...args: any[]) => mockVerifyTokenSimple(...args),
  isTokenExpired: () => false,
}));
jest.mock('@rentalshop/auth', () => ({ ROLE_PERMISSIONS: {} }));

import { authenticateRequest, getUserScope } from '../../packages/auth/src/core';

const request = (outlet?: string): any => ({
  headers: { get: (h: string) => (h === 'authorization' ? 'Bearer t0k3n' : h.toLowerCase() === 'x-active-outlet-id' ? outlet ?? null : null) },
});

const asUser = (role: string) => {
  mockVerifyTokenSimple.mockResolvedValue({ id: 8, email: 'a@x', role, merchantId: 2, outletId: 1 });
  mockDb.users.findById.mockResolvedValue({ id: 8, role, isActive: true, merchantId: 2, outletId: 1, outlet: { id: 1, isActive: true } });
};

describe('active outlet of an OUTLET_ADMIN in authenticateRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.userOutletGrants.workOutletIds.mockResolvedValue([3, 5]);
  });

  it('a granted outlet becomes the outlet of the request and of userScope; the home outlet stays in homeOutletId', async () => {
    asUser('OUTLET_ADMIN');
    const r: any = await authenticateRequest(request('3'), { skipSubscriptionCheck: true });
    expect(r.success).toBe(true);
    expect(r.user.outletId).toBe(3);
    expect(r.user.homeOutletId).toBe(1);
    expect(getUserScope(r.user)).toMatchObject({ merchantId: 2, outletId: 3 });
  });

  it('without the header the admin stays home and homeOutletId is not set', async () => {
    asUser('OUTLET_ADMIN');
    const r: any = await authenticateRequest(request(), { skipSubscriptionCheck: true });
    expect(r.user.outletId).toBe(1);
    expect(r.user.homeOutletId).toBeUndefined();
    expect(mockDb.userOutletGrants.workOutletIds).not.toHaveBeenCalled();
  });

  it('an outlet outside the grant is 403 OUTLET_OUTSIDE_GRANT', async () => {
    asUser('OUTLET_ADMIN');
    const r: any = await authenticateRequest(request('9'), { skipSubscriptionCheck: true });
    expect(r.success).toBe(false);
    expect(r.response.status).toBe(403);
    expect(r.response.body.code).toBe('OUTLET_OUTSIDE_GRANT');
  });

  it('the owner still ignores the header', async () => {
    asUser('MERCHANT');
    const r: any = await authenticateRequest(request('3'), { skipSubscriptionCheck: true });
    expect(r.user.outletId).toBe(1);
    expect(mockDb.userOutletGrants.workOutletIds).not.toHaveBeenCalled();
  });
});
