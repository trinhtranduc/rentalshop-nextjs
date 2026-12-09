/**
 * #1745 web stock value, since #1756 three tiles on top of Sản phẩm › Tất cả sản phẩm (no Vốn hàng tab): who sees them,
 * the branch they follow, the summary rules and the parser. Same cases as iOS `StockValueLogicTests` and Android
 * `StockValueTest`. Example shop (mockup): 3 products · 17 units · cost 38.000.000 (1 missing) · earned 34.000.000.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  lacksEveryCost,
  missingCount,
  parseStockValueSummary,
  stockValueOutletId,
  stockValueVisible,
  type StockValueSummary,
} from '../apps/client/app/products/list/stock-value-model';

const summary: StockValueSummary = { productCount: 3, unitCount: 17, costTotal: 38_000_000, missingCostCount: 1, rentEarned: 34_000_000 };
const root = join(__dirname, '..');

describe('web stock value tiles (#1745, #1756)', () => {
  it('only the owner and the branch manager see them', () => {
    expect(stockValueVisible('MERCHANT')).toBe(true);
    expect(stockValueVisible('OUTLET_ADMIN')).toBe(true);
    for (const role of ['OUTLET_STAFF', 'OUTLET_INVENTORY', 'ADMIN', 'OPS', undefined, null]) expect(stockValueVisible(role)).toBe(false);
  });

  it('follow the branch of the list: the owner sends ?outlet=, a branch manager sends none (the API scopes them)', () => {
    expect(stockValueOutletId('MERCHANT', null)).toBeNull();
    expect(stockValueOutletId('MERCHANT', undefined)).toBeNull();
    expect(stockValueOutletId('MERCHANT', 2)).toBe(2);
    expect(stockValueOutletId('OUTLET_ADMIN', 2)).toBeNull();
    expect(stockValueOutletId('OUTLET_ADMIN', null)).toBeNull();
  });

  it('summary: the missing-cost chip only when some (not all) products lack a cost', () => {
    expect(lacksEveryCost(summary)).toBe(false);
    expect(missingCount(summary)).toBe(1);
    expect(missingCount({ ...summary, missingCostCount: 0 })).toBeNull();
    const none = { productCount: 2, unitCount: 7, costTotal: 0, missingCostCount: 2, rentEarned: 7_500_000 };
    expect(lacksEveryCost(none)).toBe(true);
    expect(missingCount(none)).toBeNull();
    // An empty shop is not "every cost missing"
    expect(lacksEveryCost({ productCount: 0, unitCount: 0, costTotal: 0, missingCostCount: 0, rentEarned: 0 })).toBe(false);
  });

  it('parses the summary of the API answer; anything missing reads as zero', () => {
    expect(
      parseStockValueSummary({
        summary: { productCount: 3, unitCount: 17, costTotal: 38000000, missingCostCount: 1, rentEarned: 34000000 },
        items: [{ id: 11 }],
        page: 1,
      }),
    ).toEqual(summary);
    for (const data of [undefined, null, {}, { summary: null }, { summary: { productCount: 'x', costTotal: NaN } }]) {
      expect(parseStockValueSummary(data)).toEqual({ productCount: 0, unitCount: 0, costTotal: 0, missingCostCount: 0, rentEarned: 0 });
    }
  });

  it('the Vốn hàng tab and the product detail box are gone; /products/value goes to /products', () => {
    const tabs = readFileSync(join(root, 'apps/client/app/products/list/ProductsTabs.tsx'), 'utf8');
    expect(tabs).not.toContain('/products/value');
    const detail = readFileSync(join(root, 'apps/client/app/products/[id]/page.tsx'), 'utf8');
    expect(detail).not.toMatch(/StockValue|stock-value/);
    const old = readFileSync(join(root, 'apps/client/app/products/value/page.tsx'), 'utf8');
    expect(old).toContain("redirect(");
    expect(old).toContain('/products');
    const list = readFileSync(join(root, 'apps/client/app/products/page.tsx'), 'utf8');
    expect(list).toMatch(/stockValueVisible\(role\) && <StockValueTiles/);
  });
});
