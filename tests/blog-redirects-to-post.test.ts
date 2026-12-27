/**
 * #1817: /blog was filled by JavaScript (HTML: "Loading posts...", no post link), so AI bots saw an empty page.
 * The post list is /post (server rendered). /blog redirects there for good, and nothing on the site points at /blog.
 */
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const nextConfig = require(path.join(root, 'apps/client/next.config.js'));

describe('#1817 /blog goes to the server-rendered post list', () => {
  let redirects: Array<{ source: string; destination: string; permanent: boolean }>;

  beforeAll(async () => {
    redirects = await nextConfig.redirects();
  });

  it('/blog is a permanent redirect to /post (Next keeps the query string)', () => {
    expect(redirects).toContainEqual({ source: '/blog', destination: '/post', permanent: true });
  });

  it('/vi/blog and the other old language prefixes go straight to their post list, in one hop', () => {
    expect(redirects).toContainEqual({ source: '/vi/blog', destination: '/post', permanent: true });
    expect(redirects).toContainEqual({ source: '/:locale(en|zh|ko|ja)/blog', destination: '/:locale/post', permanent: true });
    // no redirect still ends at /blog (it would be a chain)
    expect(redirects.filter((r) => r.destination === '/blog')).toEqual([]);
  });

  it('the blog list page itself is not what the redirect hides: posts stay at /blog/[slug]', () => {
    expect(fs.existsSync(path.join(root, 'apps/client/app/blog/[slug]/page.tsx'))).toBe(true);
  });

  it('no schema, sitemap or link helper points at /blog any more', () => {
    for (const file of [
      'apps/client/app/LandingPageClient.tsx',
      'apps/client/app/lib/schemas.ts',
      'apps/client/app/page.tsx',
      'apps/client/app/sitemap.ts',
      'apps/client/lib/public-content/public-href.ts',
    ]) {
      expect(read(file)).not.toMatch(/\/blog(\?|['"`])/);
    }
    expect(read('apps/client/app/page.tsx')).toContain('/post?q={search_term_string}');
  });

  it('the post list page renders on the server (no client fetch in useEffect)', () => {
    const page = read('apps/client/app/[tenantKey]/(public-content)/post/page.tsx');
    expect(page).not.toContain("'use client'");
    expect(page).not.toContain('useEffect');
  });
});
