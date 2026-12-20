/**
 * #1305 loại on the public shop (spec rules 26-28): the API lists every loại as a product with `groupId` and
 * `variantName`; with the `productVariants` flag on the page shows one tile per main product. Flag off, or a list
 * without `groupId` (old API), gives one tile per product exactly as before. Pure; tests/web-products-variants.test.ts.
 */

export interface VariantProduct {
  id: number;
  name: string;
  groupId?: number | null;
  variantName?: string | null;
}

export interface ProductTile<P extends VariantProduct> {
  /** the product the tile opens: the first loại of the group, or the product itself */
  product: P;
  /** every loại of the group in list order; null = a plain product */
  variants: Array<{ product: P; label: string }> | null;
  /** the main product's name ("Áo dài"); a plain product's own name */
  name: string;
}

/** "Áo dài · S" with variantName "S" -> "Áo dài"; any other name stays as it is. */
export function groupNameOf(p: VariantProduct): string {
  const v = (p.variantName || '').trim();
  const tail = v ? ` · ${v}` : '';
  return tail && p.name.endsWith(tail) ? p.name.slice(0, p.name.length - tail.length) : p.name;
}

export const variantLabelOf = (p: VariantProduct): string => (p.variantName || '').trim() || p.name;

/**
 * One tile per main product (flag on): the loại of a `groupId` that sit on the page are gathered under the first one;
 * a tile with one loại on this page still opens as a group (the others may be on another page or not listed here).
 */
export function groupTiles<P extends VariantProduct>(products: P[], enabled: boolean): Array<ProductTile<P>> {
  const tiles: Array<ProductTile<P>> = [];
  const byGroup = new Map<number, ProductTile<P>>();
  for (const p of products) {
    if (!enabled || p.groupId == null) {
      tiles.push({ product: p, variants: null, name: p.name });
      continue;
    }
    const known = byGroup.get(p.groupId);
    if (known) {
      known.variants!.push({ product: p, label: variantLabelOf(p) });
      continue;
    }
    const tile: ProductTile<P> = { product: p, variants: [{ product: p, label: variantLabelOf(p) }], name: groupNameOf(p) };
    byGroup.set(p.groupId, tile);
    tiles.push(tile);
  }
  return tiles;
}

/** The tile that holds a product (an opened loại, an image-search hit); null when it is not on the page. */
export function tileOf<P extends VariantProduct>(tiles: Array<ProductTile<P>>, productId: number): ProductTile<P> | null {
  return tiles.find((t) => t.product.id === productId || t.variants?.some((v) => v.product.id === productId)) ?? null;
}

/**
 * The loại a tile shows its price from: the lowest main price (`mainAmount`, null = no price counts as highest);
 * `differs` = the loại do not all cost the same, so the card says "từ".
 */
export function lowestLoai<P extends VariantProduct>(
  tile: ProductTile<P>,
  mainAmount: (p: P) => number | null
): { product: P; differs: boolean } {
  if (!tile.variants || tile.variants.length === 0) return { product: tile.product, differs: false };
  let best = tile.variants[0].product;
  let bestAmount = mainAmount(best);
  let differs = false;
  for (const v of tile.variants.slice(1)) {
    const a = mainAmount(v.product);
    if (a !== bestAmount) differs = true;
    if (a != null && (bestAmount == null || a < bestAmount)) {
      best = v.product;
      bestAmount = a;
    }
  }
  return { product: best, differs };
}
