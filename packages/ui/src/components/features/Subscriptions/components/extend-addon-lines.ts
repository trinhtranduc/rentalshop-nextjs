import type { AddonEndReason, AddonExtensionLine } from '@rentalshop/utils';

/**
 * #1841 text of the add-on rows in the Extend Subscription dialog (English, like the rest of the dialog).
 * The rows come from `addonLines` of GET /api/subscriptions/[id]/extend/calculate.
 */

const KIND_WORDS: Record<string, [string, string]> = {
  outlets: ['outlet', 'outlets'],
  users: ['user', 'users'],
  products: ['product', 'products'],
  customers: ['customer', 'customers'],
  orders: ['order', 'orders'],
};

const quantity = (n: number, kind: string) =>
  `+${n.toLocaleString('en-US')} ${n === 1 ? KIND_WORDS[kind][0] : KIND_WORDS[kind][1]}`;

/** "Chấm công", "Thêm sản phẩm (+100 products)", or an old add-on's limits "+2 outlets, +1 user". */
export function addonLineLabel(line: AddonExtensionLine): string {
  if (line.limitKind === 'feature') return line.name || 'Feature add-on';
  let qty = '';
  if (line.limitKind && KIND_WORDS[line.limitKind] && line.units != null) {
    qty = quantity(line.units, line.limitKind);
  } else {
    const limits = (line.limits || {}) as Record<string, number>;
    qty = Object.keys(KIND_WORDS)
      .filter((k) => (Number(limits[k]) || 0) > 0)
      .map((k) => quantity(Number(limits[k]), k))
      .join(', ');
  }
  if (line.name) return qty ? `${line.name} (${qty})` : line.name;
  return qty || 'Add-on';
}

export const ADDON_END_REASON_TEXT: Record<AddonEndReason, string> = {
  pricePaused: 'price row paused',
  removeAtPeriodEnd: 'marked to remove at period end',
  ended: 'ended before this extension',
};

/** "Renews", or "Ends 31/01/2027 · price row paused" ("Ended …" once the date has passed). */
export function addonLineStatus(
  line: AddonExtensionLine,
  now: Date,
  formatDate: (iso: string) => string
): { renews: boolean; text: string } {
  if (line.renew) return { renews: true, text: 'Renews' };
  const reason = line.endReason ? ADDON_END_REASON_TEXT[line.endReason] : 'not renewed';
  if (!line.endsAt) return { renews: false, text: `Not renewed · ${reason}` };
  const past = new Date(line.endsAt).getTime() <= now.getTime();
  return { renews: false, text: `${past ? 'Ended' : 'Ends'} ${formatDate(line.endsAt)} · ${reason}` };
}

/** The sentence under the rows; null without add-ons. */
export function addonLinesNote(lines: AddonExtensionLine[]): string | null {
  if (!lines.length) return null;
  const ending = lines.filter((l) => !l.renew);
  if (!ending.length) return 'All add-ons renew with this extension.';
  if (ending.length === lines.length) return 'No add-on renews: none is charged, each stops on the date shown.';
  return `Not renewed (not charged): ${ending.map(addonLineLabel).join(', ')}. The others renew.`;
}

/** Calculation Details steps 3 and 4: the renewed add-on lines, then plan + add-ons = total. Null without add-ons. */
export function addonFormulaSteps(
  lines: AddonExtensionLine[],
  totals: { planPrice: number; addonPrice: number; totalPrice: number },
  money: (n: number) => string
): { addons: string; total: string } | null {
  if (!lines.length) return null;
  const parts = lines.filter((l) => l.renew).map((l) => `${addonLineLabel(l)} ${money(l.price)}`);
  const addons = parts.length
    ? `Add-ons renewed: ${parts.join(' + ')} = ${money(totals.addonPrice)}`
    : `Add-ons renewed: none = ${money(0)}`;
  const total = `Total: plan ${money(totals.planPrice)} + add-ons ${money(totals.addonPrice)} = ${money(totals.totalPrice)}`;
  return { addons, total };
}
