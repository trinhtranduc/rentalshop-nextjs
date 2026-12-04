/**
 * #1726 — the picture and the two lines a chat app shows for a shared shop link. Pure: same under TZ=UTC and
 * TZ=Asia/Ho_Chi_Minh.
 */
import { describe, expect, it } from '@jest/globals';
import { imageKind, shareCard } from '../apps/client/app/[tenantKey]/products/lib/share-card';

const shop = (over: Record<string, unknown> = {}) => ({
  merchant: { name: 'Rental Shop Demo', description: '', city: 'Hồ Chí Minh', country: 'Vietnam', onlineBooking: true, ...over },
  outlets: [
    { id: 3, name: 'Outlet 2', city: 'Dĩ An', state: 'Bình Dương', isDefault: false },
    { id: 1, name: 'Main', city: 'Thủ Dầu Một', state: 'Bình Dương', isDefault: true },
  ],
  products: [
    { name: 'Áo dài cưới', images: ['https://cdn.example.com/a.jpg'] },
    { name: 'Vest nam', images: [] },
    { name: 'Máy ảnh', images: ['https://cdn.example.com/b.jpg', 'https://cdn.example.com/b2.jpg'] },
    { name: 'Lều', images: ['ftp://bad/c.jpg'] },
    { name: 'Đèn', images: ['https://cdn.example.com/d.png'] },
    { name: 'Bàn', images: ['https://cdn.example.com/e.png'] },
  ],
  pagination: { total: 1234 },
});

describe('shareCard: Vietnamese shop', () => {
  it('title, place of the main branch, count, booking chip', () => {
    const c = shareCard(shop());
    expect(c.lang).toBe('vi');
    expect(c.name).toBe('Rental Shop Demo');
    expect(c.initials).toBe('RS');
    expect(c.title).toBe('Rental Shop Demo – Xem mẫu và đặt thuê');
    expect(c.place).toBe('Thủ Dầu Một, Bình Dương');
    expect(c.countText).toBe('1.234 mẫu cho thuê');
    expect(c.bookingText).toBe('Đặt thuê online');
    expect(c.description).toBe('1.234 mẫu cho thuê tại Thủ Dầu Một, Bình Dương. Xem mẫu, chọn ngày thuê và gửi yêu cầu cho shop.');
  });

  it('candidates: the products with an http(s) photo, first photo of each, page order (the picture shows 3)', () => {
    expect(shareCard(shop()).photos).toEqual([
      { url: 'https://cdn.example.com/a.jpg', name: 'Áo dài cưới' },
      { url: 'https://cdn.example.com/b.jpg', name: 'Máy ảnh' },
      { url: 'https://cdn.example.com/d.png', name: 'Đèn' },
      { url: 'https://cdn.example.com/e.png', name: 'Bàn' },
    ]);
  });

  it('at most 6 candidates', () => {
    const data = shop();
    data.products = Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, images: [`https://cdn.example.com/${i}.jpg`] }));
    expect(shareCard(data).photos.map((p) => p.name)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5']);
  });

  it('booking off: no chip, "liên hệ shop"', () => {
    const c = shareCard(shop({ onlineBooking: false }));
    expect(c.bookingText).toBeNull();
    expect(c.description).toBe('1.234 mẫu cho thuê tại Thủ Dầu Một, Bình Dương. Xem mẫu và liên hệ shop.');
  });

  it('the shop description wins, cut at 300 characters', () => {
    expect(shareCard(shop({ description: '  Cho thuê áo dài cưới.  ' })).description).toBe('Cho thuê áo dài cưới.');
    const long = 'a'.repeat(400);
    const d = shareCard(shop({ description: long })).description;
    expect(d.length).toBe(300);
    expect(d.endsWith('…')).toBe(true);
  });

  it('no branch city: the shop city; nothing: no place', () => {
    const data = shop();
    data.outlets = [{ id: 1, name: 'Main', city: '', state: '', isDefault: true }];
    expect(shareCard(data).place).toBe('Hồ Chí Minh');
    data.merchant.city = '';
    const c = shareCard(data);
    expect(c.place).toBeNull();
    expect(c.description).toBe('1.234 mẫu cho thuê. Xem mẫu, chọn ngày thuê và gửi yêu cầu cho shop.');
  });

  it('city and province the same: once', () => {
    const data = shop();
    data.outlets = [{ id: 1, name: 'Main', city: 'Hà Nội', state: 'Hà Nội', isDefault: true }];
    expect(shareCard(data).place).toBe('Hà Nội');
  });

  it('no products: no count chip, only the call to action', () => {
    const data = shop();
    data.pagination.total = 0;
    data.products = [];
    const c = shareCard(data);
    expect(c.countText).toBeNull();
    expect(c.photos).toEqual([]);
    expect(c.description).toBe('Xem mẫu, chọn ngày thuê và gửi yêu cầu cho shop.');
  });
});

describe('shareCard: language follows the shop country (#1648)', () => {
  it('another country: English', () => {
    const c = shareCard(shop({ country: 'United States' }));
    expect(c.lang).toBe('en');
    expect(c.title).toBe('Rental Shop Demo – Browse and book rentals');
    expect(c.countText).toBe('1,234 items for rent');
    expect(c.bookingText).toBe('Book online');
    expect(c.description).toBe('1,234 items for rent in Thủ Dầu Một, Bình Dương. Browse, pick your dates and send a booking request.');
    const one = shop({ country: 'Singapore', onlineBooking: false });
    one.pagination.total = 1;
    expect(shareCard(one).countText).toBe('1 item for rent');
    expect(shareCard(one).description).toBe('1 item for rent in Thủ Dầu Một, Bình Dương. Browse and contact the shop.');
  });

  it('Japan: Japanese', () => {
    const c = shareCard(shop({ country: 'Japan' }));
    expect(c.lang).toBe('ja');
    expect(c.title).toBe('Rental Shop Demo – レンタル商品を見て予約');
    expect(c.countText).toBe('レンタル商品 1,234点');
    expect(c.description).toBe('Thủ Dầu Một, Bình Dươngのレンタル商品 1,234点。商品を見て日程を選び、予約リクエストを送れます。');
  });

  it('no country: Vietnamese (as emails)', () => {
    expect(shareCard(shop({ country: '' })).lang).toBe('vi');
  });
});

describe('shareCard: broken or missing data', () => {
  it('no data (API down, unknown shop): an AnyRent card, never throws', () => {
    for (const bad of [null, undefined, {}, { merchant: null }, { merchant: { name: '   ' } }]) {
      const c = shareCard(bad as never);
      expect(c.name).toBe('AnyRent');
      expect(c.photos).toEqual([]);
      expect(c.countText).toBeNull();
      expect(c.bookingText).toBeNull();
    }
  });

  it('odd product rows are skipped', () => {
    const data = shop() as any;
    data.products = [null, { name: 'x', images: 'https://cdn.example.com/x.jpg' }, { images: ['https://cdn.example.com/y.jpg'] }];
    expect(shareCard(data).photos).toEqual([{ url: 'https://cdn.example.com/y.jpg', name: '' }]);
  });
});

describe('imageKind (only JPEG and PNG can be drawn)', () => {
  it('by the first bytes', () => {
    expect(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('jpeg');
    expect(imageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(imageKind(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBeNull(); // WebP
    expect(imageKind(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull(); // <svg
    expect(imageKind(new Uint8Array([]))).toBeNull();
  });
});
