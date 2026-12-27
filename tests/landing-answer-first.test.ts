/**
 * #1808: the Vietnamese home page answers "what is AnyRent" in a visible paragraph under the H1 and has a
 * "how to choose rental software" section before the FAQ. Both exist only where the locale has the copy, so
 * a language without it keeps its old page.
 */
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '..');
const landing = JSON.parse(fs.readFileSync(path.join(root, 'locales/vi/landing.json'), 'utf8'));
const source = fs.readFileSync(path.join(root, 'apps/client/app/LandingPageClient.tsx'), 'utf8');

const tagsIn = (text: string) => Array.from(new Set(Array.from(text.matchAll(/<\/?([a-z]+)>/g), (m) => m[1])));
const guideTexts = (): string[] => [
  landing.chooseGuide.title,
  landing.chooseGuide.intro,
  landing.chooseGuide.outro,
  ...Object.values<any>(landing.chooseGuide.items).flatMap((i) => [i.label, i.text]),
];

describe('home page answer-first copy (#1808)', () => {
  it('the lead says what AnyRent is, for whom, and names the two features, with no links', () => {
    const lead: string = landing.hero.lead;
    expect(lead).toMatch(/^<b>AnyRent<\/b> là phần mềm quản lý cửa hàng cho thuê trên iOS, Android và web/);
    expect(lead).toContain('tìm sản phẩm bằng ảnh AI');
    expect(lead).toContain('tự động kiểm tra đơn trùng lịch');
    // the store buttons under it stay the one call to action
    expect(tagsIn(lead)).toEqual(['b']);
  });

  it('every rich tag in the copy has a handler in the component', () => {
    const heroTags = tagsIn(landing.hero.lead);
    for (const tag of heroTags) expect(source).toMatch(new RegExp(`\\b${tag}: \\(chunks\\)`));
    const guideTags = tagsIn(guideTexts().join(' '));
    for (const tag of guideTags) expect(source).toMatch(new RegExp(`\\b${tag}: (vietnamese\\s*\\?\\s*)?\\(chunks: React.ReactNode\\)`));
  });

  it('the guide has the seven criteria and every item has a label and text', () => {
    const items = landing.chooseGuide.items;
    expect(Object.keys(items)).toEqual(['overlap', 'lifecycle', 'stock', 'search', 'platform', 'fit', 'reports']);
    for (const item of Object.values<any>(items)) {
      expect(item.label.trim().length).toBeGreaterThan(0);
      expect(item.text.trim().length).toBeGreaterThan(0);
    }
    expect(landing.sections.chooseGuide).toBe(landing.chooseGuide.title);
  });

  it('claims only what the app does: no "chặn", no price, no plan, no variants', () => {
    const all = [landing.hero.lead, ...guideTexts()].join(' ');
    expect(all).not.toMatch(/chặn/i);
    expect(all).not.toMatch(/\d[\d.,]*\s?(đ|₫|vnđ|vnd|%|\$)/i);
    expect(all).not.toMatch(/gói|giá|miễn phí|loại sản phẩm|sản phẩm con/i);
  });

  it('a language without the copy keeps its page: both blocks are guarded by t.has', () => {
    expect(source).toMatch(/t\.has\('hero\.lead'\)/);
    expect(source).toMatch(/t\.has\('chooseGuide\.title'\)/);
    // the old text stays as the fallback, and the schema still reads hero.description
    expect(source).toMatch(/<p className="sr-only">\{t\('hero\.description'\)\}<\/p>/);
  });

  it('the guide comes right before the FAQ, and the links go to pages that exist', () => {
    const tag = '<ChooseGuide publicLocale={publicLocale} />';
    expect(source.indexOf(tag)).toBeGreaterThan(0);
    expect(source.indexOf(tag)).toBeLessThan(source.indexOf('<FAQ />'));
    for (const href of ['/post/kiem-tra-lich-thue-san-pham', '/post/chon-phan-mem-quan-ly-cho-thue-theo-nghiep-vu']) {
      expect(source).toContain(`href="${href}"`);
    }
    expect(source).toContain("<Link href={href('features')} className={guideLinkClass}>");
  });

  it('the two guide posts are Vietnamese, so other languages read them as plain text (#1819)', () => {
    expect(source).toMatch(/const vietnamese = !publicLocale \|\| publicLocale === 'vi'/);
    expect(source).toContain('overlap: vietnamese');
    expect(source).toContain('guide: vietnamese');
    expect(source.match(/: plain,/g)?.length).toBe(2);
    // the one link every language keeps goes to its own features page
    expect(source).toContain("href={href('features')} className={guideLinkClass}");
  });

  it('the loose subtitle "Chuyên nghiệp" is hidden where the lead is shown, and still rendered elsewhere', () => {
    expect(source).toMatch(/\{!t\.has\('hero\.lead'\) && \(\s*<p className="text-xl[^>]*>\s*\{t\('hero\.subtitle'\)\}/);
    // the schema headline still reads it
    expect(source).toContain("headline: t('hero.title') + ' ' + t('hero.subtitle')");
  });

  it('no footer has a "Về chúng tôi" link: there is no About page and it pointed at /features', () => {
    const footer = fs.readFileSync(path.join(root, 'apps/client/app/components/PublicSiteFooter.tsx'), 'utf8');
    expect(source).not.toContain('company.aboutUs');
    expect(footer).not.toContain('company.aboutUs');
  });

  it('every other language has the lead and the guide, with the same tags as Vietnamese and no Vietnamese text (#1819)', () => {
    const viGuide = JSON.stringify(landing.chooseGuide);
    const viTags = (viGuide.match(/<\/?[a-z]+>/g) ?? []).sort();
    const langs = fs.readdirSync(path.join(root, 'locales')).filter((d) => fs.existsSync(path.join(root, 'locales', d, 'landing.json')) && d !== 'vi');
    expect(langs.length).toBeGreaterThanOrEqual(11);
    for (const lang of langs) {
      const json = JSON.parse(fs.readFileSync(path.join(root, 'locales', lang, 'landing.json'), 'utf8'));
      expect(typeof json.hero?.lead).toBe('string');
      expect(tagsIn(json.hero.lead)).toEqual(['b']);
      expect(json.hero.lead).toContain('AnyRent');
      expect(typeof json.sections?.chooseGuide).toBe('string');
      expect(Object.keys(json.chooseGuide.items)).toEqual(Object.keys(landing.chooseGuide.items));
      expect((JSON.stringify(json.chooseGuide).match(/<\/?[a-z]+>/g) ?? []).sort()).toEqual(viTags);
    }
  });
});
