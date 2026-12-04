/**
 * #1726 — what a chat app (Zalo, Facebook, Messenger) shows for a shared shop link: the 1200×630 picture
 * (`opengraph-image.tsx`) and the title / description (`generateMetadata`). Pure, from the public products answer.
 * Language as the shop's emails (#1648): Vietnam → vi, Japan → ja, any other country → en.
 */
import { emailLanguageFor, type ShopLanguage } from '@rentalshop/constants';
import { orderOutlets, pickOutlet, type PickerOutlet } from './outlet-picker';
import { shopInitials } from './public-shop';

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

const TEXT: Record<ShopLanguage, {
  numberLocale: string;
  /** Between the count sentence and the ask */
  stop: string;
  titleTail: string;
  count: (n: string, one: boolean) => string;
  countIn: (count: string, place: string) => string;
  booking: string;
  askBooking: string;
  askContact: string;
  cta: string;
}> = {
  vi: {
    numberLocale: 'vi-VN',
    stop: '. ',
    titleTail: 'Xem mẫu và đặt thuê',
    count: (n) => `${n} mẫu cho thuê`,
    countIn: (count, place) => `${count} tại ${place}`,
    booking: 'Đặt thuê online',
    askBooking: 'Xem mẫu, chọn ngày thuê và gửi yêu cầu cho shop.',
    askContact: 'Xem mẫu và liên hệ shop.',
    cta: 'Xem mẫu và đặt thuê',
  },
  en: {
    numberLocale: 'en-US',
    stop: '. ',
    titleTail: 'Browse and book rentals',
    count: (n, one) => `${n} ${one ? 'item' : 'items'} for rent`,
    countIn: (count, place) => `${count} in ${place}`,
    booking: 'Book online',
    askBooking: 'Browse, pick your dates and send a booking request.',
    askContact: 'Browse and contact the shop.',
    cta: 'Browse and book',
  },
  ja: {
    numberLocale: 'ja-JP',
    stop: '。',
    titleTail: 'レンタル商品を見て予約',
    count: (n) => `レンタル商品 ${n}点`,
    countIn: (count, place) => `${place}の${count}`,
    booking: 'オンライン予約',
    askBooking: '商品を見て日程を選び、予約リクエストを送れます。',
    askContact: '商品を見てショップに問い合わせできます。',
    cta: 'レンタル商品を見る',
  },
};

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
  const t = TEXT[lang];
  const name = known ? shopName : 'AnyRent';
  const total = known ? Math.max(0, Math.floor(Number(data.pagination?.total) || 0)) : 0;
  const countText = total > 0 ? t.count(total.toLocaleString(t.numberLocale), total === 1) : null;
  const booking = known && data.merchant?.onlineBooking === true;
  const place = known ? placeOf(data) : null;
  const ask = booking || !known ? t.askBooking : t.askContact;

  let description = known ? text(data.merchant?.description) : '';
  if (description.length > DESCRIPTION_MAX) description = `${description.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…`;
  if (!description) {
    const lead = countText ? (place ? t.countIn(countText, place) : countText) : '';
    description = lead ? `${lead}${t.stop}${ask}` : ask;
  }

  return {
    lang,
    name,
    initials: known ? shopInitials(shopName) : 'AR',
    place,
    countText,
    bookingText: booking ? t.booking : null,
    photos: known ? photosOf(data) : [],
    cta: t.cta,
    title: known ? `${shopName} – ${t.titleTail}` : `AnyRent – ${t.titleTail}`,
    description,
  };
}

/** What the first bytes say a downloaded photo is: only JPEG and PNG can be drawn into the picture */
export function imageKind(bytes: Uint8Array): 'jpeg' | 'png' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}
