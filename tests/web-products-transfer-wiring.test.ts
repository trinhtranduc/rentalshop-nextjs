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

describe('child products (#1305 + #1823)', () => {
  const page = read('apps/client/app/products/page.tsx');

  it('Chuyển kho expands a picked main product into its loại, also for "all matching"', () => {
    expect(page).toMatch(/expandPickedIds\(selection\.all \? await collectIds\(\) : selection\.ids, knownIds\.current\)/);
    expect(page).toMatch(/knownIds\.current\.set\(p\.id, g\.variants\.map/);
  });

  it('the dialog starts from the loại already on the page (no one-by-one read for them)', () => {
    expect(page).toContain('known={transferKnown}');
    expect(page).toMatch(/group\?\.variants/);
  });

  it('the 200 cap is checked again after the expansion', () => {
    expect(page).toMatch(/ids\.length > MAX_TRANSFER_PRODUCTS/);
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
