import { ImageResponse } from 'next/og';
import { imageKind, PHOTOS_SHOWN, shareCard, type ShareCard, type SharePhoto } from './lib/share-card';
import { publicApiBase, publicSiteHost } from './lib/public-api';

/**
 * #1726 — the picture Zalo / Facebook / Messenger show for a shared shop link (1200×630): initials tile, name, city,
 * number of products, "Đặt thuê online", 3 product photos. Never fails: no data → an AnyRent card; a photo that does
 * not download in time, is too big or is not JPEG / PNG is left out.
 */
export const runtime = 'edge';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const BLUE = '#2563EB';
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_TIMEOUT_MS = 3000;
const PANEL = { width: 480, height: 522, gap: 16, radius: 24 };

// Loaded when a picture is drawn, not when the module loads: Next also imports this file on the page's server to read
// `size` / `contentType`, where the bundled font URL cannot be fetched.
const loadFonts = () =>
  Promise.all([
    fetch(new URL('../../../assets/og/inter-bold.ttf', import.meta.url)).then((res) => res.arrayBuffer()),
    fetch(new URL('../../../assets/og/inter-medium.ttf', import.meta.url)).then((res) => res.arrayBuffer()),
  ]);

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function photoData(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PHOTO_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok || Number(res.headers.get('content-length') || 0) > PHOTO_MAX_BYTES) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const kind = bytes.length <= PHOTO_MAX_BYTES ? imageKind(bytes) : null;
    return kind ? `data:image/${kind};base64,${base64(bytes)}` : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function loadShop(tenantKey: string): Promise<unknown> {
  if (!/^[a-z0-9-]+$/i.test(tenantKey)) return null;
  try {
    const res = await fetch(`${publicApiBase()}/api/public/${encodeURIComponent(tenantKey)}/products?limit=24`, {
      headers: { Accept: 'application/json' },
      next: { revalidate: 3600 },
    });
    const json = (await res.json()) as { success?: boolean; data?: unknown };
    return json?.success ? json.data : null;
  } catch {
    return null;
  }
}

function Tile({ text, px }: { text: string; px: number }) {
  return (
    <div
      style={{
        width: px,
        height: px,
        borderRadius: px * 0.25,
        background: BLUE,
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: px * 0.38,
        fontWeight: 700,
      }}
    >
      {text}
    </div>
  );
}

function Photo({ photo, width, height }: { photo: SharePhoto & { src: string }; width: number; height: number }) {
  return (
    <div style={{ width, height, borderRadius: PANEL.radius, overflow: 'hidden', display: 'flex', position: 'relative' }}>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img src={photo.src} width={width} height={height} style={{ width, height, objectFit: 'cover' }} />
      {photo.name ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            padding: '40px 18px 14px',
            backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.55))',
            color: '#fff',
            fontSize: 20,
            fontWeight: 700,
          }}
        >
          <span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{photo.name}</span>
        </div>
      ) : null}
    </div>
  );
}

function Panel({ card, photos }: { card: ShareCard; photos: (SharePhoto & { src: string })[] }) {
  const { width, height, gap } = PANEL;
  if (photos.length === 0) {
    return (
      <div
        style={{
          width,
          height,
          borderRadius: PANEL.radius,
          backgroundImage: 'linear-gradient(150deg, #EFF6FF, #DBEAFE)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#1E3A8A',
        }}
      >
        <Tile text={card.initials} px={156} />
        <div style={{ marginTop: 22, fontSize: 26, fontWeight: 700 }}>{card.cta}</div>
      </div>
    );
  }
  if (photos.length === 1) return <Photo photo={photos[0]!} width={width} height={height} />;
  if (photos.length === 2) {
    const half = (width - gap) / 2;
    return (
      <div style={{ display: 'flex', gap }}>
        <Photo photo={photos[0]!} width={half} height={height} />
        <Photo photo={photos[1]!} width={half} height={height} />
      </div>
    );
  }
  const big = Math.round(((width - gap) * 1.25) / 2.25);
  const small = width - gap - big;
  const smallHeight = (height - gap) / 2;
  return (
    <div style={{ display: 'flex', gap }}>
      <Photo photo={photos[0]!} width={big} height={height} />
      <div style={{ display: 'flex', flexDirection: 'column', gap }}>
        <Photo photo={photos[1]!} width={small} height={smallHeight} />
        <Photo photo={photos[2]!} width={small} height={smallHeight} />
      </div>
    </div>
  );
}

const chip = (on: boolean) => ({
  display: 'flex',
  fontSize: 25,
  fontWeight: 700,
  borderRadius: 999,
  padding: '9px 22px',
  background: on ? BLUE : '#F1F5F9',
  color: on ? '#fff' : '#0F172A',
});

export default async function Image({ params }: { params: { tenantKey: string } }) {
  const tenantKey = String(params?.tenantKey ?? '');
  const card = shareCard((await loadShop(tenantKey)) as Parameters<typeof shareCard>[0]);
  const [downloaded, [bold, medium]] = await Promise.all([
    Promise.all(card.photos.map(async (p) => ({ ...p, src: await photoData(p.url) }))),
    loadFonts(),
  ]);
  const photos = downloaded
    .filter((p): p is SharePhoto & { src: string } => typeof p.src === 'string')
    .slice(0, PHOTOS_SHOWN);
  const nameSize = card.name.length <= 18 ? 64 : card.name.length <= 32 ? 56 : 48;
  const site = card.name === 'AnyRent' ? publicSiteHost() : `${publicSiteHost()}/${tenantKey}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          background: '#fff',
          color: '#0F172A',
          fontFamily: 'Inter',
          padding: '54px 54px 54px 64px',
          gap: 40,
        }}
      >
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <Tile text={card.initials} px={96} />
          <div
            style={{
              marginTop: 30,
              fontSize: nameSize,
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: '-0.02em',
              display: 'block',
              lineClamp: 2,
              maxHeight: Math.ceil(nameSize * 1.12 * 2) + 4,
              overflow: 'hidden',
            }}
          >
            {card.name}
          </div>
          {card.place ? (
            <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', fontSize: 28, fontWeight: 500, color: '#475569' }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2" style={{ marginRight: 10 }}>
                <path d="M12 22s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12z" />
                <circle cx="12" cy="10" r="2.5" />
              </svg>
              <span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', maxWidth: 520 }}>{card.place}</span>
            </div>
          ) : null}
          {card.countText || card.bookingText ? (
            <div style={{ marginTop: 26, display: 'flex', flexWrap: 'wrap', gap: 14 }}>
              {card.countText ? <div style={chip(false)}>{card.countText}</div> : null}
              {card.bookingText ? <div style={chip(true)}>{card.bookingText}</div> : null}
            </div>
          ) : null}
          <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', fontSize: 22, fontWeight: 500, color: '#64748B' }}>
            <div style={{ width: 26, height: 26, borderRadius: 8, background: BLUE, marginRight: 12, flexShrink: 0 }} />
            <span style={{ color: '#0F172A', fontWeight: 700, marginRight: 8, flexShrink: 0 }}>AnyRent</span>
            <span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', maxWidth: 470 }}>· {site}</span>
          </div>
        </div>
        <Panel card={card} photos={photos} />
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Inter', data: bold, weight: 700, style: 'normal' },
        { name: 'Inter', data: medium, weight: 500, style: 'normal' },
      ],
      // Lower-case key: replaces next/og's default "immutable, max-age=31536000" (a renamed shop or new photos must show
      // within the hour); "Cache-Control" would be sent next to it.
      headers: { 'cache-control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400' },
    }
  );
}
