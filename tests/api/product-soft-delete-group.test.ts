/**
 * #1305 rule 9: deleting variants and main products.
 * - the last variant takes the main product with it;
 * - deleting a main product deletes every variant, and one variant on an open order blocks all of it.
 */
import { softDeleteProducts, softDeleteGroup } from '../../apps/api/lib/product-soft-delete';

type Row = { id: number; groupId: number | null; deletedAt: Date | null };
let rows: Row[];
let groups: Array<{ id: number; deletedAt: Date | null }>;
let openOn: number[];

const inIds = (w: any, id: number) => w === undefined || (w.in ? w.in.includes(id) : w === id);
const client: any = {
  orderItem: { findMany: jest.fn(async ({ where }: any) => openOn.filter((id) => inIds(where.productId, id)).map((productId) => ({ productId }))) },
  product: {
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const r of rows) if (inIds(where.id, r.id) && r.deletedAt === null) { Object.assign(r, data); count++; }
      return { count };
    }),
    findMany: jest.fn(async ({ where }: any) =>
      rows.filter((r) =>
        inIds(where.id, r.id) &&
        (where.groupId === undefined ||
          (where.groupId.not === null ? r.groupId !== null : where.groupId.in ? where.groupId.in.includes(r.groupId) : r.groupId === where.groupId)) &&
        (where.deletedAt === undefined || (where.deletedAt === null ? r.deletedAt === null : true))
      ).map((r) => ({ id: r.id, groupId: r.groupId }))
    ),
  },
  productGroup: {
    updateMany: jest.fn(async ({ where, data }: any) => {
      for (const g of groups) if (inIds(where.id, g.id) && g.deletedAt === null) Object.assign(g, data);
      return { count: 1 };
    }),
  },
};

beforeEach(() => {
  rows = [
    { id: 1, groupId: 1, deletedAt: null },
    { id: 2, groupId: 1, deletedAt: null },
    { id: 3, groupId: null, deletedAt: null },
  ];
  groups = [{ id: 1, deletedAt: null }];
  openOn = [];
  jest.clearAllMocks();
});

describe('softDeleteProducts and groups (#1305)', () => {
  it('deleting one of two variants keeps the main product', async () => {
    await softDeleteProducts(client, [1]);
    expect(rows[0].deletedAt).not.toBeNull();
    expect(groups[0].deletedAt).toBeNull();
  });

  it('deleting the last variant deletes the main product', async () => {
    await softDeleteProducts(client, [1]);
    await softDeleteProducts(client, [2]);
    expect(groups[0].deletedAt).not.toBeNull();
  });

  it('a plain product delete does not touch groups', async () => {
    await softDeleteProducts(client, [3]);
    expect(client.productGroup.updateMany).not.toHaveBeenCalled();
  });

  it('a variant on an open order stays, and so does the group', async () => {
    openOn = [2];
    const res = await softDeleteProducts(client, [1, 2]);
    expect(res.blockedIds).toEqual([2]);
    expect(groups[0].deletedAt).toBeNull();
  });

  it('softDeleteGroup deletes every variant and the group', async () => {
    const res = await softDeleteGroup(client, 1);
    expect(res.deletedIds.sort()).toEqual([1, 2]);
    expect(rows.slice(0, 2).every((r) => r.deletedAt)).toBe(true);
    expect(groups[0].deletedAt).not.toBeNull();
  });

  it('softDeleteGroup deletes nothing when one variant is on an open order', async () => {
    openOn = [2];
    const res = await softDeleteGroup(client, 1);
    expect(res.deletedIds).toEqual([]);
    expect(res.blockedIds).toEqual([2]);
    expect(rows.every((r) => r.deletedAt === null)).toBe(true);
    expect(groups[0].deletedAt).toBeNull();
  });
});
