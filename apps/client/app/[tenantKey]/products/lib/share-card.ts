/**
 * #1726 — what a chat app (Zalo, Facebook, Messenger) shows for a shared shop link: the 1200×630 picture
 * (`opengraph-image.tsx`) and the title / description (`generateMetadata`). Pure, from the public products answer.
 * Language as the shop's emails (#1648): Vietnam → vi, Japan → ja, any other country → en.
 */
import { emailLanguageFor, type ShopLanguage } from '@rentalshop/constants';
import { orderOutlets, pickOutlet, type PickerOutlet } from './outlet-picker';
import { shopInitials } from './public-shop';
import viProducts from '../../../../../../locales/vi/products.json';
import enProducts from '../../../../../../locales/en/products.json';
import jaProducts from '../../../../../../locales/ja/products.json';

export interface ShareSource {
  merchant?: {
    name?: string | null;
    description?: string | null;
    city?: string | null;
    country?: string | null;
    onlineBooking?: boolean | null;
  } | null;
  outlets?: (PickerOutlet & { state?: string | null })[] | null;
  products?: ({ name?: string | null; images?: unknown } | null)[] | null;
  pagination?: { total?: number | null } | null;
}

export interface SharePhoto {
  url: string;
  name: string;
}

export interface ShareCard {
  lang: ShopLanguage;
  name: string;
  initials: string;
  /** City of the main branch ("Thủ Dầu Một, Bình Dương"), else the shop's; null when none */
  place: string | null;
  /** "1.234 mẫu cho thuê"; null when the shop lists nothing */
  countText: string | null;
  /** "Đặt thuê online" when the shop takes online booking requests */
  bookingText: string | null;
  /**
   * Up to 6 candidates: the first photo of the first products that have one (page order). The picture shows the first 3
   * that download as JPEG / PNG, so a WebP or broken photo is replaced by the next product's.
   */
  photos: SharePhoto[];
  /** Shown on the right when there is no photo */
  cta: string;
  title: string;
  description: string;
}

/** #1729 the words are in locales/<lang>/products.json → public.share (every shop language); the card uses vi / en / ja */
const WORDS: Record<ShopLanguage, typeof enProducts.public.share> = {
  vi: viProducts.public.share,
  en: enProducts.public.share,
  ja: jaProducts.public.share,
};

/** How numbers are written, and what joins the count sentence to the ask */
const FORMAT: Record<ShopLanguage, { numberLocale: string; stop: string }> = {
  vi: { numberLocale: 'vi-VN', stop: '. ' },
  en: { numberLocale: 'en-US', stop: '. ' },
  ja: { numberLocale: 'ja-JP', stop: '。' },
};

/** `{name}` placeholders of a share sentence; an unknown one stays as written */
const fill = (template: string, values: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? values[key] : whole));

const DESCRIPTION_MAX = 300;
export const PHOTO_CANDIDATES = 6;
export const PHOTOS_SHOWN = 3;
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function placeOf(source: ShareSource): string | null {
  const outlets = Array.isArray(source.outlets) ? source.outlets.filter((o) => o && typeof o.id === 'number') : [];
  const main = pickOutlet(orderOutlets(outlets), null);
  const parts = [text(main?.city), text(main?.state)].filter(Boolean);
  const unique = parts.filter((part, i) => parts.findIndex((p) => p.toLowerCase() === part.toLowerCase()) === i);
  if (unique.length > 0) return unique.join(', ');
  return text(source.merchant?.city) || null;
}

function photosOf(source: ShareSource): SharePhoto[] {
  const out: SharePhoto[] = [];
  for (const product of Array.isArray(source.products) ? source.products : []) {
    if (!product || !Array.isArray(product.images)) continue;
    const first = product.images[0];
    if (typeof first !== 'string' || !/^https?:\/\//i.test(first.trim())) continue;
    out.push({ url: first.trim(), name: text(product.name) });
    if (out.length === PHOTO_CANDIDATES) break;
  }
  return out;
}

export function shareCard(source: ShareSource | null | undefined): ShareCard {
  const data: ShareSource = source && typeof source === 'object' ? source : {};
  const shopName = text(data.merchant?.name);
  const known = shopName !== '';
  const lang = known ? emailLanguageFor(data.merchant) : 'vi';
  const words = WORDS[lang];
  const format = FORMAT[lang];
  const name = known ? shopName : 'AnyRent';
  const total = known ? Math.max(0, Math.floor(Number(data.pagination?.total) || 0)) : 0;
  const countText =
    total > 0
      ? fill(total === 1 ? words.countOne : words.countOther, { count: total.toLocaleString(format.numberLocale) })
      : null;
  const booking = known && data.merchant?.onlineBooking === true;
  const place = known ? placeOf(data) : null;
  const ask = booking || !known ? words.askBooking : words.askContact;

  let description = known ? text(data.merchant?.description) : '';
  if (description.length > DESCRIPTION_MAX) description = `${description.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…`;
  if (!description) {
    const lead = countText ? (place ? fill(words.countIn, { count: countText, place }) : countText) : '';
    description = lead ? `${lead}${format.stop}${ask}` : ask;
  }

  return {
    lang,
    name,
    initials: known ? shopInitials(shopName) : 'AR',
    place,
    countText,
    bookingText: booking ? words.booking : null,
    photos: known ? photosOf(data) : [],
    cta: words.cta,
    title: `${name} – ${words.titleTail}`,
    description,
  };
}

/** What the first bytes say a downloaded photo is: only JPEG and PNG can be drawn into the picture */
export function imageKind(bytes: Uint8Array): 'jpeg' | 'png' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}
