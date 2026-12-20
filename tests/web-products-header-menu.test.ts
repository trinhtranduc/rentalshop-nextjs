/**
 * #1827 products page header: only "Thêm sản phẩm" and the ⋯ menu. In tem, Nhập từ Excel and the image-search sync are
 * menu items (each with its own permission); Xuất Excel is only on the selection bar. Source checks, like the other
 * web-products wiring tests.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const page = readFileSync(join(__dirname, '..', 'apps/client/app/products/page.tsx'), 'utf8');
const header = page.slice(page.indexOf("<h1 className=\"m-0 text-2xl font-bold text-ar-ink\">"), page.indexOf('<ProductsTabs'));
const menu = header.slice(header.indexOf('role="menu"'));

describe('products page header (#1827)', () => {
  it('has Thêm sản phẩm and the ⋯ button, no other top-level button', () => {
    const beforeMenu = header.slice(0, header.indexOf('role="menu"'));
    expect(beforeMenu).toContain("t('add')");
    expect(beforeMenu).toContain("t('more.label')");
    expect(beforeMenu).not.toContain("t('importExcel')");
    expect(beforeMenu).not.toContain("t('labels.open')");
    expect(header).not.toContain("t('export')");
    expect(header).not.toContain('exportExcel(');
  });

  it('In tem is a menu item for every role and keeps the picked rows', () => {
    expect(menu).toMatch(/<Link href=\{labelsHref\} role="menuitem"/);
    expect(menu.indexOf("t('labels.open')")).toBeLessThan(menu.indexOf('canManageProducts'));
  });

  it('Nhập từ Excel and the image sync are menu items for products.manage only', () => {
    expect(menu).toMatch(/\{canManageProducts && \(\s*<Link href="\/products\/import" role="menuitem"/);
    expect(menu).toMatch(/\{canManageProducts && \(\s*<button type="button" role="menuitem"[^>]*onClick=\{syncImages\}/);
  });

  it('the menu closes after a choice, and the ⋯ button is a menu button', () => {
    expect(menu).toContain('setMoreOpen(false)');
    expect(header).toContain('aria-haspopup="menu"');
  });

  it('Xuất Excel stays on the selection bar', () => {
    expect(page).toMatch(/onExport=\{\(\) => exportExcel\(true\)\}/);
    expect(page).toMatch(/canExport=\{canExport\}/);
  });
});
