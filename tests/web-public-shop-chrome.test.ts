/**
 * #1734 — public shop chrome: no AI sample banner, no rental dates beside search.
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

describe('public shop chrome (#1734)', () => {
  const grid = read('apps/client/app/[tenantKey]/products/components/PublicProductGrid.tsx');
  const panel = read('apps/client/app/[tenantKey]/products/components/ImageSearchPanel.tsx');

  it('has no rental-dates control beside the search bar', () => {
    expect(grid).not.toContain('rental-dates-bar');
    expect(grid).not.toContain('CalendarDays');
  });

  it('keeps the search-bar camera and the image-search file input', () => {
    expect(grid).toContain('image-search-camera');
    expect(panel).toContain('image-search-input');
  });

  it('does not render the idle AI sample banner (Có ảnh mẫu / AiSearchTile)', () => {
    expect(panel).not.toContain('AiSearchTile');
    expect(panel).not.toMatch(/t\('choose'\)/);
    expect(panel).not.toMatch(/t\('hintDesktop'\)/);
    expect(panel).not.toMatch(/t\('hintMobile'\)/);
    expect(panel).toContain('image-search-results');
  });

  it('dates panel still opens from the cart, not from an anchored search-bar dropdown', () => {
    expect(grid).toContain('onChangeDates={() => setPanel({})}');
    expect(grid).not.toContain('anchored: true');
    expect(grid).not.toContain('<RentalDatesPanel\n                anchored');
  });
});


