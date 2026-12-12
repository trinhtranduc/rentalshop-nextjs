/**
 * #1751 web Đơn hàng › Tất cả đơn: the Tình trạng tags at the end of the filter row (option B).
 * Spec 4–6 and 17–21 of .agent/changes/1751-orders-filter-tags/spec.md.
 * - "Đã soạn đồ" = RESERVED + isReadyToDeliver (the flag stays after the hand-over);
 * - "Đã nhận đồ, chưa hoàn tiền" = PICKUPED + itemsReceived (#1744);
 * - the tag adds to the status chip; a chip it cannot match gives 0 orders and no request (`null`);
 * - the #1744 "Đã nhận đồ" chip left the chip row; an older `?status=ITEMS_RECEIVED` link opens the tag.
 * No day logic here; still run under TZ=UTC and TZ=Asia/Ho_Chi_Minh with the other web tests.
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import { STATE_TAGS, STATUS_CHIPS, listStateFilter, parseStateTag, parseStatus } from '../apps/client/app/orders/orders-model';

const LANGS = ['vi', 'en', 'ja', 'ko', 'zh', 'zh-TW', 'fr', 'de', 'ru', 'th', 'id', 'es'];
const page = readFileSync(join(__dirname, '../apps/client/app/orders/page.tsx'), 'utf8');

describe('Tình trạng tags (#1751)', () => {
  it('17. the chip row has no "Đã nhận đồ"; the two tags come in mockup order', () => {
    expect(STATUS_CHIPS).toEqual(['', 'RESERVED', 'PICKUPED', 'RETURNED', 'COMPLETED', 'CANCELLED']);
    expect(STATE_TAGS).toEqual(['ready', 'received']);
  });

  it('4. "Đã soạn đồ" asks for RESERVED + isReadyToDeliver=true, never another status', () => {
    expect(listStateFilter('', 'ready')).toEqual({ status: 'RESERVED', isReadyToDeliver: true });
    expect(listStateFilter('RESERVED', 'ready')).toEqual({ status: 'RESERVED', isReadyToDeliver: true });
  });

  it('5. "Đã nhận đồ, chưa hoàn tiền" asks for PICKUPED + itemsReceived=true', () => {
    expect(listStateFilter('', 'received')).toEqual({ status: 'PICKUPED', itemsReceived: true });
    expect(listStateFilter('PICKUPED', 'received')).toEqual({ status: 'PICKUPED', itemsReceived: true });
  });

  it('6. a chip the tag cannot match gives null: 0 orders, no request', () => {
    for (const chip of ['PICKUPED', 'RETURNED', 'COMPLETED', 'CANCELLED'] as const) expect(listStateFilter(chip, 'ready')).toBeNull();
    for (const chip of ['RESERVED', 'RETURNED', 'COMPLETED', 'CANCELLED'] as const) expect(listStateFilter(chip, 'received')).toBeNull();
  });

  it('6. no tag: the chip alone, as before (no extra param)', () => {
    expect(listStateFilter('', '')).toEqual({});
    for (const chip of STATUS_CHIPS.filter(Boolean)) expect(listStateFilter(chip, '')).toEqual({ status: chip });
  });

  it('18, 20. reads ?state=; an older ?status=ITEMS_RECEIVED link opens "received" with chip Tất cả', () => {
    expect(parseStateTag('ready')).toBe('ready');
    expect(parseStateTag('received')).toBe('received');
    expect(parseStateTag('READY')).toBe('');
    expect(parseStateTag(null)).toBe('');
    expect(parseStateTag(null, 'ITEMS_RECEIVED')).toBe('received');
    expect(parseStateTag('ready', 'ITEMS_RECEIVED')).toBe('ready');
    expect(parseStatus('ITEMS_RECEIVED')).toBe('');
    expect(listStateFilter(parseStatus('ITEMS_RECEIVED'), parseStateTag(null, 'ITEMS_RECEIVED'))).toEqual({ status: 'PICKUPED', itemsReceived: true });
  });

  it('18. the page toggles a tag with one tap and keeps it when a chip is tapped', () => {
    expect(page).toContain("state: active ? null : tag");
    expect(page).toContain("update({ status: s || null, state: state || null })");
    expect(page).toContain('aria-pressed={active}');
  });

  it('19, 21. counts follow the tag; the export never offers the whole filter while a tag is on', () => {
    expect(page).toMatch(/useStatusCounts\([^)]*state, nonce\)/);
    expect(page).toContain('hasSearch: !!q || !!state');
  });

  it('every web language has the three strings, and no language keeps the Vietnamese text', () => {
    for (const lang of LANGS) {
      const web = JSON.parse(readFileSync(join(__dirname, `../locales/${lang}/orders.json`), 'utf8')).web;
      expect(Object.keys(web.state).sort()).toEqual(['label', 'ready', 'received']);
      for (const v of Object.values(web.state) as string[]) expect(v.trim()).not.toBe('');
      if (lang !== 'vi') expect(web.state.received).not.toBe('Đã nhận đồ, chưa hoàn tiền');
    }
  });
});
