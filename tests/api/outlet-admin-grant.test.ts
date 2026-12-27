/**
 * #1763 An OUTLET_ADMIN manages users (create, edit, list) in the outlets the merchant granted: the home outlet plus
 * the extra outlets stored in UserOutletGrant. Only a MERCHANT (or platform ADMIN / OPS) sets them, with
 * `managedOutletIds`. Without extra rows every route answers as before.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any, routeCtx?: any) => handler(request, { ...ctx, ...(routeCtx || {}) }),
  hashPassword: async (plain: string) => `hashed:${plain}`,
}));

// Extra outlets per user id (the grant store)
const EXTRAS = new Map<number, number[]>();
const mockDb = {
  users: {
    findById: jest.fn(),
    update: jest.fn(),
    create: jest.fn(),
    search: jest.fn(),
    getStats: jest.fn().mockResolvedValue(2),
  },
  sessions: { invalidateAllUserSessions: jest.fn() },
  outlets: { findById: jest.fn() },
  merchants: { findById: jest.fn() },
  userOutletGrants: {
    extraOutletIds: jest.fn(async (ids: number[]) => new Map(ids.filter((id) => EXTRAS.has(id)).map((id) => [id, EXTRAS.get(id)!]))),
    replaceExtraOutlets: jest.fn(async (userId: number, ids: number[]) => {
      if (ids.length) EXTRAS.set(userId, [...ids]);
      else EXTRAS.delete(userId);
    }),
  },
};
jest.mock('@rentalshop/database', () => ({ db: mockDb, prisma: {} }));

const coerce = {
  safeParse: (data: any) => ({
    success: true,
    data: {
      ...data,
      merchantId: data.merchantId ? Number(data.merchantId) : undefined,
      outletId: data.outletId ? Number(data.outletId) : undefined,
    },
  }),
};
jest.mock('@rentalshop/utils', () => ({
  userUpdateSchema: coerce,
  userCreateSchema: coerce,
  usersQuerySchema: coerce,
  resolveUsersIsActiveFilter: () => undefined,
  handleApiError: (e: any) => ({ response: { success: false, message: String(e) }, statusCode: 500 }),
  ResponseBuilder: {
    error: (code: string) => ({ success: false, code, message: code, error: code }),
    validationError: (e: any) => ({ success: false, code: 'VALIDATION_ERROR', error: e }),
  },
}));
jest.mock('@rentalshop/utils/server', () => ({
  checkPlanLimitIfNeeded: async () => null,
  createAuditHelper: () => ({ logCreate: () => Promise.resolve(), logUpdate: () => Promise.resolve(), logDelete: () => Promise.resolve() }),
}));

import { GET as getOne, PUT as putOne } from '../../apps/api/app/api/users/[id]/route';
import { GET as list, POST as create } from '../../apps/api/app/api/users/route';

// Merchant 2 owns outlets 1, 3 and 5; merchant 99 owns outlet 7
const OUTLET_MERCHANT: Record<number, number> = { 1: 2, 3: 2, 5: 2, 7: 99 };
const USERS: Record<number, any> = {
  10: { id: 10, email: 'owner@m2', role: 'MERCHANT', merchantId: 2, outletId: null, isActive: true, password: 'h' },
  11: { id: 11, email: 'staff@o1', role: 'OUTLET_STAFF', merchantId: 2, outletId: 1, isActive: true, password: 'h' },
  12: { id: 12, email: 'staff@o3', role: 'OUTLET_STAFF', merchantId: 2, outletId: 3, isActive: true, password: 'h' },
  13: { id: 13, email: 'admin@o1', role: 'OUTLET_ADMIN', merchantId: 2, outletId: 1, isActive: true, password: 'h' },
  14: { id: 14, email: 'staff@o5', role: 'OUTLET_STAFF', merchantId: 2, outletId: 5, isActive: true, password: 'h' },
};

const merchant = { user: { id: 10, role: 'MERCHANT', email: 'owner@m2' }, userScope: { merchantId: 2 } };
// The token says outlet 1 only; the grant comes from the database
const outletAdmin = { user: { id: 13, role: 'OUTLET_ADMIN', email: 'admin@o1' }, userScope: { merchantId: 2, outletId: 1 } };

const params = (id: number) => ({ params: { id: String(id) } });
const req = (body?: any, query = ''): any => ({ url: `http://localhost/api/users${query}`, headers: { get: () => null }, json: async () => body });
const lastFilters = () => mockDb.users.search.mock.calls[mockDb.users.search.mock.calls.length - 1][0];
const newStaff = (outletId?: number, extra: any = {}) => ({
  firstName: 'Lan', lastName: 'Le', email: 'lan@x.vn', password: 'secret123', role: 'OUTLET_STAFF', ...(outletId ? { outletId } : {}), ...extra,
});

describe('#1763 outlet admin grants', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    EXTRAS.clear();
    ctx = merchant;
    mockDb.users.findById.mockImplementation(async (id: number) => (USERS[id] ? { ...USERS[id] } : null));
    // Like Prisma: keys left undefined do not change the row
    mockDb.users.update.mockImplementation(async (id: number, data: any) => ({
      ...USERS[id],
      ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
    }));
    mockDb.users.create.mockImplementation(async (data: any) => ({ id: 30, ...data }));
    mockDb.users.search.mockResolvedValue({ data: [], total: 0, page: 1, limit: 20, hasMore: false, totalPages: 0 });
    mockDb.outlets.findById.mockImplementation(async (id: number) =>
      OUTLET_MERCHANT[id] ? { id, merchantId: OUTLET_MERCHANT[id], isActive: true } : null
    );
  });

  describe('no extra outlets: same answers as before (1)', () => {
    it('an outlet admin cannot create a user on another outlet', async () => {
      ctx = outletAdmin;
      const res: any = await create(req(newStaff(3)));
      expect(res.status).toBe(403);
      expect(mockDb.users.create).not.toHaveBeenCalled();
    });

    it('an outlet admin lists its own outlet only', async () => {
      ctx = outletAdmin;
      await list(req(undefined, '?outletId=3'));
      expect(lastFilters().outletId).toBe(1);
      expect(lastFilters().outletIds).toBeUndefined();
    });

    it('an outlet admin creating a user without outletId still uses its home outlet', async () => {
      ctx = outletAdmin;
      const res: any = await create(req(newStaff()));
      expect(res.status).toBe(201);
      expect(mockDb.users.create.mock.calls[0][0].outletId).toBe(1);
    });
  });

  describe('merchant sets the grant (2, 3, 4)', () => {
    it('stores the outlets beyond the home outlet when a merchant creates an outlet admin', async () => {
      const res: any = await create(req(newStaff(1, { role: 'OUTLET_ADMIN', managedOutletIds: [1, 3] })));
      expect(res.status).toBe(201);
      expect(mockDb.userOutletGrants.replaceExtraOutlets).toHaveBeenCalledWith(30, [3]);
      expect(res.body.data.managedOutletIds).toEqual([1, 3]);
    });

    it('refuses a list without the home outlet, with an outlet of another merchant, or empty', async () => {
      for (const ids of [[3], [1, 7], [], ['x']]) {
        const res: any = await create(req(newStaff(1, { role: 'OUTLET_ADMIN', managedOutletIds: ids })));
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('MANAGED_OUTLETS_INVALID');
      }
      expect(mockDb.users.create).not.toHaveBeenCalled();
    });

    it('refuses the list for a user whose role has no grant', async () => {
      const res: any = await create(req(newStaff(1, { role: 'MERCHANT', managedOutletIds: [1, 3] })));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('MANAGED_OUTLETS_INVALID');
    });

    it('#1829 stores the list for a staff user the merchant creates', async () => {
      const res: any = await create(req(newStaff(1, { managedOutletIds: [1, 3] })));
      expect(res.status).toBe(201);
      expect(mockDb.userOutletGrants.replaceExtraOutlets).toHaveBeenCalledWith(30, [3]);
      expect(res.body.data.managedOutletIds).toEqual([1, 3]);
    });

    it('replaces the grant on update and answers it', async () => {
      const res: any = await putOne(req({ managedOutletIds: [1, 3, 5] }), params(13));
      expect(res.status).toBe(200);
      expect(EXTRAS.get(13)).toEqual([3, 5]);
      expect(res.body.data.managedOutletIds).toEqual([1, 3, 5]);
    });

    it('keeps the extra outlets when the body has no managedOutletIds (old clients)', async () => {
      EXTRAS.set(13, [3]);
      const res: any = await putOne(req({ firstName: 'Minh' }), params(13));
      expect(res.status).toBe(200);
      expect(mockDb.userOutletGrants.replaceExtraOutlets).not.toHaveBeenCalled();
      expect(res.body.data.managedOutletIds).toEqual([1, 3]);
    });

    it('removes the extra outlets when the user changes role (an admin grant does not carry to staff)', async () => {
      EXTRAS.set(13, [3]);
      const res: any = await putOne(req({ role: 'OUTLET_STAFF' }), params(13));
      expect(res.status).toBe(200);
      expect(EXTRAS.has(13)).toBe(false);
      expect(res.body.data.managedOutletIds).toEqual([1]);
    });
  });

  describe('outlet admin with a grant of outlets 1 and 3 (5, 6, 9, 10, 12)', () => {
    beforeEach(() => {
      EXTRAS.set(13, [3]);
      ctx = outletAdmin;
    });

    it('creates a staff member on a granted outlet', async () => {
      const res: any = await create(req(newStaff(3)));
      expect(res.status).toBe(201);
      expect(mockDb.users.create.mock.calls[0][0].outletId).toBe(3);
    });

    it('cannot create on an outlet outside the grant', async () => {
      const res: any = await create(req(newStaff(5)));
      expect(res.status).toBe(403);
      expect(mockDb.users.create).not.toHaveBeenCalled();
    });

    it('cannot send managedOutletIds, for itself or anyone', async () => {
      const self: any = await putOne(req({ managedOutletIds: [1, 3, 5] }), params(13));
      expect(self.status).toBe(403);
      const other: any = await create(req(newStaff(1, { role: 'OUTLET_ADMIN', managedOutletIds: [1] })));
      expect(other.status).toBe(403);
      expect(mockDb.users.create).not.toHaveBeenCalled();
      expect(mockDb.userOutletGrants.replaceExtraOutlets).not.toHaveBeenCalled();
    });

    it('reads and edits a staff member of a granted outlet, not of other outlets', async () => {
      expect(((await getOne(req(), params(12))) as any).status).toBe(200);
      expect(((await getOne(req(), params(14))) as any).status).toBe(404);
      expect(((await putOne(req({ firstName: 'An' }), params(12))) as any).status).toBe(200);
      expect(((await putOne(req({ firstName: 'An' }), params(14))) as any).status).toBe(404); // out of scope = not found
    });

    it('never moves a staff member on update; an outlet outside the grant is still refused', async () => {
      const res: any = await putOne(req({ outletId: 3 }), params(11));
      expect(res.status).toBe(200);
      expect(mockDb.users.update.mock.calls[0][1]).not.toHaveProperty('outletId');
      expect(res.body.data.outletId).toBe(1);
      expect(((await putOne(req({ outletId: 5 }), params(11))) as any).status).toBe(403);
    });

    it("old Android locking a granted outlet's staff (it sends the caller's own outletId) keeps them on their outlet", async () => {
      // SettingsScreens.kt:326 on main-real: updateUser(id, first, last, role, !isActive, SessionStore.outletId)
      const res: any = await putOne(req({ firstName: 'Staff', lastName: 'O3', role: 'OUTLET_STAFF', isActive: false, outletId: 1 }), params(12));
      expect(res.status).toBe(200);
      expect(res.body.data.outletId).toBe(3);
      expect(res.body.data.isActive).toBe(false);
    });

    it('lists the whole grant, or one granted outlet when asked', async () => {
      await list(req(undefined, ''));
      expect(lastFilters().outletIds).toEqual([1, 3]);
      expect(lastFilters().merchantId).toBe(2);
      await list(req(undefined, '?outletId=3'));
      expect(lastFilters().outletId).toBe(3);
      await list(req(undefined, '?outletId=5'));
      expect(lastFilters().outletIds).toEqual([1, 3]);
      expect(lastFilters().outletId).toBeUndefined();
    });

    it('reads the grant from the database, not from the token', async () => {
      await list(req(undefined, ''));
      expect(mockDb.userOutletGrants.extraOutletIds).toHaveBeenCalledWith([13]);
    });
  });

  describe('outlet staff are unchanged (8)', () => {
    it('a staff member keeps one outlet even if rows exist for it', async () => {
      EXTRAS.set(11, [3]);
      ctx = { user: { id: 11, role: 'OUTLET_STAFF', email: 'staff@o1' }, userScope: { merchantId: 2, outletId: 1 } };
      await list(req(undefined, ''));
      expect(lastFilters().outletId).toBe(1);
      expect(lastFilters().outletIds).toBeUndefined();
    });
  });
});
