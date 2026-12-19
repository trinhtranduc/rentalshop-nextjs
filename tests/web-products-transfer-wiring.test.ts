/**
 * #1823 Chuyển kho (web): the products page shows Sửa only through `canOpenTransfer`, opens the dialog, and every
 * `t('transfer.*')` / `t('selection.edit*')` key the dialog and the bar use exists in the Vietnamese file.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const vi = JSON.parse(read('locales/vi/products.json')).web as Record<string, any>;
const at = (path: string) => path.split('.').reduce<any>((o, k) => (o == null ? o : o[k]), vi);

describe('products page wiring', () => {
  const page = read('apps/client/app/products/page.tsx');
  const parts = read('apps/client/app/products/list/parts.tsx');

  it('Sửa is passed to the selection bar only for canOpenTransfer, and opens TransferDialog', () => {
    expect(page).toMatch(/onEdit=\{canOpenTransfer\([^\n]*\) \? openTransfer : undefined\}/);
    expect(page).toContain('<TransferDialog');
    expect(page).toContain('MAX_TRANSFER_PRODUCTS');
  });

  it('the bar draws the button only when onEdit is given', () => {
    expect(parts).toMatch(/\{onEdit && \(/);
    expect(parts).toContain("t('selection.edit')");
  });
});

describe('dialog strings exist in vi', () => {
  const sources = [read('apps/client/app/products/list/TransferDialog.tsx'), read('apps/client/app/products/page.tsx'), read('apps/client/app/products/list/parts.tsx')].join('\n');
  const keys = Array.from(new Set(Array.from(sources.matchAll(/t\('((?:transfer|selection\.edit)[A-Za-z.]*)'/g)).map((m) => m[1])));

  it('finds the keys', () => {
    expect(keys.length).toBeGreaterThanOrEqual(12);
  });

  it.each(keys)('%s', (key) => {
    expect(typeof at(key)).toBe('string');
  });
});
