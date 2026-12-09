/**
 * #1744 "Nhận đồ, trả sau": PUT /api/orders/{id} with `itemsReceived` marks the items back; the status stays PICKUPED.
 */
import { itemsReceivedJson, planItemsReceived } from '../../apps/api/lib/items-received';

const now = new Date('2026-12-03T07:00:00.000Z');
const rented = { orderType: 'RENT', status: 'PICKUPED', returnNotes: null as string | null };

describe('planItemsReceived (#1744)', () => {
  it('changes nothing when the body has no itemsReceived (installed apps)', () => {
    expect(planItemsReceived({ status: 'RETURNED', damageFee: 0 }, rented, 'Lan', now)).toEqual({ kind: 'none' });
    expect(planItemsReceived({ itemsReceived: 'yes' }, rented, 'Lan', now)).toEqual({ kind: 'none' });
  });

  it('S2: marks a rented order received now, by the caller, complete by default', () => {
    expect(planItemsReceived({ itemsReceived: true, returnNotes: 'Bẩn vạt váy' }, rented, 'Lan', now)).toEqual({
      kind: 'set',
      fields: { itemsReceivedAt: now, itemsReceivedByName: 'Lan', itemsComplete: true },
    });
  });

  it('S3: something missing needs a note, sent or stored', () => {
    expect(planItemsReceived({ itemsReceived: true, itemsComplete: false }, rented, 'Lan', now))
      .toEqual({ kind: 'error', code: 'RETURN_NOTE_REQUIRED' });
    expect(planItemsReceived({ itemsReceived: true, itemsComplete: false, returnNotes: '  ' }, rented, 'Lan', now))
      .toEqual({ kind: 'error', code: 'RETURN_NOTE_REQUIRED' });
    // an empty note in the body wins over the stored one
    expect(planItemsReceived({ itemsReceived: true, itemsComplete: false, returnNotes: '' }, { ...rented, returnNotes: 'Thiếu khăn' }, 'Lan', now))
      .toEqual({ kind: 'error', code: 'RETURN_NOTE_REQUIRED' });
    expect(planItemsReceived({ itemsReceived: true, itemsComplete: false }, { ...rented, returnNotes: 'Thiếu khăn voan' }, 'Lan', now))
      .toEqual({ kind: 'set', fields: { itemsReceivedAt: now, itemsReceivedByName: 'Lan', itemsComplete: false } });
  });

  it('S4: only a PICKUPED rental, and not in the same call as a status move', () => {
    for (const existing of [
      { ...rented, status: 'RESERVED' },
      { ...rented, status: 'RETURNED' },
      { ...rented, status: 'CANCELLED' },
      { ...rented, orderType: 'SALE', status: 'COMPLETED' },
    ]) {
      expect(planItemsReceived({ itemsReceived: true }, existing, 'Lan', now)).toEqual({ kind: 'error', code: 'INVALID_ORDER_STATUS' });
    }
    expect(planItemsReceived({ itemsReceived: true, status: 'RETURNED' }, rented, 'Lan', now))
      .toEqual({ kind: 'error', code: 'INVALID_ORDER_STATUS' });
    expect(planItemsReceived({ itemsReceived: true, status: 'PICKUPED' }, rented, 'Lan', now).kind).toBe('set');
  });

  it('S5: itemsReceived false takes the mark back', () => {
    const received = { ...rented, itemsReceivedAt: now, itemsReceivedByName: 'Lan' };
    expect(planItemsReceived({ itemsReceived: false }, received, 'Minh', now)).toEqual({
      kind: 'set',
      fields: { itemsReceivedAt: null, itemsReceivedByName: null, itemsComplete: null },
    });
  });

  it('sent again (note fixed later): who and when stay the first receive', () => {
    const first = new Date('2026-12-03T07:00:00.000Z');
    const later = new Date('2026-12-04T02:00:00.000Z');
    const received = { ...rented, itemsReceivedAt: first.toISOString(), itemsReceivedByName: 'Lan' };
    expect(planItemsReceived({ itemsReceived: true, itemsComplete: false, returnNotes: 'Thiếu khăn voan' }, received, 'Minh', later))
      .toEqual({ kind: 'set', fields: { itemsReceivedAt: first, itemsReceivedByName: 'Lan', itemsComplete: false } });
  });

  it('S6: JSON shape, null when not received', () => {
    expect(itemsReceivedJson({})).toEqual({ itemsReceivedAt: null, itemsReceivedByName: null, itemsComplete: null });
    expect(itemsReceivedJson({ itemsReceivedAt: now, itemsReceivedByName: 'Lan', itemsComplete: true }))
      .toEqual({ itemsReceivedAt: '2026-12-03T07:00:00.000Z', itemsReceivedByName: 'Lan', itemsComplete: true });
  });
});
