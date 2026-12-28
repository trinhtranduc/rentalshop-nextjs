/**
 * Order search matches the order number, the customer phone, and the customer name.
 * It does not match the names of items on the order.
 *
 * #1852 Customer matches come from one merchant-scoped Customer query, and the order query uses
 * `customerId IN (…)`: five separate `customer` relation filters made Prisma join Customer five times
 * (ten full scans with the count) and stalled production on 28/12.
 */
const mockPrisma = { $queryRaw: jest.fn() };
jest.mock('../../../packages/database/src/client', () => ({ prisma: mockPrisma }));
jest.mock('@rentalshop/utils', () => ({
  removeVietnameseDiacritics: (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D'),
  normalizeStartDate: (d: any) => d,
  normalizeEndDate: (d: any) => d,
  formatFullName: (a: string, b: string) => [a, b].filter(Boolean).join(' '),
  parseProductImages: () => [],
}));

import { buildOrderSearchConditions } from '../../../packages/database/src/order';

const sqlText = (call: any[]) => (call[0] as any).strings?.join(' ') ?? (Array.isArray(call[0]) ? call[0].join(' ') : String(call[0]));
const customerQuery = () => mockPrisma.$queryRaw.mock.calls.find((call: any[]) => sqlText(call).includes('"Customer"'));
/** Every `customer` relation filter in the conditions (each one is a JOIN "Customer" in Prisma's SQL) */
const customerRelationFilters = (conditions: any[]) => conditions.filter((condition) => condition && 'customer' in condition);

describe('order search fields', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$queryRaw.mockImplementation(async () => []);
  });

  it('does not match item or product names', async () => {
    const conditions = await buildOrderSearchConditions('áo dài', 2);
    expect(conditions.some((condition) => JSON.stringify(condition).includes('orderItems'))).toBe(false);
    expect(conditions.some((condition) => JSON.stringify(condition).includes('productName'))).toBe(false);
    const productQuery = mockPrisma.$queryRaw.mock.calls.find((call: any[]) => sqlText(call).includes('"Product"'));
    expect(productQuery).toBeUndefined();
  });

  it('keeps the order number match', async () => {
    const conditions = await buildOrderSearchConditions('ORD-001-0057', 2);
    expect(conditions).toContainEqual({ orderNumber: { contains: 'ORD-001-0057', mode: 'insensitive' } });
  });
});

describe('#1852 customer matches without joining Customer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('matches phone and plain names in the one customer query, scoped to the merchant', async () => {
    mockPrisma.$queryRaw.mockImplementation(async () => []);
    await buildOrderSearchConditions('0912', 2);
    const call = customerQuery();
    expect(call).toBeDefined();
    const sql = sqlText(call as any[]);
    expect(sql).toContain('"phone" ILIKE');
    expect(sql).toContain('"firstName" ILIKE');
    expect(sql).toContain('"lastName" ILIKE');
    expect(sql).toContain('unaccent(');
    expect(JSON.stringify((call as any[]).slice(1))).toContain('%0912%');
  });

  it('uses customerId IN (…) and no customer relation filter when the customers are known', async () => {
    mockPrisma.$queryRaw.mockImplementation(async () => [{ id: 7 }, { id: 9 }]);
    const conditions = await buildOrderSearchConditions('Hồng Ngọc', 2);
    expect(customerRelationFilters(conditions)).toHaveLength(0);
    expect(conditions).toEqual([
      { orderNumber: { contains: 'Hồng Ngọc', mode: 'insensitive' } },
      { customerId: { in: [7, 9] } },
    ]);
  });

  it('keeps only the order number match when no customer matches', async () => {
    mockPrisma.$queryRaw.mockImplementation(async () => []);
    const conditions = await buildOrderSearchConditions('123456', 2);
    expect(conditions).toEqual([{ orderNumber: { contains: '123456', mode: 'insensitive' } }]);
  });

  it('falls back to ONE customer relation filter when the customer query fails', async () => {
    mockPrisma.$queryRaw.mockImplementation(async () => {
      throw new Error('function unaccent(text) does not exist');
    });
    const conditions = await buildOrderSearchConditions('Hồng', 2);
    const relations = customerRelationFilters(conditions);
    expect(relations).toHaveLength(1);
    expect(relations[0].customer.OR).toEqual(
      expect.arrayContaining([
        { phone: { contains: 'Hồng', mode: 'insensitive' } },
        { firstName: { contains: 'Hồng', mode: 'insensitive' } },
        { lastName: { contains: 'Hồng', mode: 'insensitive' } },
        { firstName: { contains: 'hong', mode: 'insensitive' } },
        { lastName: { contains: 'hong', mode: 'insensitive' } },
      ])
    );
    expect(conditions).toContainEqual({ orderNumber: { contains: 'Hồng', mode: 'insensitive' } });
    expect(conditions.some((condition) => condition && 'customerId' in condition)).toBe(false);
  });

  it('falls back to ONE customer relation filter plus the first 5000 ids when more than 5000 customers match', async () => {
    const rows = Array.from({ length: 5001 }, (_, i) => ({ id: i + 1 }));
    mockPrisma.$queryRaw.mockImplementation(async () => rows);
    const conditions = await buildOrderSearchConditions('0', 2);
    expect(customerRelationFilters(conditions)).toHaveLength(1);
    const ids = conditions.find((condition) => condition && 'customerId' in condition);
    expect(ids.customerId.in).toHaveLength(5000);
    expect(ids.customerId.in[0]).toBe(1);
    expect(conditions).toContainEqual({ orderNumber: { contains: '0', mode: 'insensitive' } });
  });
});
