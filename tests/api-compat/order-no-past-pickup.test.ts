/**
 * #1684 POST /api/orders on the real route and the real `db.orders` over an in-memory table (same harness as the order-create
 * golden). "Now" is 8 Oct 2026 12:00 in Vietnam. No rental for a Vietnam day before today. #1767: for every client, with or
 * without `X-Client-Capabilities: no-past-orders` (installed apps before #1685, direct calls); the shop setting is read only
 * when the order would be refused. Run under TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { AUTH, createDb, createOrderTable, NOW, RENT_BODY } from './order-create-scenarios';
import { freezeClock, loadRoute, quietly, request, type StoreHolder, THIS_ROOT } from './load-route';

const CAP = { 'X-Client-Capabilities': 'no-past-orders' };
const rent = (pickupPlanAt: string, returnPlanAt: string) => ({ ...RENT_BODY, pickupPlanAt, returnPlanAt });

async function post(payload: any, headers: Record<string, string> = {}, settings: unknown = null) {
  const holder: StoreHolder = { db: null, prisma: null };
  return quietly(async () => {
    const table = createOrderTable();
    const { POST } = loadRoute('orders', holder, THIS_ROOT);
    const settingsReads: unknown[] = [];
    (table.prisma as any).merchant = {
      findUnique: async (args: unknown) => {
        settingsReads.push(args);
        return { settings };
      },
    };
    holder.prisma = table.prisma;
    holder.db = createDb(THIS_ROOT, table.prisma, { currency: 'VND', timezone: 'Asia/Ho_Chi_Minh' });
    jest.setSystemTime(NOW);
    const res = await POST(request('/api/orders', { body: payload, headers }), AUTH);
    return { res, count: table.count(), settingsReads };
  });
}

beforeAll(() => freezeClock(NOW));
afterAll(() => jest.useRealTimers());

describe('a client with the no-past-orders capability', () => {
  it('a rental that starts yesterday (7 Oct) is refused: 400 PICKUP_DATE_IN_PAST, nothing is stored', async () => {
    const { res, count } = await post(rent('2026-10-07T02:00:00.000Z', '2026-10-09T02:00:00.000Z'), CAP);
    expect(res.status).toBe(400);
    expect(res.body.code ?? res.body.error?.code).toBe('PICKUP_DATE_IN_PAST');
    expect(count).toBe(0);
  });

  it.each([
    ['today, the hour has passed (8 Oct 00:30 VN = 7 Oct 17:30Z)', '2026-10-07T17:30:00.000Z'],
    ['today 12:00 VN (now)', '2026-10-08T05:00:00.000Z'],
    ['today 23:59 VN', '2026-10-08T16:59:00.000Z'],
    ['tomorrow', '2026-10-09T02:00:00.000Z'],
  ])('%s: created', async (_name, pickup) => {
    const { res, count } = await post(rent(pickup, '2026-10-12T02:00:00.000Z'), CAP);
    expect(res.status).toBe(200);
    expect(count).toBe(1);
  });

  it('yesterday 23:59 VN (7 Oct 16:59Z) is still yesterday: refused', async () => {
    const { res } = await post(rent('2026-10-07T16:59:00.000Z', '2026-10-09T02:00:00.000Z'), CAP);
    expect(res.status).toBe(400);
  });
});

describe('#1767 every client: no capability header (installed apps before #1685, direct API calls)', () => {
  const NO_CAP: Array<[string, Record<string, string>]> = [
    ['no header', {}],
    ['other capabilities only', { 'X-Client-Capabilities': 'installments,block-pricing,branch-listing' }],
    ['an empty header', { 'X-Client-Capabilities': '' }],
  ];

  it.each(NO_CAP)('%s: a rental that starts yesterday is refused: 400 PICKUP_DATE_IN_PAST, nothing is stored', async (_name, headers) => {
    const { res, count, settingsReads } = await post(rent('2026-10-07T02:00:00.000Z', '2026-10-09T02:00:00.000Z'), headers);
    expect(res.status).toBe(400);
    expect(res.body.code ?? res.body.error?.code).toBe('PICKUP_DATE_IN_PAST');
    expect(count).toBe(0);
    // the setting is read with a narrow select (never db.merchants.findById, which does not load `settings`)
    expect(settingsReads).toEqual([expect.objectContaining({ select: { settings: true } })]);
  });

  it.each([
    ['yesterday 23:30 VN (7 Oct 16:30Z)', '2026-10-07T16:30:00.000Z', 400],
    ['UTC midnight of yesterday (7 Oct 00:00Z = 07:00 VN on 7 Oct)', '2026-10-07T00:00:00.000Z', 400],
    ['today 00:10 VN (7 Oct 17:10Z: the UTC date is still yesterday)', '2026-10-07T17:10:00.000Z', 200],
    ['UTC midnight of today (8 Oct 00:00Z = 07:00 VN today)', '2026-10-08T00:00:00.000Z', 200],
    ['today 08:00 VN, the hour has passed', '2026-10-08T01:00:00.000Z', 200],
    ['tomorrow', '2026-10-09T02:00:00.000Z', 200],
  ])('no header, %s -> %s', async (_name, pickup, status) => {
    const { res, count } = await post(rent(pickup, '2026-10-12T02:00:00.000Z'), {});
    expect(res.status).toBe(status);
    expect(count).toBe(status === 200 ? 1 : 0);
  });

  it('a same-day rental today is created', async () => {
    const { res, count } = await post(rent('2026-10-08T02:00:00.000Z', '2026-10-08T10:00:00.000Z'), {});
    expect(res.status).toBe(200);
    expect(count).toBe(1);
  });

  it('a pickup today or later reads no setting (no extra query on the usual path)', async () => {
    const { res, settingsReads } = await post(rent('2026-10-09T02:00:00.000Z', '2026-10-12T02:00:00.000Z'), {});
    expect(res.status).toBe(200);
    expect(settingsReads).toEqual([]);
  });

  it('a SALE order with a past day in the body is not checked', async () => {
    const { res, count, settingsReads } = await post({ ...rent('2026-10-07T02:00:00.000Z', '2026-10-07T02:00:00.000Z'), orderType: 'SALE' }, {});
    expect(res.status).toBe(200);
    expect(count).toBe(1);
    expect(settingsReads).toEqual([]);
  });
});

describe('#1698 a shop that turned on "Cho chọn ngày quá khứ"', () => {
  const ON = { orders: { allowPastDates: true } };

  it('a capable client can create a rental that starts yesterday (7 Oct)', async () => {
    const { res, count } = await post(rent('2026-10-07T02:00:00.000Z', '2026-10-09T02:00:00.000Z'), CAP, ON);
    expect(res.status).toBe(200);
    expect(count).toBe(1);
  });

  it('#1767 so can a client without the capability (an installed app)', async () => {
    const { res, count } = await post(rent('2026-10-07T02:00:00.000Z', '2026-10-09T02:00:00.000Z'), {}, ON);
    expect(res.status).toBe(200);
    expect(count).toBe(1);
  });

  it('the switch is read per shop: other settings keys without `orders` still refuse', async () => {
    const { res, count } = await post(rent('2026-10-07T02:00:00.000Z', '2026-10-09T02:00:00.000Z'), {}, { payment: { v: 1 } });
    expect(res.status).toBe(400);
    expect(count).toBe(0);
  });

  it('the switch turned back off refuses again', async () => {
    const { res } = await post(rent('2026-10-07T02:00:00.000Z', '2026-10-09T02:00:00.000Z'), CAP, { orders: { allowPastDates: false } });
    expect(res.status).toBe(400);
    expect(res.body.code ?? res.body.error?.code).toBe('PICKUP_DATE_IN_PAST');
  });
});
