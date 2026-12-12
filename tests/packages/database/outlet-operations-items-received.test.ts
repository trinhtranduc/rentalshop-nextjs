/**
 * #1744 — with `splitReceived` (client capability `items-received`) the rentals whose items came back leave the
 * return lists and get their own list. Without it the queries are the ones installed apps get today.
 */
const mockPrisma = {
  order: { findMany: jest.fn(), count: jest.fn(), aggregate: jest.fn() },
  outlet: { findMany: jest.fn() },
};
jest.mock('../../../packages/database/src/client', () => ({ prisma: mockPrisma }));

import { getOutletOperations } from '../../../packages/database/src/outlet-operations';

const start = new Date('2026-12-03T17:00:00.000Z');
const end = new Date('2026-12-04T16:59:59.999Z');
const soonEnd = new Date('2026-12-07T16:59:59.999Z');
const tomorrowStart = new Date('2026-12-04T17:00:00.000Z');
const tomorrowEnd = new Date('2026-12-05T16:59:59.999Z');
const query = { outletIds: [1], start, end, soonEnd, includeCash: true, tomorrowStart, tomorrowEnd };

function pickupedWheres() {
  return mockPrisma.order.findMany.mock.calls.map(([args]) => args.where).filter((w: any) => w.status === 'PICKUPED');
}

describe('getOutletOperations items received (#1744)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.order.findMany.mockResolvedValue([{ id: 1 }]);
    mockPrisma.order.count.mockResolvedValue(1);
    mockPrisma.order.aggregate.mockResolvedValue({ _sum: {}, _count: { _all: 0 } });
  });

  it('old clients: no itemsReceived list, return lists unchanged', async () => {
    const ops: any = await getOutletOperations(query);
    expect(ops).not.toHaveProperty('itemsReceived');
    for (const where of pickupedWheres()) expect(where).not.toHaveProperty('itemsReceivedAt');
  });

  it('S8: capable clients: return lists skip received rentals, which are listed apart (oldest first)', async () => {
    const ops: any = await getOutletOperations({ ...query, splitReceived: true });
    const wheres = pickupedWheres();
    const returnLists = wheres.filter((w: any) => w.returnPlanAt);
    expect(returnLists).toHaveLength(4); // today, late, soon, tomorrow
    for (const where of returnLists) expect(where.itemsReceivedAt).toBeNull();
    const receivedCall = mockPrisma.order.findMany.mock.calls.find(([args]) => args.where.itemsReceivedAt?.not === null);
    expect(receivedCall[0].where).toEqual(expect.objectContaining({ status: 'PICKUPED', orderType: 'RENT', deletedAt: null }));
    expect(receivedCall[0].orderBy).toEqual({ itemsReceivedAt: 'asc' });
    expect(ops.itemsReceived).toEqual({ count: 1, orders: [{ id: 1 }] });
  });

  it('money due back today still counts received rentals (the collateral is not back yet)', async () => {
    await getOutletOperations({ ...query, splitReceived: true });
    const aggregateWheres = mockPrisma.order.aggregate.mock.calls.map(([args]) => args.where);
    const dueToday = aggregateWheres.find((w: any) => w.returnPlanAt?.gte === start);
    expect(dueToday).toBeDefined();
    expect(dueToday).not.toHaveProperty('itemsReceivedAt');
  });

  it('rows carry the received fields and the return note', async () => {
    await getOutletOperations({ ...query, splitReceived: true });
    const select = mockPrisma.order.findMany.mock.calls[0][0].select;
    expect(select).toEqual(expect.objectContaining({ itemsReceivedAt: true, itemsReceivedByName: true, itemsComplete: true, returnNotes: true }));
  });
});
