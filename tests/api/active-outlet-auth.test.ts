/**
 * #1829 authenticateRequest runs a staff / kho request in the outlet named by `X-Active-Outlet-Id` when it is granted,
 * answers 403 OUTLET_OUTSIDE_GRANT when it is not, and leaves every request without the header (installed apps) as it was.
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

describe('active outlet in authenticateRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.userOutletGrants.workOutletIds.mockResolvedValue([3, 5]);
  });

  it('a request without the header keeps the home outlet and never reads the grant (installed apps)', async () => {
    asUser('OUTLET_STAFF');
    const r: any = await authenticateRequest(request(), { skipSubscriptionCheck: true });
    expect(r.success).toBe(true);
    expect(r.user.outletId).toBe(1);
    expect(mockDb.userOutletGrants.workOutletIds).not.toHaveBeenCalled();
  });

  it('a granted outlet becomes the outlet of the request, and so of userScope', async () => {
    asUser('OUTLET_STAFF');
    const r: any = await authenticateRequest(request('3'), { skipSubscriptionCheck: true });
    expect(r.success).toBe(true);
    expect(r.user.outletId).toBe(3);
    expect(getUserScope(r.user)).toMatchObject({ merchantId: 2, outletId: 3 });
    expect(mockDb.userOutletGrants.workOutletIds).toHaveBeenCalledWith(8);
  });

  it('an outlet outside the grant is 403 OUTLET_OUTSIDE_GRANT', async () => {
    asUser('OUTLET_INVENTORY');
    const r: any = await authenticateRequest(request('9'), { skipSubscriptionCheck: true });
    expect(r.success).toBe(false);
    expect(r.response.status).toBe(403);
    expect(r.response.body.code).toBe('OUTLET_OUTSIDE_GRANT');
  });

  it('the home outlet in the header is allowed without a grant lookup', async () => {
    asUser('OUTLET_STAFF');
    const r: any = await authenticateRequest(request('1'), { skipSubscriptionCheck: true });
    expect(r.user.outletId).toBe(1);
    expect(mockDb.userOutletGrants.workOutletIds).not.toHaveBeenCalled();
  });

  it('other roles ignore the header', async () => {
    for (const role of ['OUTLET_ADMIN', 'MERCHANT']) {
      asUser(role);
      const r: any = await authenticateRequest(request('3'), { skipSubscriptionCheck: true });
      expect(r.success).toBe(true);
      expect(r.user.outletId).toBe(1);
    }
    expect(mockDb.userOutletGrants.workOutletIds).not.toHaveBeenCalled();
  });
});
