/**
 * #1745 web Vốn hàng: who sees the tab, the branch picker, the query of the page, the summary rules and the parser.
 * Same cases as iOS `StockValueLogicTests` and Android `StockValueTest`.
 * Example shop (mockup): 3 products · 17 units · cost 38.000.000 (1 missing) · earned 34.000.000.
 */
import {
  canPickBranch,
  lacksEveryCost,
  missingCount,
  parseStockValue,
  parseValueQuery,
  stockValueVisible,
  STOCK_VALUE_DEFAULT_LIMIT,
  STOCK_VALUE_MAX_LIMIT,
  type StockValueSummary,
} from '../apps/client/app/products/value/value-model';

const summary: StockValueSummary = { productCount: 3, unitCount: 17, costTotal: 38_000_000, missingCostCount: 1, rentEarned: 34_000_000 };

describe('web Vốn hàng (#1745)', () => {
  it('only the owner and the branch manager see it', () => {
    expect(stockValueVisible('MERCHANT')).toBe(true);
    expect(stockValueVisible('OUTLET_ADMIN')).toBe(true);
    for (const role of ['OUTLET_STAFF', 'OUTLET_INVENTORY', 'ADMIN', 'OPS', undefined, null]) expect(stockValueVisible(role)).toBe(false);
  });

  it('the branch picker is for an owner with two or more active branches', () => {
    expect(canPickBranch('MERCHANT', [{ isActive: true }, {}])).toBe(true);
    expect(canPickBranch('MERCHANT', [{ isActive: true }, { isActive: false }])).toBe(false);
    expect(canPickBranch('OUTLET_ADMIN', [{}, {}, {}])).toBe(false);
  });

  it('reads ?outlet=&page=&limit= and keeps the limit under the API cap', () => {
    const q = (params: Record<string, string>) => parseValueQuery((k) => params[k] ?? null);
    expect(q({})).toEqual({ outletId: null, page: 1, limit: STOCK_VALUE_DEFAULT_LIMIT });
    expect(q({ outlet: '2', page: '3', limit: '20' })).toEqual({ outletId: 2, page: 3, limit: 20 });
    expect(q({ limit: '3000' }).limit).toBe(STOCK_VALUE_MAX_LIMIT);
    expect(q({ outlet: 'abc', page: '-1', limit: '0' })).toEqual({ outletId: null, page: 1, limit: STOCK_VALUE_DEFAULT_LIMIT });
  });

  it('summary: missing-cost line only when some (not all) products lack a cost', () => {
    expect(lacksEveryCost(summary)).toBe(false);
    expect(missingCount(summary)).toBe(1);
    expect(missingCount({ ...summary, missingCostCount: 0 })).toBeNull();
    const none = { productCount: 2, unitCount: 7, costTotal: 0, missingCostCount: 2, rentEarned: 7_500_000 };
    expect(lacksEveryCost(none)).toBe(true);
    expect(missingCount(none)).toBeNull();
    // An empty shop is not "every cost missing"
    expect(lacksEveryCost({ productCount: 0, unitCount: 0, costTotal: 0, missingCostCount: 0, rentEarned: 0 })).toBe(false);
  });

  it('parses the API answer; a null cost stays null', () => {
    const page = parseStockValue({
      summary: { productCount: 3, unitCount: 17, costTotal: 38000000, missingCostCount: 1, rentEarned: 34000000 },
      items: [
        { id: 11, name: 'Váy cưới trắng đuôi dài', image: 'https://img/a.jpg', category: 'Váy cưới', units: 2, costPrice: 15000000, costTotal: 30000000, rentEarned: 18000000 },
        { id: 13, name: 'Vest nam xanh than', image: null, category: null, units: 5, costPrice: null, costTotal: null, rentEarned: 4000000 },
        { id: 0, name: 'no id' },
        null,
      ],
      page: 1,
      limit: 50,
      total: 3,
      totalPages: 1,
    });
    expect(page.summary).toEqual(summary);
    expect(page.items).toEqual([
      { id: 11, name: 'Váy cưới trắng đuôi dài', image: 'https://img/a.jpg', category: 'Váy cưới', units: 2, costPrice: 15_000_000, costTotal: 30_000_000, rentEarned: 18_000_000 },
      { id: 13, name: 'Vest nam xanh than', image: null, category: null, units: 5, costPrice: null, costTotal: null, rentEarned: 4_000_000 },
    ]);
    expect(page).toMatchObject({ page: 1, limit: 50, total: 3, totalPages: 1 });
  });

  it('an empty or broken answer reads as an empty shop', () => {
    for (const data of [undefined, null, {}, { summary: null, items: 'x' }]) {
      const page = parseStockValue(data);
      expect(page.summary).toEqual({ productCount: 0, unitCount: 0, costTotal: 0, missingCostCount: 0, rentEarned: 0 });
      expect(page.items).toEqual([]);
      expect(page.totalPages).toBe(1);
    }
  });
});
