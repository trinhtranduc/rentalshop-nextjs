import { prisma } from './client';

/**
 * #1763 Outlets an OUTLET_ADMIN manages users in, beyond the home `User.outletId`.
 * The grant is `outletId` + these rows (the rules live in `apps/api/lib/outlet-grants.ts`). No row = one outlet.
 */
export const userOutletGrants = {
  /** Extra outlet ids per user id; users without rows are absent from the map */
  async extraOutletIds(userIds: number[]): Promise<Map<number, number[]>> {
    const ids = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
    const map = new Map<number, number[]>();
    if (ids.length === 0) return map;
    const rows = await prisma.userOutletGrant.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, outletId: true },
      orderBy: { outletId: 'asc' },
    });
    for (const row of rows) {
      const list = map.get(row.userId) ?? [];
      list.push(row.outletId);
      map.set(row.userId, list);
    }
    return map;
  },

  /** `{ id, name }` of the given outlets, sorted by id (for the signed-in OUTLET_ADMIN's profile) */
  async outletNames(outletIds: number[]): Promise<Array<{ id: number; name: string }>> {
    const ids = Array.from(new Set(outletIds.filter((id) => Number.isInteger(id) && id > 0)));
    if (ids.length === 0) return [];
    return prisma.outlet.findMany({ where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { id: 'asc' } });
  },

  /** The user's extra outlets become exactly `outletIds` (an empty list removes them all) */
  async replaceExtraOutlets(userId: number, outletIds: number[]): Promise<void> {
    const ids = Array.from(new Set(outletIds));
    await prisma.$transaction([
      prisma.userOutletGrant.deleteMany({ where: { userId } }),
      ...(ids.length > 0 ? [prisma.userOutletGrant.createMany({ data: ids.map((outletId) => ({ userId, outletId })) })] : []),
    ]);
  },
};
