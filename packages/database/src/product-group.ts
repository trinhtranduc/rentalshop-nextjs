/**
 * #1305 Child products (loại).
 *
 * A main product is a `ProductGroup`; a variant is a plain `Product` row with `groupId`. Stock, availability, orders,
 * barcodes and bills already work per productId, so a variant needs no new rule there, and an installed app sees
 * each variant as one ordinary product.
 *
 * What this file owns is the part that must not drift (spec rules 4, 5, 32): deposit, images, category and
 * description are the same on every variant; rent price, sale price, cost price, pricing type, duration config and
 * pricing options are the same on every variant that has no own price. Every write path goes through
 * `propagateGroupShared` / `updateGroupShared`.
 */
import { prisma } from './client';
import { normalizePricingOptions } from './product-pricing-normalize';

export const MAX_VARIANTS = 50;
export const MAX_VARIANT_NAME = 40;

/** Same on every variant of a group (rule 4). */
const SHARED_FIELDS = ['deposit', 'images', 'categoryId', 'description'] as const;
/** Same on every variant without an own price (rule 5). */
const PRICE_FIELDS = ['rentPrice', 'salePrice', 'costPrice', 'pricingType', 'durationConfig'] as const;

export type VariantErrorCode =
  | 'PRODUCT_VARIANT_NAME_REQUIRED'
  | 'PRODUCT_VARIANT_NAME_DUPLICATE'
  | 'PRODUCT_VARIANT_LIMIT';

const nameKey = (name: string) => name.trim().toLowerCase();

export function variantFullName(groupName: string, variantName: string): string {
  return `${groupName.trim()} · ${variantName.trim()}`;
}

/**
 * Rule 6. `names` are the variants being written, `existing` the names already in the group.
 * Returns the error code, or null when the set is fine.
 */
export function checkVariantNames(names: string[], existing: string[] = []): VariantErrorCode | null {
  for (const name of names) {
    if (typeof name !== 'string' || name.trim() === '' || name.trim().length > MAX_VARIANT_NAME) {
      return 'PRODUCT_VARIANT_NAME_REQUIRED';
    }
  }
  if (names.length + existing.length > MAX_VARIANTS) return 'PRODUCT_VARIANT_LIMIT';
  const seen = new Set(existing.map(nameKey));
  for (const name of names) {
    const key = nameKey(name);
    if (seen.has(key)) return 'PRODUCT_VARIANT_NAME_DUPLICATE';
    seen.add(key);
  }
  return null;
}

function assertNames(names: string[], existing: string[] = []): void {
  const code = checkVariantNames(names, existing);
  if (code) throw new Error(code);
}

type Db = typeof prisma;

function pick<T extends object>(source: T, keys: readonly string[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const key of keys) if ((source as any)[key] !== undefined) out[key] = (source as any)[key];
  return out;
}

/** Pricing options as rows for another product (no id, no createdAt). */
function optionRows(options: any[] | undefined, productId: number) {
  return (options || []).map((o) => ({
    productId,
    type: o.type,
    price: o.price,
    unit: o.unit ?? null,
    blockSize: o.blockSize ?? null,
    blockTiers: o.blockTiers ?? undefined,
    blockStartDay: o.blockStartDay ?? null,
    blockExtraMode: o.blockExtraMode ?? null,
    blockExtraPrice: o.blockExtraPrice ?? null,
    isDefault: !!o.isDefault,
    isActive: o.isActive !== false,
    sortOrder: o.sortOrder ?? 0,
  }));
}

async function replaceOptions(tx: Db, productId: number, options: any[] | undefined) {
  await tx.productPricingOption.deleteMany({ where: { productId } });
  const rows = optionRows(options, productId);
  if (rows.length > 0) await tx.productPricingOption.createMany({ data: rows as any });
}

/** An 11-digit barcode no product of the shop uses (the apps make the same kind, #994). */
async function newBarcode(tx: Db, merchantId: number): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = String(Math.floor(1e10 + Math.random() * 9e10));
    const taken = await tx.product.findFirst({ where: { merchantId, barcode: code }, select: { id: true } as any });
    if (!taken) return code;
  }
  throw new Error('BARCODE_GENERATION_FAILED');
}

export interface VariantStockInput {
  outletId: number;
  stock: number;
  isListed?: boolean;
}

export interface VariantInput {
  variantName: string;
  barcode?: string | null;
  ownPrice?: boolean;
  rentPrice?: number;
  salePrice?: number | null;
  outletStock: VariantStockInput[];
}

/** The part every variant of a group shares, plus the group price. */
export interface GroupTemplate {
  merchantId: number;
  categoryId: number;
  description?: string | null;
  deposit?: number;
  images?: any;
  rentPrice: number;
  salePrice?: number | null;
  costPrice?: number | null;
  pricingType?: string | null;
  durationConfig?: string | null;
  pricingOptions?: any[];
  /** a client that sent `pricingSchemaVersion: 2` may create a BLOCK option (#1189) */
  allowBlock?: boolean;
}

async function createVariant(
  tx: Db,
  groupId: number,
  groupName: string,
  template: GroupTemplate,
  v: VariantInput,
  sort: number
) {
  const own = v.ownPrice === true;
  const rentPrice = own && v.rentPrice !== undefined ? v.rentPrice : template.rentPrice;
  const salePrice = own && v.salePrice !== undefined ? v.salePrice : template.salePrice;
  const barcode =
    v.barcode && v.barcode.trim() !== '' ? v.barcode.trim() : await newBarcode(tx, template.merchantId);
  const totalStock = (v.outletStock || []).reduce((sum, s) => sum + (Number(s.stock) || 0), 0);
  const product = await tx.product.create({
    data: {
      merchantId: template.merchantId,
      categoryId: template.categoryId,
      name: variantFullName(groupName, v.variantName),
      description: template.description ?? null,
      barcode,
      totalStock,
      deposit: template.deposit ?? 0,
      images: template.images ?? [],
      rentPrice,
      salePrice: salePrice ?? null,
      costPrice: template.costPrice ?? null,
      pricingType: (template.pricingType as any) ?? null,
      durationConfig: template.durationConfig ?? null,
      groupId,
      variantName: v.variantName.trim(),
      ownPrice: own,
      variantSort: sort,
    } as any,
  });
  // An own-price variant gets one option at its own price (same type as the group's), so the price screens that read
  // the option list show its price, not the group's.
  const options = own
    ? [{ type: template.pricingType === 'DAILY' ? 'DAILY' : 'FIXED', price: rentPrice, isDefault: true, isActive: true, sortOrder: 0 }]
    : normalizePricingOptions(template.pricingOptions, { allowBlock: template.allowBlock });
  if (options.length > 0) await tx.productPricingOption.createMany({ data: optionRows(options, product.id) as any });
  const rows = (v.outletStock || []).map((s) => ({
    productId: product.id,
    outletId: s.outletId,
    stock: s.stock,
    available: s.stock,
    renting: 0,
    isListed: s.isListed !== false,
  }));
  if (rows.length > 0) await tx.outletStock.createMany({ data: rows as any });
  return product;
}

/** A new main product with its variants, in one transaction (rule 2, 3). */
export async function createGroupWithVariants(
  input: GroupTemplate & { name: string; variants: VariantInput[] }
) {
  assertNames(input.variants.map((v) => v.variantName));
  // like createProduct: the default option sets the product price and type
  const options = normalizePricingOptions(input.pricingOptions, { allowBlock: input.allowBlock });
  const def = options.find((o: any) => o.isDefault) || options[0];
  // a BLOCK default keeps pricingType FIXED and rentPrice = day-1 price, as db.products.create does (#1189)
  const template: GroupTemplate = def ? { ...input, rentPrice: def.price, pricingType: def.type === 'BLOCK' ? 'FIXED' : def.type } : input;
  return prisma.$transaction(async (tx: any) => {
    const group = await tx.productGroup.create({ data: { merchantId: input.merchantId, name: input.name.trim() } });
    const variants: any[] = [];
    for (let i = 0; i < input.variants.length; i++) {
      variants.push(await createVariant(tx, group.id, group.name, template, input.variants[i], i));
    }
    return { group, variants };
  });
}

/**
 * Rule 10: a plain product becomes the first variant of a new group. It keeps its id, stock, barcode and orders.
 * The new variants copy its shared part and its price.
 */
export async function convertProductToGroup(
  productId: number,
  input: { variantName: string; newVariants: VariantInput[] }
) {
  assertNames([input.variantName, ...input.newVariants.map((v) => v.variantName)]);
  return prisma.$transaction(async (tx: any) => {
    const product = await tx.product.findUnique({ where: { id: productId }, include: { pricingOptions: true } });
    if (!product || product.deletedAt) throw new Error('PRODUCT_NOT_FOUND');
    if (product.groupId) throw new Error('PRODUCT_ALREADY_VARIANT');
    const group = await tx.productGroup.create({ data: { merchantId: product.merchantId, name: product.name } });
    await tx.product.update({
      where: { id: product.id },
      data: {
        groupId: group.id,
        variantName: input.variantName.trim(),
        variantSort: 0,
        ownPrice: false,
        name: variantFullName(group.name, input.variantName),
      },
    });
    const template: GroupTemplate = {
      merchantId: product.merchantId,
      categoryId: product.categoryId,
      description: product.description,
      deposit: product.deposit,
      images: product.images,
      rentPrice: product.rentPrice,
      salePrice: product.salePrice,
      costPrice: product.costPrice,
      pricingType: product.pricingType,
      durationConfig: product.durationConfig,
      pricingOptions: product.pricingOptions,
    };
    const added: any[] = [];
    for (let i = 0; i < input.newVariants.length; i++) {
      added.push(await createVariant(tx, group.id, group.name, template, input.newVariants[i], i + 1));
    }
    return { group, firstVariantId: product.id, variants: added };
  });
}

/** Add variants to a group that exists. They copy the shared part and the group price. */
export async function addVariants(groupId: number, variants: VariantInput[]) {
  return prisma.$transaction(async (tx: any) => {
    const group = await tx.productGroup.findUnique({ where: { id: groupId } });
    if (!group || group.deletedAt) throw new Error('PRODUCT_GROUP_NOT_FOUND');
    const current = await tx.product.findMany({ where: { groupId, deletedAt: null } });
    assertNames(variants.map((v) => v.variantName), current.map((p: any) => p.variantName || ''));
    if (current.length === 0) throw new Error('PRODUCT_GROUP_NOT_FOUND');
    const source = current.find((p: any) => !p.ownPrice) || current[0];
    const template: GroupTemplate = {
      merchantId: group.merchantId,
      categoryId: source.categoryId,
      description: source.description,
      deposit: source.deposit,
      images: source.images,
      rentPrice: source.rentPrice,
      salePrice: source.salePrice,
      costPrice: source.costPrice,
      pricingType: source.pricingType,
      durationConfig: source.durationConfig,
      pricingOptions: source.pricingOptions,
    };
    let sort = Math.max(...current.map((p: any) => p.variantSort || 0)) + 1;
    const added: any[] = [];
    for (const v of variants) added.push(await createVariant(tx, groupId, group.name, template, v, sort++));
    return { group, variants: added };
  });
}

/** Rule 3: a new main name renames every variant. */
export async function renameGroup(groupId: number, name: string) {
  return prisma.$transaction(async (tx: any) => {
    const group = await tx.productGroup.update({ where: { id: groupId }, data: { name: name.trim() } });
    const variants = await tx.product.findMany({ where: { groupId, deletedAt: null } });
    for (const v of variants) {
      await tx.product.update({ where: { id: v.id }, data: { name: variantFullName(group.name, v.variantName || '') } });
    }
    return group;
  });
}

/**
 * Rules 4, 5: copy the shared part of one variant to its siblings. With `price: true` the price part goes too, to the
 * siblings without an own price; a variant with an own price never pushes its price out.
 */
export async function propagateGroupShared(tx: any, sourceId: number, opts: { price?: boolean } = {}) {
  const source = await tx.product.findUnique({ where: { id: sourceId }, include: { pricingOptions: true } });
  if (!source?.groupId) return;
  const siblings = await tx.product.findMany({ where: { groupId: source.groupId, deletedAt: null, id: { not: source.id } } });
  const pushPrice = !!opts.price && !source.ownPrice;
  for (const sibling of siblings) {
    const data: Record<string, any> = pick(source, SHARED_FIELDS);
    const copyPrice = pushPrice && !sibling.ownPrice;
    if (copyPrice) Object.assign(data, pick(source, PRICE_FIELDS));
    await tx.product.update({ where: { id: sibling.id }, data });
    if (copyPrice) await replaceOptions(tx, sibling.id, source.pricingOptions);
  }
}

/** The group's own edit (the main product screen): shared part to all variants, price to those without an own price. */
export async function updateGroupShared(
  groupId: number,
  input: Partial<Record<(typeof SHARED_FIELDS)[number] | (typeof PRICE_FIELDS)[number], any>> & { pricingOptions?: any[] }
) {
  return prisma.$transaction(async (tx: any) => {
    const variants = await tx.product.findMany({ where: { groupId, deletedAt: null } });
    const options = input.pricingOptions !== undefined ? normalizePricingOptions(input.pricingOptions) : null;
    const price: Record<string, any> = pick(input, PRICE_FIELDS);
    if (options && options.length > 0) {
      const def = options.find((o: any) => o.isDefault) || options[0];
      price.rentPrice = def.price;
      price.pricingType = def.type;
    }
    for (const v of variants) {
      const data: Record<string, any> = pick(input, SHARED_FIELDS);
      if (!v.ownPrice) Object.assign(data, price);
      if (Object.keys(data).length > 0) await tx.product.update({ where: { id: v.id }, data });
      if (options && !v.ownPrice) await replaceOptions(tx, v.id, options);
    }
    return variants.length;
  });
}

interface StoredPrice {
  groupId: number | null;
  ownPrice: boolean;
  rentPrice: number;
  salePrice?: number | null;
  costPrice?: number | null;
  pricingType?: string | null;
  durationConfig?: string | null;
}

/**
 * Rule 13: an update of one variant from an app that knows nothing of variants.
 * - a new name is ignored (the name is "<group> · <variant>");
 * - a price different from the stored one makes the variant "own price" with the price sent;
 * - `ownPrice` sent explicitly (a new app) is kept as sent.
 * A plain product is returned as it came.
 */
export function applyVariantUpdateRules<T extends Record<string, any>>(stored: StoredPrice, input: T): T {
  if (!stored.groupId) return input;
  const out: Record<string, any> = { ...input };
  delete out.name;
  if (out.ownPrice === undefined) {
    const changed = PRICE_FIELDS.some((f) => out[f] !== undefined && out[f] !== (stored as any)[f]);
    if (changed) out.ownPrice = true;
  }
  return out as T;
}
