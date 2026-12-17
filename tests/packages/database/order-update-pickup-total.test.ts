/**
 * #1762: a rented order edited after hand-over (PUT /api/orders/{id} with a new totalAmount, no status) must
 * keep the total collected at hand-over in `pickupTotalAmount`. Orders handed over before #505 have it null, and
 * the apps and the Nhận trả math read the extra rent as `totalAmount - pickupTotalAmount`; with it null the change
 * of the edit is lost.
 *
 * Runs the real updateOrder on an in-memory order and reads what it writes.
 */
type OldOrder = {
  orderType: string;
  status: string;
  totalAmount: number;
  pickupTotalAmount: number | null;
  outletId: number;
  pickedUpAt: Date | null;
  returnedAt: Date | null;
  orderItems: Array<{ productId: number; quantity: number }>;
};

let oldOrder: OldOrder;

const mockPrisma = {
  order: {
    findUnique: jest.fn(async () => ({ ...oldOrder })),
    update: jest.fn(async ({ data }: any) => ({
      id: 122, orderNumber: '386959', orderType: oldOrder.orderType, status: data.status ?? oldOrder.status,
      outletId: oldOrder.outletId, orderItems: [], payments: [],
    })),
  },
  product: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null), update: jest.fn(async () => ({})) },
  productPricingOption: { findMany: jest.fn(async () => []) },
  outlet: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id })) },
  outletStock: {
    findUnique: jest.fn(async () => null),
    findMany: jest.fn(async () => []),
    create: jest.fn(async ({ data }: any) => ({ id: 1, ...data })),
    update: jest.fn(async () => ({})),
  },
};
jest.mock('../../../packages/database/src/client', () => ({ prisma: mockPrisma }));
jest.mock('@rentalshop/utils', () => ({
  removeVietnameseDiacritics: (s: string) => s,
  normalizeStartDate: (d: any) => d,
  normalizeEndDate: (d: any) => d,
  formatFullName: (a: string, b: string) => [a, b].filter(Boolean).join(' '),
  parseProductImages: (v: any) => (Array.isArray(v) ? v : []),
  REVENUE_PLAN_SELECT: {},
}));

import { updateOrder } from '../../../packages/database/src/order';

function order(patch: Partial<OldOrder> = {}): OldOrder {
  return {
    orderType: 'RENT', status: 'PICKUPED', totalAmount: 300000, pickupTotalAmount: null, outletId: 1,
    pickedUpAt: new Date('2026-12-01T03:00:00Z'), returnedAt: null, orderItems: [], ...patch,
  };
}

/** The `data` the order row was updated with */
function written(): Record<string, any> {
  expect(mockPrisma.order.update).toHaveBeenCalledTimes(1);
  return (mockPrisma.order.update.mock.calls[0] as any[])[0].data;
}

describe('pickupTotalAmount of a rented order that is edited (#1762)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('stores the old total when a handed-over order with no hand-over total is edited to a new total', async () => {
    oldOrder = order();
    await updateOrder(122, { totalAmount: 500000 } as any);
    expect(written().pickupTotalAmount).toBe(300000);
    expect(written().totalAmount).toBe(500000);
  });

  it('does the same for an old Gia hạn body (status PICKUPED sent again, same status)', async () => {
    oldOrder = order();
    await updateOrder(122, { status: 'PICKUPED', totalAmount: 500000 } as any);
    expect(written().pickupTotalAmount).toBe(300000);
  });

  it('leaves a hand-over total that is already set', async () => {
    oldOrder = order({ pickupTotalAmount: 280000 });
    await updateOrder(122, { totalAmount: 500000 } as any);
    expect(written()).not.toHaveProperty('pickupTotalAmount');
  });

  it('leaves it when the total did not change', async () => {
    oldOrder = order();
    await updateOrder(122, { totalAmount: 300000 } as any);
    expect(written()).not.toHaveProperty('pickupTotalAmount');
  });

  it('leaves it when no total is sent', async () => {
    oldOrder = order();
    await updateOrder(122, { notes: 'x' } as any);
    expect(written()).not.toHaveProperty('pickupTotalAmount');
  });

  it('leaves a booked (RESERVED) order alone: the total is not collected yet', async () => {
    oldOrder = order({ status: 'RESERVED', pickedUpAt: null });
    await updateOrder(122, { totalAmount: 500000 } as any);
    expect(written()).not.toHaveProperty('pickupTotalAmount');
  });

  it('leaves the return itself alone (PICKUPED -> RETURNED with a total)', async () => {
    oldOrder = order();
    await updateOrder(122, { status: 'RETURNED', totalAmount: 500000 } as any);
    expect(written()).not.toHaveProperty('pickupTotalAmount');
  });

  it('keeps the #505 rule: RESERVED -> PICKUPED records the total collected at hand-over', async () => {
    oldOrder = order({ status: 'RESERVED', pickedUpAt: null });
    await updateOrder(122, { status: 'PICKUPED', totalAmount: 320000 } as any);
    expect(written().pickupTotalAmount).toBe(320000);
  });

  it('leaves a sale alone', async () => {
    oldOrder = order({ orderType: 'SALE', status: 'COMPLETED' });
    await updateOrder(122, { totalAmount: 500000 } as any);
    expect(written()).not.toHaveProperty('pickupTotalAmount');
  });
});
