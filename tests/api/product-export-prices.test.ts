/**
 * #1784 The products file has every price type: per rental, per day, day block, the default pricing, sale price, cost
 * price (only with products.manage) and the category. Old columns keep their names and their order.
 *
 * The real route and the real Excel builder run; only auth, the database and `next/server` are replaced.
 */
jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: Object.assign(
    function NextResponse(this: any, body: any, init?: any) {
      this.body = body;
      this.status = init?.status || 200;
      this.headers = init?.headers || {};
    },
    { json: (body: any, init?: any) => ({ body, status: init?.status || 200 }) },
  ),
}));

let ctx: any;
jest.mock('@rentalshop/auth/server', () => ({
  withPermissions: () => (handler: any) => (request: any) => handler(request, ctx),
  // OPS has products.export but not products.manage (packages/auth/src/permissions.ts)
  hasPermission: jest.fn(async (user: any, permission: string) => permission === 'products.manage' && user.role !== 'OPS'),
}));

const mockSearch = jest.fn();
jest.mock('@rentalshop/database', () => ({ db: { products: { search: (...args: any[]) => mockSearch(...args) } } }));

jest.mock('@rentalshop/utils', () => ({
  ...jest.requireActual('../../packages/utils/src/core/date'),
  ...jest.requireActual('../../packages/utils/src/core/date-range'),
  ...jest.requireActual('../../packages/utils/src/core/excel'),
  handleApiError: (error: any) => ({ response: { success: false, message: String(error?.stack || error) }, statusCode: 500 }),
  ResponseBuilder: { error: (code: string) => ({ success: false, code }) },
}));

import * as XLSX from 'xlsx';
import { GET } from '../../apps/api/app/api/products/export/route';
import { dayBlockText, exportPrices } from '../../apps/api/lib/product-export-prices';

const merchant = { user: { id: 3, role: 'MERCHANT' }, userScope: { merchantId: 2 } };
const outletAdmin = { user: { id: 8, role: 'OUTLET_ADMIN' }, userScope: { merchantId: 2, outletId: 1 } };
const ops = { user: { id: 1, role: 'OPS' }, userScope: {} };

const stock = (outletId = 1, name = 'Main') => [{ outlet: { id: outletId, name }, stock: 3, renting: 1 }];
const base = { merchant: { name: 'Shop' }, description: '', deposit: 0, createdAt: new Date('2026-12-01T03:00:00Z'), updatedAt: new Date('2026-12-02T03:00:00Z') };

const products = [
  {
    ...base, id: 1, name: 'Áo dài cưới', barcode: 'AD1', category: { name: 'Áo dài' },
    rentPrice: 500000, salePrice: null, costPrice: 2000000, deposit: 1000000, pricingType: 'FIXED', outletStock: stock(),
    pricingOptions: [
      { type: 'FIXED', price: 500000, isDefault: true, isActive: true },
      { type: 'DAILY', price: 150000, isDefault: false, isActive: true },
    ],
  },
  {
    ...base, id: 2, name: 'Vest đen', barcode: 'VD1', category: { name: 'Vest, công sở' },
    rentPrice: 300000, salePrice: 1200000, costPrice: 800000, deposit: 500000, pricingType: 'FIXED', outletStock: stock(),
    pricingOptions: [
      { type: 'BLOCK', price: 300000, isDefault: true, isActive: true, blockTiers: [300000, 400000, 500000], blockStartDay: null, blockExtraMode: 'EXTRA_PER_DAY', blockExtraPrice: 100000 },
    ],
  },
  {
    ...base, id: 3, name: 'Máy ảnh cũ', barcode: 'MA1', category: null,
    rentPrice: 70000, salePrice: 0, costPrice: null, pricingType: 'DAILY', outletStock: stock(), pricingOptions: [],
  },
];

const OLD = ['Name', 'Barcode', 'Description', 'Outlet', 'Stock', 'Renting', 'Available', 'Rent Price', 'Deposit', 'Created At', 'Updated At'];
const MERCHANT_HEADERS = [
  'Name', 'Barcode', 'Category', 'Description', 'Outlet', 'Stock', 'Renting', 'Available', 'Rent Price',
  'Per-rental Price', 'Per-day Price', 'Day-block Price', 'Default Pricing', 'Sale Price', 'Cost Price', 'Deposit',
  'Created At', 'Updated At',
];

const request = (format: string): any => ({
  url: `http://localhost/api/products/export?format=${format}&productIds=1&productIds=2&productIds=3`,
});
const sheet = (res: any): Record<string, any>[] => {
  const workbook = XLSX.read(Buffer.from(res.body), { type: 'buffer' });
  return XLSX.utils.sheet_to_json<Record<string, any>>(workbook.Sheets['Products'], { defval: '', raw: false });
};
const headers = (res: any): string[] => {
  const workbook = XLSX.read(Buffer.from(res.body), { type: 'buffer' });
  return XLSX.utils.sheet_to_json<any[]>(workbook.Sheets['Products'], { header: 1 })[0] as string[];
};

beforeEach(() => {
  ctx = merchant;
  mockSearch.mockResolvedValue({ data: products });
});

describe('GET /api/products/export — Excel', () => {
  it('adds the price columns and the category; old columns keep their names and order', async () => {
    const res: any = await GET(request('excel'));
    expect(res.status).toBe(200);
    const h = headers(res);
    expect(h).toEqual(MERCHANT_HEADERS);
    expect(h.filter((name) => OLD.includes(name))).toEqual(OLD);
  });

  it('writes each price type in its own cell', async () => {
    const [aoDai, vest, mayAnh] = sheet(await GET(request('excel')));
    expect(aoDai).toMatchObject({
      Category: 'Áo dài', 'Rent Price': '500000.00', 'Per-rental Price': '500000.00', 'Per-day Price': '150000.00',
      'Day-block Price': '', 'Default Pricing': 'Per rental', 'Sale Price': '', 'Cost Price': '2000000.00', Deposit: '1000000.00',
    });
    expect(vest).toMatchObject({
      Category: 'Vest, công sở', 'Per-rental Price': '', 'Per-day Price': '',
      'Day-block Price': '1 day: 300000; 2 days: 400000; 3 days: 500000; +100000 per extra day',
      'Default Pricing': 'Day block', 'Sale Price': '1200000.00', 'Cost Price': '800000.00',
    });
    // an old product without options: its rentPrice goes where its pricingType says
    expect(mayAnh).toMatchObject({
      Category: '', 'Per-rental Price': '', 'Per-day Price': '70000.00', 'Default Pricing': 'Per day', 'Sale Price': '0.00', 'Cost Price': '',
    });
  });

  it('an outlet admin gets the cost price and no Outlet column, as before', async () => {
    ctx = outletAdmin;
    const res: any = await GET(request('excel'));
    expect(headers(res)).toEqual(MERCHANT_HEADERS.filter((name) => name !== 'Outlet'));
    expect(sheet(res)[0]['Cost Price']).toBe('2000000.00');
  });

  it('OPS (no products.manage) gets no Cost Price column', async () => {
    ctx = ops;
    const res: any = await GET(request('excel'));
    const h = headers(res);
    expect(h).not.toContain('Cost Price');
    expect(h[0]).toBe('Merchant');
    expect(Object.keys(sheet(res)[0])).not.toContain('Cost Price');
  });
});

describe('GET /api/products/export — CSV', () => {
  it('has the same headers and quotes the new text cells', async () => {
    const res: any = await GET(request('csv'));
    const [header, aoDai, vest] = String(res.body).split('\n');
    expect(header.split(',')).toEqual(MERCHANT_HEADERS);
    expect(aoDai).toContain('500000.00,500000.00,150000.00,"",Per rental,,2000000.00,1000000.00');
    expect(vest).toContain('"Vest, công sở"');
    expect(vest).toContain('"1 day: 300000; 2 days: 400000; 3 days: 500000; +100000 per extra day",Day block,1200000.00,800000.00');
  });

  it('OPS CSV has no Cost Price column', async () => {
    ctx = ops;
    const res: any = await GET(request('csv'));
    expect(String(res.body).split('\n')[0].split(',')).not.toContain('Cost Price');
  });
});

describe('dayBlockText / exportPrices', () => {
  it('a later start day writes the first tier as a range; HOLD_LAST ends with "same price after"', () => {
    expect(dayBlockText({ blockTiers: [200000, 250000], blockStartDay: 3, blockExtraMode: 'HOLD_LAST' })).toBe(
      '1-3 days: 200000; 4 days: 250000; same price after'
    );
  });

  it('USD amounts keep two decimals; no tiers is empty; a missing extra price adds nothing', () => {
    expect(dayBlockText({ blockTiers: [12.5, 20], blockExtraMode: 'EXTRA_PER_DAY', blockExtraPrice: 2.25 })).toBe(
      '1 day: 12.50; 2 days: 20; +2.25 per extra day'
    );
    expect(dayBlockText({ blockTiers: [] })).toBe('');
    expect(dayBlockText({ blockTiers: [100000] })).toBe('1 day: 100000');
  });

  it('inactive options are ignored; without options a missing pricingType is per rental', () => {
    expect(exportPrices({ rentPrice: 90000, pricingOptions: [{ type: 'DAILY', price: 1, isActive: false }] }, true)).toMatchObject({
      perRental: 90000, perDay: null, defaultPricing: 'Per rental',
    });
    expect(exportPrices({ rentPrice: 90000, costPrice: 5, pricingType: null }, false)).toMatchObject({
      perRental: 90000, defaultPricing: 'Per rental', costPrice: null,
    });
  });
});
