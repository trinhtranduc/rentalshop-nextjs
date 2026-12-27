// ============================================================================
// NEW: CORRECT DUAL ID PRODUCT FUNCTIONS
// ============================================================================
// This file contains only the correct product functions that follow the dual ID system:
// - Input: id (number)
// - Database: queries by id, uses CUIDs for relationships
// - Return: includes both id (CUID) and id (number)

import { prisma } from './client';
import { normalizePricingOptions, pricingOptionsDeleteWhere, withoutEchoedBlockShim } from './product-pricing-normalize';
import { applyVariantUpdateRules, propagateGroupShared } from './product-group';
import { Prisma } from '@prisma/client';
import type { ProductSearchFilter } from '@rentalshop/types';
import { ORDER_STATUS, ORDER_TYPE } from '@rentalshop/constants';
import { removeVietnameseDiacritics } from '@rentalshop/utils';
import { splitSearchWords, buildSearchWordTerm, projectSearchColumnSql } from './product-search-words';

/**
 * #742: a blank barcode means "no barcode". Store NULL, never '', because the unique index
 * (merchantId, barcode) would otherwise allow only one product per shop without a barcode.
 * A real barcode is kept exactly as sent. undefined stays undefined (field not sent).
 */
export function normalizeBarcode<T>(barcode: T): T | null {
  if (typeof barcode === 'string' && barcode.trim() === '') return null;
  return barcode;
}

// ============================================================================
// PRODUCT NAME SEARCH — shared with buildOrderSearchConditions() semantics
// ============================================================================
// Matches the order-search rules (see packages/database/src/order.ts):
//   1. Word-prefix matching: a term must start the whole value OR start any word
//      inside it. "dai" matches "Áo dài" (word start) but "ai" does not (mid-word).
//      A word also starts after punctuation: "xanh" matches "Mẫu (Xanh Ngọc)" (#1009).
//      Rules and the SQL projection live in ./product-search-words.ts.
//   2. Always accent-insensitive (#1250): query and name are folded the same way, so "Họa" finds
//      "Hoạ", and "ao" / "áo" find "Áo" (rules in ./product-search-words.ts).
// Multi-word queries require ALL words to match (AND), each in the product name.

/**
 * Resolve product IDs whose name matches the search term at the DB level
 * (the only place the accent rules above can be enforced correctly).
 * Returns `null` if the raw query fails (e.g. unaccent/normalize unavailable) so the
 * caller can fall back to the legacy Prisma `contains` matching without regressing.
 */
async function findMatchingProductIds(searchInput: string, merchantId?: number): Promise<number[] | null> {
  const words = splitSearchWords(searchInput);
  if (words.length === 0) return [];

  try {
    const perWord = words.map((word: string) => {
      const { pattern } = buildSearchWordTerm(word);
      const nameSql = projectSearchColumnSql('name');
      return Prisma.sql`(${nameSql} LIKE ${pattern})`;
    });
    // ALL words must match (AND). Scope to merchant so the LIMIT budget isn't consumed
    // by other tenants (a broad term like "ao" can match a lot).
    const nameCondition = Prisma.join(perWord, ' AND ');
    const merchantFilter = merchantId != null
      ? Prisma.sql`AND "merchantId" = ${merchantId}`
      : Prisma.empty;
    const rows: Array<{ id: number }> = await prisma.$queryRaw`
      SELECT id FROM "Product"
      WHERE ${nameCondition}
      ${merchantFilter}
      AND "deletedAt" IS NULL
      LIMIT 1000
    `;
    return rows.map((r) => Number(r.id));
  } catch {
    return null;
  }
}

/**
 * Build the `where.OR` array for a product text search: DB-level name matching
 * (via findMatchingProductIds) OR a barcode match (the code contains the typed text).
 * Falls back to legacy per-word Prisma `contains` on the name if the raw query is unavailable.
 */
async function buildProductSearchOr(
  searchTerm: string,
  merchantId: number | undefined,
  barcodeCondition: any
): Promise<any[]> {
  const ids = await findMatchingProductIds(searchTerm, merchantId);

  if (ids === null) {
    // Fallback: legacy word-by-word contains (accent-insensitive on the term only).
    // Same words as the SQL path (#1009): punctuation splits words, empty pieces are dropped.
    const words = splitSearchWords(searchTerm);
    if (words.length === 0) return [barcodeCondition];
    const andConditions = words.map((word: string) => {
      const originalWord = word.toLowerCase();
      const normalizedWord = removeVietnameseDiacritics(originalWord);
      const wordConditions: any[] = [
        { name: { contains: originalWord, mode: 'insensitive' } },
      ];
      if (normalizedWord !== originalWord) {
        wordConditions.push(
          { name: { contains: normalizedWord, mode: 'insensitive' } }
        );
      }
      return { OR: wordConditions };
    });
    return [{ AND: andConditions }, barcodeCondition];
  }

  const or: any[] = [barcodeCondition];
  if (ids.length > 0) or.unshift({ id: { in: ids } });
  return or;
}

// ============================================================================
// PRODUCT LOOKUP FUNCTIONS (BY PUBLIC ID)
// ============================================================================

/**
 * Get product by id (number) - follows dual ID system
 * SECURITY: Enforces merchant isolation to prevent cross-tenant access
 */
export async function getProductById(id: number, merchantId: number) {
  // Find merchant by id
  const merchant = await prisma.merchant.findUnique({
    where: { id: merchantId },
    select: { id: true }
  });
  
  if (!merchant) {
    throw new Error(`Merchant with id ${merchantId} not found`);
  }

  return await prisma.product.findFirst({
    where: { 
      id,
      merchantId: merchant.id, // Use CUID for merchant isolation
      deletedAt: null, // #389 soft-deleted products are gone
    },
    include: {
      merchant: {
        select: {
          id: true,
          name: true,
        },
      },
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      outletStock: {
        select: {
          id: true,
          stock: true,
          available: true,
          renting: true,
          outlet: {
            select: {
      id: true,
              name: true,
              address: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Get product by barcode - follows dual ID system
 * SECURITY: Enforces merchant isolation to prevent cross-tenant access
 */
export async function getProductByBarcode(barcode: string, merchantId: number) {
  // Find merchant by id to get the CUID
  const merchant = await prisma.merchant.findUnique({
    where: { id: merchantId },
    select: { id: true }
  });
  
  if (!merchant) {
    throw new Error(`Merchant with id ${merchantId} not found`);
  }

  return await prisma.product.findFirst({
    where: { 
      barcode,
      merchantId: merchant.id, // Use CUID for merchant isolation
      deletedAt: null,
    },
    include: {
      merchant: {
        select: {
          id: true,
          name: true,
        },
      },
      category: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });
}

// ============================================================================
// PRODUCT SEARCH FUNCTIONS
// ============================================================================

/**
 * Build order by clause for product queries.
 * When sorting by `name`, Postgres uses the `natural_sort` ICU collation
 * (und-u-kn-true) on Product.name so embedded numbers sort numerically
 * (B2 < B3 < B19), not lexicographically (B19 before B2).
 */
function buildProductOrderByClause(sortBy?: string, sortOrder?: string): any {
  const validSortFields = [
    'createdAt', 'updatedAt', 'name', 'rentPrice', 'salePrice', 'totalStock'
  ];
  
  const field = validSortFields.includes(sortBy || '') ? sortBy : 'name';
  const order = sortOrder === 'desc' ? 'desc' : 'asc';
  
  return { [field as string]: order };
}

/**
 * Search products - follows dual ID system
 * Input: ids (numbers), Output: ids (numbers)
 */
export async function searchProducts(filters: ProductSearchFilter) {
  const {
    merchantId,
    outletId,
    categoryId,
    categoryIds,
    search,
    q, // Add q parameter support
    page = 1,
    limit = 20,
    offset, // Add offset support
    isActive = true,
    available,
    minPrice,
    maxPrice,
    sortBy,
    sortOrder
  } = filters;

  // Use offset if provided, otherwise calculate from page
  const skip = offset !== undefined ? offset : (page - 1) * limit;

  // Build where clause
  const where: any = {
    isActive,
    deletedAt: null, // #389 soft-deleted products never list
  };

  if (merchantId) {
    // Find merchant by id
    const merchant = await prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { id: true }
    });
    
    if (merchant) {
      where.merchantId = merchant.id; // Use CUID
    }
  }

  if (Array.isArray(categoryIds) && categoryIds.length > 0) {
    // #1536 any of several categories (the merchant filter above keeps it inside the shop)
    where.categoryId = { in: categoryIds };
  } else if (categoryId) {
    // Find category by id
    const category = await prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true }
    });
    
    if (category) {
      where.categoryId = category.id; // Use number ID (Category uses Int id)
    }
  }

  // Handle search query - use 'q' parameter first, fallback to 'search' for backward compatibility
  // Word-prefix + accent-insensitive matching (see buildProductSearchOr / order.ts):
  // "Áo dài đỏ" matches products whose name contains ALL words as word-prefixes.
  const searchQuery = q || search;
  if (searchQuery) {
    const searchTerm = searchQuery.trim();
    const words = searchTerm.split(/\s+/).filter((word: string) => word.length > 0);

    if (words.length > 0) {
      // Barcode: the code contains the typed text, so a partial code and a full scan both match.
      const barcodeCondition = { barcode: { contains: searchTerm, mode: 'insensitive' } };
      where.OR = await buildProductSearchOr(searchTerm, where.merchantId, barcodeCondition);
    }
  }

  // If outletId is specified, filter products by outlet (include all products at that outlet, including qty = 0)
  // Only filter by stock > 0 if available filter is explicitly set to true
  if (outletId) {
    // Find outlet by id
    const outlet = await prisma.outlet.findUnique({
      where: { id: outletId },
      select: { id: true }
    });
    
    if (outlet) {
      // If available filter is not set or is false, show all products at outlet (including qty = 0)
      // If available filter is true, only show products with stock > 0
      if (available === true) {
      where.outletStock = {
        some: {
          outletId: outlet.id, // Use CUID
            available: { gt: 0 }
          }
        };
      } else {
        // Show all products at outlet, including those with qty = 0
        where.outletStock = {
          some: {
            outletId: outlet.id // Use CUID, no stock filter
        }
      };
      }
    }
  }

  // Add availability filter (only if outletId is not specified, as outletId filter already handles available)
  // Only filter when available=true is explicitly set - show all products (including qty = 0 and < 0) otherwise
  if (available === true && !outletId) {
      where.outletStock = {
        some: {
          available: { gt: 0 }
        }
      };
        }
  // If available=false or undefined, don't filter - show all products

  // Add price range filters
  if (minPrice !== undefined || maxPrice !== undefined) {
    where.rentPrice = {};
    if (minPrice !== undefined) where.rentPrice.gte = minPrice;
    if (maxPrice !== undefined) where.rentPrice.lte = maxPrice;
  }

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      select: {
      id: true,
        name: true,
        description: true,
        barcode: true,
        totalStock: true,
        rentPrice: true,
        salePrice: true,
        deposit: true,
        images: true,
        isActive: true,
        embeddingGeneratedAt: true,
        pricingType: true,
        durationConfig: true,
        groupId: true,
        variantName: true,
        ownPrice: true,
        variantSort: true,
        createdAt: true,
        updatedAt: true,
        pricingOptions: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            type: true,
            price: true,
            unit: true,
            blockSize: true,
            blockTiers: true,
            blockStartDay: true,
            blockExtraMode: true,
            blockExtraPrice: true,
            isDefault: true,
            isActive: true,
            sortOrder: true
          }
        },
        category: {
          select: {
      id: true,
            name: true
          }
        },
        merchant: {
          select: {
      id: true,
            name: true
          }
        },
        outletStock: {
          select: {
            id: true,
            stock: true,
            available: true,
            renting: true,
            outlet: {
              select: {
      id: true,
                name: true,
                address: true
              }
            }
          }
        }
      },
      orderBy: buildProductOrderByClause(sortBy, sortOrder),
      take: limit,
      skip: skip
    }),
    prisma.product.count({ where })
  ]);

  // Transform to match expected types
  const transformedProducts = products.map((product: any) => {
    // Calculate total renting from all outlets
    const totalRenting = product.outletStock.reduce((sum: number, stock: any) => sum + (stock.renting || 0), 0);
    // Calculate available at product level: totalStock - totalRenting
    const available = Math.max(0, (product.totalStock || 0) - totalRenting);
    
    return {
      id: product.id, // Return id (number) for external use
      name: product.name,
      description: product.description,
      barcode: product.barcode,
      totalStock: product.totalStock,
      // Align with Product type / list UI: rollup across all outlets
      stock: product.totalStock ?? 0,
      renting: totalRenting,
      available: available, // Product-level available = totalStock - sum(renting from all outlets)
      rentPrice: product.rentPrice,
      salePrice: product.salePrice,
      costPrice: product.costPrice, // Include costPrice (giá vốn)
      deposit: product.deposit,
      images: product.images,
      isActive: product.isActive,
      embeddingGeneratedAt: product.embeddingGeneratedAt,
      pricingType: product.pricingType,
      durationConfig: product.durationConfig,
      pricingOptions: product.pricingOptions ?? [],
      // #1305 old apps ignore these; null / false for a plain product
      groupId: product.groupId ?? null,
      variantName: product.variantName ?? null,
      ownPrice: product.ownPrice ?? false,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      category: {
        id: product.category.id, // Return id (number)
        name: product.category.name,
      },
      merchant: {
        id: product.merchant.id, // Return id (number)
        name: product.merchant.name,
      },
      outletStock: product.outletStock.map((stock: any) => ({
        id: stock.id, // Keep CUID for internal use
        stock: stock.stock,
        // Calculate available = stock - renting (ensure it's always correct)
        available: Math.max(0, (stock.stock || 0) - (stock.renting || 0)),
        renting: stock.renting,
        outlet: {
          id: stock.outlet.id, // Return id (number)
          name: stock.outlet.name,
          address: stock.outlet.address,
        },
      })),
    };
  });

  return {
    products: transformedProducts,
    total,
    page: offset !== undefined ? Math.floor(offset / limit) + 1 : page,
    limit,
    offset: skip,
    hasMore: skip + limit < total,
    totalPages: Math.ceil(total / limit),
  };
}

// ============================================================================
// DEFAULT CATEGORY FUNCTIONS
// ============================================================================

/**
 * Get or create default category for merchant
 */
async function getOrCreateDefaultCategory(merchantId: number): Promise<any> {
  const { DEFAULT_CATEGORY_NAMES, getOnboardingCopy } = await import('./onboarding-seed-i18n');

  // Prefer isDefault, then known localized default names (General / Chung)
  const existingDefault =
    (await prisma.category.findFirst({
      where: { merchantId, isDefault: true, isActive: true },
    })) ||
    (await prisma.category.findFirst({
      where: {
        merchantId,
        name: { in: [...DEFAULT_CATEGORY_NAMES] },
        isActive: true,
      },
    }));

  if (existingDefault) {
    console.log('✅ Found existing default category:', existingDefault.id);
    return existingDefault;
  }

  // Create default category if not exists (Vietnamese default — primary market)
  console.log('🔧 Creating default category for merchant:', merchantId);
  const { category } = getOnboardingCopy('vi');

  const defaultCategory = await prisma.category.create({
    data: {
      name: category.name,
      description: category.description,
      merchantId: merchantId,
      isActive: true,
      isDefault: true,
    }
  });

  console.log('✅ Created default category:', defaultCategory.id);
  return defaultCategory;
}

// ============================================================================
// PRODUCT CREATION FUNCTIONS
// ============================================================================

/**
 * Create new product - follows dual ID system
 * Input: ids (numbers), Output: id (number)
 */
// normalizePricingOptions: ./product-pricing-normalize (#951: a 0đ option is kept)

/**
 * #1305 The category a new product gets, as `db.products.create` decides it: the one sent (it must exist, be active
 * and belong to the shop), else the shop's default category.
 */
export async function resolveProductCategoryId(merchantId: number, categoryId?: number | null): Promise<number> {
  if (categoryId) {
    const category = await prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true, merchantId: true, isActive: true, name: true },
    });
    if (!category) throw new Error(`Category with id ${categoryId} not found`);
    if (!category.isActive) throw new Error(`Category "${category.name}" (id: ${categoryId}) is not active`);
    if (category.merchantId !== merchantId) {
      throw new Error(`Category "${category.name}" (id: ${categoryId}) does not belong to merchant ${merchantId}`);
    }
    return category.id;
  }
  return (await getOrCreateDefaultCategory(merchantId)).id;
}

export async function createProduct(input: any): Promise<any> {
  // Find merchant by id
  const merchant = await prisma.merchant.findUnique({
    where: { id: input.merchantId }
  });
  
  if (!merchant) {
    throw new Error(`Merchant with id ${input.merchantId} not found`);
  }

  // Find category by id if provided
  let category: { id: number } | null = null;
  if (input.categoryId) {
    category = await prisma.category.findUnique({
      where: { id: input.categoryId }
    });
    
    if (!category) {
      throw new Error(`Category with id ${input.categoryId} not found`);
    }
  }

  // Create product - let database auto-generate ID to avoid race conditions
  const productData: any = {
    // ID will be auto-generated by database (autoincrement)
    name: input.name,
    description: input.description,
    barcode: normalizeBarcode(input.barcode),
    totalStock: input.totalStock || 0,
    rentPrice: input.rentPrice,
    salePrice: input.salePrice,
    costPrice: input.costPrice,
    deposit: input.deposit || 0,
    images: input.images,
    isActive: input.isActive ?? true,
    merchantId: merchant.id, // Use CUID
    // Optional pricing configuration (default FIXED if null)
    pricingType: input.pricingType || null,
    durationConfig: input.durationConfig || null,
  };

  // Only add categoryId if category is provided
  if (category) {
    productData.categoryId = category.id;
  }

  // Multiple pricing options: sync default option -> rentPrice/pricingType (backward compat)
  const normalizedOptions = normalizePricingOptions(input.pricingOptions);
  if (normalizedOptions.length > 0) {
    const def = normalizedOptions.find((o) => o.isDefault) || normalizedOptions[0];
    productData.rentPrice = def.price;
    productData.pricingType = def.type;
    productData.pricingOptions = { create: normalizedOptions };
  }

  const product = await prisma.product.create({
    data: productData,
    include: {
      merchant: {
        select: {
          id: true,
          name: true,
        },
      },
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      pricingOptions: true,
    },
  });

  return product;
}

// ============================================================================
// PRODUCT UPDATE FUNCTIONS
// ============================================================================

/**
 * Update product - follows dual ID system
 * Input: id (number), Output: id (number)
 */
export async function updateProduct(
  id: number,
  input: any
): Promise<any> {
  // Find product by id
  const existingProduct = await prisma.product.findUnique({
    where: { id }
  });

  if (!existingProduct) {
    throw new Error(`Product with id ${id} not found`);
  }

  // Handle category update if categoryId is provided
  let categoryId: number | undefined = undefined;
  if (input.categoryId !== undefined) {
    if (input.categoryId === null || input.categoryId === 0) {
      // Remove category
      categoryId = undefined;
    } else {
      // Find category by id
      const category = await prisma.category.findUnique({
        where: { id: input.categoryId }
      });
      
      if (!category) {
        throw new Error(`Category with id ${input.categoryId} not found`);
      }
      
      categoryId = category.id; // Use number ID for database
    }
  }

  // Prepare update data
  const updateData: any = {};
  
  // Only update fields that are provided
  if (input.name !== undefined) updateData.name = input.name;
  if (input.description !== undefined) updateData.description = input.description;
  if (input.barcode !== undefined) updateData.barcode = normalizeBarcode(input.barcode);
  if (input.totalStock !== undefined) updateData.totalStock = input.totalStock;
  // Optional pricing configuration
  if (input.pricingType !== undefined) updateData.pricingType = input.pricingType;
  if (input.durationConfig !== undefined) updateData.durationConfig = input.durationConfig;
  if (input.rentPrice !== undefined) updateData.rentPrice = input.rentPrice;
  if (input.salePrice !== undefined) updateData.salePrice = input.salePrice;
  if (input.costPrice !== undefined) updateData.costPrice = input.costPrice;
  if (input.deposit !== undefined) updateData.deposit = input.deposit;
  if (input.images !== undefined) updateData.images = input.images;
  if (input.isActive !== undefined) updateData.isActive = input.isActive;
  if (categoryId !== undefined) updateData.categoryId = categoryId;
  // Multiple pricing options: replace set and sync default -> rentPrice/pricingType
  const hasOptions = input.pricingOptions !== undefined;
  const normalizedOptions = hasOptions ? normalizePricingOptions(input.pricingOptions) : [];
  if (hasOptions && normalizedOptions.length > 0) {
    const def = normalizedOptions.find((o) => o.isDefault) || normalizedOptions[0];
    updateData.rentPrice = def.price;
    updateData.pricingType = def.type;
  }

  // Update product (+ replace pricing options atomically when provided)
  const updatedProduct = await prisma.$transaction(async (tx) => {
    if (hasOptions) {
      // Deleting an option sets OrderItem.pricingOptionId to NULL (FK onDelete: SetNull);
      // OrderItem keeps its pricingType snapshot so historical orders stay correct.
      await tx.productPricingOption.deleteMany({
        where: pricingOptionsDeleteWhere(id, { keepBlockOptions: input.keepBlockOptions }),
      });
      if (normalizedOptions.length > 0) {
        await tx.productPricingOption.createMany({
          data: normalizedOptions.map((o) => ({ ...o, productId: id })),
        });
      }
    }
    return tx.product.update({
      where: { id },
      data: updateData,
      include: {
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        pricingOptions: true,
      },
    });
  });

  return updatedProduct;
}

// ============================================================================
// PRODUCT UTILITY FUNCTIONS
// ============================================================================

/**
 * Get products by merchant - follows dual ID system
 */
export async function getProductsByMerchant(merchantId: number) {
  // Find merchant by id
  const merchant = await prisma.merchant.findUnique({
    where: { id: merchantId },
    select: { id: true }
  });
  
  if (!merchant) {
    throw new Error(`Merchant with id ${merchantId} not found`);
  }

  return await prisma.product.findMany({
    where: { merchantId: merchant.id, deletedAt: null }, // Use CUID
    include: {
      category: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Get products by category - follows dual ID system
 */
export async function getProductsByCategory(categoryId: number) {
  // Find category by id
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true }
  });
  
  if (!category) {
    throw new Error(`Category with id ${categoryId} not found`);
  }

  return await prisma.product.findMany({
    where: { categoryId: category.id, deletedAt: null }, // Use number ID (Category uses Int id)
    include: {
      merchant: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Update product stock - follows dual ID system
 */
export async function updateProductStock(
  productId: number,
  outletId: number,
  stockChange: number
): Promise<any> {
  // Find product by id
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true }
  });
  
  if (!product) {
    throw new Error(`Product with id ${productId} not found`);
  }

  // Find outlet by id
  const outlet = await prisma.outlet.findUnique({
    where: { id: outletId },
    select: { id: true }
  });
  
  if (!outlet) {
    throw new Error(`Outlet with id ${outletId} not found`);
  }

  // Update or create outlet stock
  const outletStock = await prisma.outletStock.upsert({
    where: {
      productId_outletId: {
        productId: product.id, // Use CUID
        outletId: outlet.id, // Use CUID
      },
    },
    update: {
      stock: { increment: stockChange },
      available: { increment: stockChange },
    },
    create: {
      productId: product.id, // Use CUID
      outletId: outlet.id, // Use CUID
      stock: stockChange,
      available: stockChange,
      renting: 0,
    },
  });

  // Sync Product.totalStock = sum of all OutletStock.stock
  if (stockChange !== 0) {
    await syncProductTotalStock(productId);
  }

  return outletStock;
}

/**
 * Sync Product.totalStock = sum of all OutletStock.stock for this product
 * This ensures Product.totalStock always equals the sum of all outlet stocks
 */
export async function syncProductTotalStock(productId: number): Promise<void> {
  // Find product by id
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true }
  });
  
  if (!product) {
    throw new Error(`Product with id ${productId} not found`);
  }

  // Get all outlet stock for this product
  const allOutletStock = await prisma.outletStock.findMany({
    where: { productId: product.id },
    select: { stock: true }
  });
  
  // Calculate total stock = sum of all outlet stocks
  const totalStock = allOutletStock.reduce((sum: number, os: { stock: number }): number => sum + os.stock, 0);
  
  // Update Product.totalStock
  await prisma.product.update({
    where: { id: product.id },
    data: { totalStock }
  });
  
  console.log(`✅ Synced Product.totalStock: ${totalStock} (sum of ${allOutletStock.length} outlets) for product ${productId}`);
}

/**
 * Sync OutletStock.available field to ensure it equals stock - renting
 * This ensures data consistency after any stock or renting updates
 */
export async function syncOutletStockAvailable(
  productId: number,
  outletId: number
): Promise<void> {
  // Find product and outlet by id
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true }
  });
  
  if (!product) {
    throw new Error(`Product with id ${productId} not found`);
  }

  const outlet = await prisma.outlet.findUnique({
    where: { id: outletId },
    select: { id: true }
  });
  
  if (!outlet) {
    throw new Error(`Outlet with id ${outletId} not found`);
  }

  // Get current outlet stock
  const outletStock = await prisma.outletStock.findUnique({
    where: {
      productId_outletId: {
        productId: product.id,
        outletId: outlet.id,
      },
    },
  });

  if (!outletStock) {
    console.warn(`OutletStock not found for product ${productId} and outlet ${outletId}`);
    return;
  }

  // Recalculate available = stock - renting
  // Note: Reserved orders are NOT counted in available calculation.
  // Reserved items are still in stock physically, just reserved temporarily.
  // For accurate date-based availability with reserved conflicts, use the availability API.
  const calculatedAvailable = Math.max(0, outletStock.stock - outletStock.renting);

  // Update if different
  if (outletStock.available !== calculatedAvailable) {
    await prisma.outletStock.update({
      where: { id: outletStock.id },
      data: { available: calculatedAvailable },
    });
    console.log(`✅ Synced OutletStock.available: ${outletStock.available} → ${calculatedAvailable} (product ${productId}, outlet ${outletId})`);
  }
}

/**
 * Update OutletStock when order status changes
 * Handles both RENT and SALE orders according to Odoo best practices:
 * - RENT: Uses renting field (temporary), stock doesn't change
 * - SALE: Decreases stock permanently (sold, not returned)
 */
export async function updateOutletStockForOrder(
  orderId: number,
  oldStatus: string | null,
  newStatus: string,
  orderType: 'RENT' | 'SALE',
  outletId: number,
  orderItems: Array<{ productId: number; quantity: number }>
): Promise<void> {
  console.log(`🔄 Updating outlet stock for order ${orderId}: ${oldStatus} → ${newStatus} (${orderType})`);

  // Find outlet by id
  const outlet = await prisma.outlet.findUnique({
    where: { id: outletId },
    select: { id: true }
  });
  
  if (!outlet) {
    throw new Error(`Outlet with id ${outletId} not found`);
  }

  // Process each order item
  for (const item of orderItems) {
    // Allow negative quantity (user requirement)
    if (!item.productId || item.quantity === undefined || item.quantity === null) {
      console.warn(`⚠️ Skipping invalid order item:`, item);
      continue;
    }

    // Find product by id
    const product = await prisma.product.findUnique({
      where: { id: item.productId },
      select: { id: true }
    });

    if (!product) {
      console.warn(`⚠️ Product ${item.productId} not found, skipping stock update`);
      continue;
    }

    // Get or create outlet stock
    let outletStock = await prisma.outletStock.findUnique({
      where: {
        productId_outletId: {
          productId: product.id,
          outletId: outlet.id,
        },
      },
    });

    if (!outletStock) {
      console.warn(`⚠️ OutletStock not found for product ${item.productId} and outlet ${outletId}, creating...`);
      outletStock = await prisma.outletStock.create({
        data: {
          productId: product.id,
          outletId: outlet.id,
          stock: 0,
          available: 0,
          renting: 0,
        },
      });
    }

    // Determine stock changes based on order type and status transition
    let stockChange = 0;
    let rentingChange = 0;
    let availableChange = 0;

    if (orderType === ORDER_TYPE.SALE) {
      // SALE orders: Permanently decrease stock when COMPLETED/PICKUPED
      if (newStatus === ORDER_STATUS.COMPLETED || newStatus === ORDER_STATUS.PICKUPED) {
        // Only decrease if wasn't already completed/pickuped
        if (oldStatus !== ORDER_STATUS.COMPLETED && oldStatus !== ORDER_STATUS.PICKUPED) {
          stockChange = -item.quantity;
          availableChange = -item.quantity;
          console.log(`📉 SALE order ${orderId}: Decreasing stock by ${item.quantity} for product ${item.productId}`);
        }
      } else if (newStatus === ORDER_STATUS.CANCELLED) {
        // Rollback stock if was previously completed/pickuped
        if (oldStatus === ORDER_STATUS.COMPLETED || oldStatus === ORDER_STATUS.PICKUPED) {
          stockChange = item.quantity;
          availableChange = item.quantity;
          console.log(`📈 SALE order ${orderId}: Rolling back stock by ${item.quantity} for product ${item.productId}`);
        }
      }
      // RESERVED status doesn't change stock (just reserved, not sold yet)
    } else if (orderType === ORDER_TYPE.RENT) {
      // RENT orders: Use renting field (temporary), stock doesn't change
      if (newStatus === ORDER_STATUS.RESERVED) {
        // Reserve: No change to stock/renting/available (items still in stock)
        // Reserved is only checked in availability API with date conflicts
        // Only if not already reserved
        if (oldStatus !== ORDER_STATUS.RESERVED && oldStatus !== ORDER_STATUS.PICKUPED) {
          // No stock/renting/available change - reserved items are still physically in stock
          console.log(`🔒 RENT order ${orderId}: Reserving ${item.quantity} for product ${item.productId} (items still in stock)`);
        }
      } else if (newStatus === ORDER_STATUS.PICKUPED) {
        // Pickup: Increase renting, decrease available (if not already picked up)
        if (oldStatus !== ORDER_STATUS.PICKUPED) {
          if (oldStatus === ORDER_STATUS.RESERVED) {
            // From RESERVED: renting increases, available decreases
            rentingChange = item.quantity;
            availableChange = -item.quantity;
          } else {
            // From other status (e.g., directly to PICKUPED): both renting and available change
            rentingChange = item.quantity;
            availableChange = -item.quantity;
          }
          console.log(`📤 RENT order ${orderId}: Picking up ${item.quantity} for product ${item.productId}`);
        }
      } else if (newStatus === ORDER_STATUS.RETURNED) {
        // Return: Decrease renting, increase available
        if (oldStatus === ORDER_STATUS.PICKUPED) {
          rentingChange = -item.quantity;
          availableChange = item.quantity;
          console.log(`📥 RENT order ${orderId}: Returning ${item.quantity} for product ${item.productId}`);
        }
      } else if (newStatus === ORDER_STATUS.CANCELLED) {
        // Cancel: Rollback based on previous status
        if (oldStatus === ORDER_STATUS.PICKUPED) {
          // Was picked up: rollback renting and available
          rentingChange = -item.quantity;
          availableChange = item.quantity;
          console.log(`↩️ RENT order ${orderId}: Cancelling pickup, rolling back ${item.quantity} for product ${item.productId}`);
        } else if (oldStatus === ORDER_STATUS.RESERVED) {
          // Was only reserved: no rollback needed (items were still in stock)
          // Reserved items don't affect available, so no change needed
          console.log(`↩️ RENT order ${orderId}: Cancelling reservation for product ${item.productId} (items were still in stock)`);
        }
      }
    }

    // Apply changes if any
    if (stockChange !== 0 || rentingChange !== 0 || availableChange !== 0) {
      const updateData: any = {};
      
      // Use increment for stock and renting
      if (stockChange !== 0) {
        updateData.stock = { increment: stockChange };
      }
      
      if (rentingChange !== 0) {
        updateData.renting = { increment: rentingChange };
      }

      // Calculate final available value: available = stock - renting
      // Note: Reserved orders are NOT counted in available calculation here.
      // Reserved items are still in stock physically, just reserved temporarily.
      // For accurate date-based availability with reserved conflicts, use the availability API.
      const newStock = outletStock.stock + stockChange;
      const newRenting = outletStock.renting + rentingChange;
      
      // Calculate available: stock - renting (reserved items are still in stock)
      const finalAvailable = Math.max(0, newStock - newRenting);
      updateData.available = finalAvailable;

      await prisma.outletStock.update({
        where: { id: outletStock.id },
        data: updateData,
      });

      console.log(`✅ Updated OutletStock for product ${item.productId}, outlet ${outletId}:`, {
        stockChange,
        rentingChange,
        availableChange,
        newStock,
        newRenting,
        newAvailable: finalAvailable,
      });

      // Sync Product.totalStock = sum of all OutletStock.stock for this product
      // Only sync if stock changed (SALE orders - permanent stock reduction)
      if (stockChange !== 0) {
        await syncProductTotalStock(item.productId);
      }
    }
  }
}

/**
 * #504: the lines (or the outlet) of a PICKUPED RENT order were edited while the units are out.
 * `renting` follows the difference between the old and the new lines, `available = stock - renting`
 * (same formula and no stock guard as the hand-over in updateOutletStockForOrder, so an increase is
 * accepted exactly like the same quantity at hand-over). Products are matched by productId, so a removed
 * line gives its units back, an added line takes them and a swapped product moves from one to the other.
 */
export async function adjustOutletStockForEditedOrderItems(
  outletId: number,
  oldItems: Array<{ productId: number; quantity: number }>,
  newItems: Array<{ productId: number; quantity: number }>
): Promise<void> {
  for (const [productId, change] of editedLineDelta(oldItems, newItems)) {
    if (change === 0) continue;
    const outletStock = await prisma.outletStock.findUnique({
      where: { productId_outletId: { productId, outletId } },
    });
    if (!outletStock) {
      // Same as the hand-over: a missing row is created, renting may go up
      await prisma.outletStock.create({
        data: { productId, outletId, stock: 0, renting: Math.max(0, change), available: 0 },
      });
      continue;
    }
    const newRenting = outletStock.renting + change;
    await prisma.outletStock.update({
      where: { id: outletStock.id },
      data: {
        renting: { increment: change },
        available: Math.max(0, outletStock.stock - newRenting),
      },
    });
  }
}

/** Units per product the new lines hold minus the old lines (a removed line is negative, an added one positive). */
function editedLineDelta(
  oldItems: Array<{ productId: number; quantity: number }>,
  newItems: Array<{ productId: number; quantity: number }>
): Map<number, number> {
  const delta = new Map<number, number>();
  for (const item of oldItems) {
    if (!item.productId) continue;
    delta.set(item.productId, (delta.get(item.productId) || 0) - item.quantity);
  }
  for (const item of newItems) {
    if (!item.productId) continue;
    delta.set(item.productId, (delta.get(item.productId) || 0) + item.quantity);
  }
  return delta;
}

/**
 * The lines (or the outlet) of a COMPLETED SALE were edited: the units are sold, so `stock` follows the difference
 * between the old and the new lines, `available = stock - renting`, and Product.totalStock is synced. Same rules as
 * the sale itself in updateOutletStockForOrder: a missing row is created and stock may go below 0.
 */
export async function adjustOutletStockForEditedSaleItems(
  outletId: number,
  oldItems: Array<{ productId: number; quantity: number }>,
  newItems: Array<{ productId: number; quantity: number }>
): Promise<void> {
  for (const [productId, change] of editedLineDelta(oldItems, newItems)) {
    if (change === 0) continue;
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) continue;
    const outletStock =
      (await prisma.outletStock.findUnique({ where: { productId_outletId: { productId, outletId } } })) ??
      (await prisma.outletStock.create({ data: { productId, outletId, stock: 0, available: 0, renting: 0 } }));
    const newStock = outletStock.stock - change;
    await prisma.outletStock.update({
      where: { id: outletStock.id },
      data: {
        stock: { increment: -change },
        available: Math.max(0, newStock - outletStock.renting),
      },
    });
    await syncProductTotalStock(productId);
  }
}

/**
 * Delete product - follows dual ID system
 * Input: id (number), Output: deleted product data
 */
export async function deleteProduct(id: number): Promise<any> {
  // Find product by id
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      merchant: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });
  
  if (!product) {
    throw new Error(`Product with id ${id} not found`);
  }

  // Delete the product (this will cascade to outletStock due to Prisma schema)
  const deletedProduct = await prisma.product.delete({
    where: { id },
    include: {
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      merchant: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  // Transform to match expected types
  return {
    id: deletedProduct.id,
    name: deletedProduct.name,
    description: deletedProduct.description,
    barcode: deletedProduct.barcode,
    totalStock: deletedProduct.totalStock,
    rentPrice: deletedProduct.rentPrice,
    salePrice: deletedProduct.salePrice,
    deposit: deletedProduct.deposit,
    images: deletedProduct.images,
    isActive: deletedProduct.isActive,
    createdAt: deletedProduct.createdAt,
    updatedAt: deletedProduct.updatedAt,
    category: {
      id: deletedProduct.category.id,
      name: deletedProduct.category.name,
    },
    merchant: {
      id: deletedProduct.merchant.id,
      name: deletedProduct.merchant.name,
    },
  };
}

// ============================================================================
// SIMPLIFIED API FUNCTIONS (for db object)
// ============================================================================

export const simplifiedProducts = {
  /**
   * Find product by ID (simplified API)
   */
  findById: async (id: number) => {
    // Soft-deleted products (#389) are gone for detail, edit, availability and order create
    return await prisma.product.findFirst({
      where: { id, deletedAt: null },
      include: {
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        outletStock: {
          include: {
            outlet: { select: { id: true, name: true, address: true } }
          }
        },
        pricingOptions: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } }
      }
    });
  },

  /**
   * Restore product (set isActive true - for products deactivated instead of hard-deleted)
   */
  restore: async (id: number) => {
    const product = await prisma.product.findUnique({
      where: { id },
      select: { id: true, isActive: true }
    });
    if (!product) throw new Error(`Product with id ${id} not found`);
    if (product.isActive) throw new Error(`Product with id ${id} is already active`);
    return await prisma.product.update({
      where: { id },
      data: { isActive: true },
      include: {
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } }
      }
    });
  },

  /**
   * Find product by barcode (simplified API)
   */
  findByBarcode: async (barcode: string) => {
    return await prisma.product.findFirst({
      where: { barcode, deletedAt: null },
      include: {
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        outletStock: {
          include: {
            outlet: { select: { id: true, name: true } }
          }
        },
        pricingOptions: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } }
      }
    });
  },

  /**
   * Find multiple products by IDs (batch fetch - optimized for performance)
   */
  findByIds: async (ids: number[]) => {
    if (ids.length === 0) return [];
    
    return await prisma.product.findMany({
      where: { id: { in: ids }, deletedAt: null },
      include: {
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        outletStock: {
          include: {
            outlet: { select: { id: true, name: true, address: true } }
          }
        },
        pricingOptions: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } }
      }
    });
  },

  /**
   * Create new product (simplified API)
   */
  create: async (data: any) => {
    try {
      if ('barcode' in data) data.barcode = normalizeBarcode(data.barcode);
      // Get merchant ID for default category fallback
      const merchantId = data.merchant?.connect?.id;
      
      // Check if category is provided (either via categoryId or category.connect)
      const providedCategoryId = data.categoryId || data.category?.connect?.id;
      
      // If category is provided, validate it
      if (providedCategoryId) {
        const category = await prisma.category.findUnique({
          where: { id: providedCategoryId },
          select: { id: true, merchantId: true, isActive: true, name: true }
        });
        
        if (!category) {
          throw new Error(`Category with id ${providedCategoryId} not found`);
        }
        
        if (!category.isActive) {
          throw new Error(`Category "${category.name}" (id: ${providedCategoryId}) is not active`);
        }
        
        // Validate merchant match if merchant is provided
        if (merchantId && category.merchantId !== merchantId) {
          throw new Error(`Category "${category.name}" (id: ${providedCategoryId}) does not belong to merchant ${merchantId}`);
        }
        
        // Ensure category.connect is set (convert categoryId to connect format if needed)
        if (!data.category?.connect) {
          data.category = { connect: { id: providedCategoryId } };
        }
      } else if (merchantId) {
        // No category provided, use default category
        const defaultCategory = await getOrCreateDefaultCategory(merchantId);
        data.category = { connect: { id: defaultCategory.id } };
      }

      // #1189: only a client that sent `pricingSchemaVersion: 2` may create a BLOCK option; never a Product column
      const allowBlock = data.pricingSchemaVersion === 2;
      delete data.pricingSchemaVersion;

      // Multiple pricing options: normalize, sync default -> rentPrice/pricingType, nest for create
      if (Array.isArray(data.pricingOptions)) {
        const normalized = normalizePricingOptions(data.pricingOptions, { allowBlock });
        if (normalized.length > 0) {
          const def = normalized.find((o) => o.isDefault) || normalized[0];
          data.rentPrice = def.price;
          data.pricingType = def.type === 'BLOCK' ? 'FIXED' : def.type; // #1189: rentPrice = day-1 price, type stays FIXED for old apps
          data.pricingOptions = { create: normalized };
        } else {
          delete data.pricingOptions;
        }
      }

      // Create product
      const product = await prisma.product.create({
        data,
        include: {
          merchant: { select: { id: true, name: true } },
          category: { select: { id: true, name: true } },
          outletStock: {
            include: {
              outlet: { select: { id: true, name: true } }
            }
          },
          pricingOptions: true
        }
      });

      return product;
    } catch (error) {
      console.error('❌ Error in simplifiedProducts.create:', error);
      throw error;
    }
  },

  /**
   * Update product (simplified API)
   */
  update: async (id: number, data: any, options: { keepBlockOptions?: boolean } = {}) => {
    if ('barcode' in data) data.barcode = normalizeBarcode(data.barcode);
    // #1189: only a client that sent `pricingSchemaVersion: 2` may save a BLOCK option; never a Product column
    const allowBlock = data.pricingSchemaVersion === 2;
    delete data.pricingSchemaVersion;
    // Extract pricing options (replace-set) so they aren't passed to product.update directly
    let hasOptions = Array.isArray(data.pricingOptions);
    let normalized: any[] = [];
    if (hasOptions) {
      normalized = normalizePricingOptions(data.pricingOptions, { allowBlock });
      delete data.pricingOptions;
      // #1215: the FIXED row an installed app got from a BLOCK option is not a new option; BLOCK stays the default
      let blockIsDefault = false;
      if (options.keepBlockOptions && normalized.some((o) => o.type === 'FIXED')) {
        const blockRows = await prisma.productPricingOption.count({ where: { productId: id, type: 'BLOCK' } });
        if (blockRows > 0) {
          const stored = await prisma.productPricingOption.findMany({
            where: { productId: id, type: { in: ['BLOCK', 'FIXED'] } },
            select: { type: true, price: true, isDefault: true },
          });
          ({ options: normalized, blockIsDefault } = withoutEchoedBlockShim(normalized, stored));
        }
      }
      // #1200: an installed app cannot see BLOCK options. Saving a product that has one, it sends
      // pricingOptions [] and rentPrice / salePrice 0 (e2e on main-real). That must change nothing it did not mean:
      // leave the option rows alone and do not overwrite the prices with 0 / null.
      if (options.keepBlockOptions && normalized.length === 0) {
        const blockCount = await prisma.productPricingOption.count({ where: { productId: id, type: 'BLOCK' } });
        if (blockCount > 0) {
          hasOptions = false;
          for (const field of ['rentPrice', 'salePrice']) {
            if (data[field] === 0 || data[field] === null) delete data[field];
          }
        }
      }
      if (normalized.length > 0 && !blockIsDefault) {
        const def = normalized.find((o) => o.isDefault) || normalized[0];
        data.rentPrice = def.price;
        data.pricingType = def.type === 'BLOCK' ? 'FIXED' : def.type; // #1189: see create
      }
    }

    // #1305 a variant (loại): the name stays "<group> · <variant>", a different price makes it "own price"
    // (rule 13), "Giá riêng" switched off takes the group price back, and deposit / images / category / description
    // go to every variant of the group (rule 4). A plain product is saved exactly as before.
    delete data.variants;
    const stored = await prisma.product.findUnique({
      where: { id },
      select: { groupId: true, ownPrice: true, rentPrice: true, salePrice: true, costPrice: true, pricingType: true, durationConfig: true },
    });
    const groupId = stored?.groupId ?? null;
    let takeGroupPrice: any[] | null = null;
    if (!stored || !groupId) {
      delete data.ownPrice;
    } else {
      data = applyVariantUpdateRules(stored, data);
      if (data.ownPrice === false && stored.ownPrice) {
        const sibling = await prisma.product.findFirst({
          where: { groupId, ownPrice: false, deletedAt: null, id: { not: id } },
          include: { pricingOptions: true },
        });
        if (sibling) {
          Object.assign(data, {
            rentPrice: sibling.rentPrice,
            salePrice: sibling.salePrice,
            costPrice: sibling.costPrice,
            pricingType: sibling.pricingType,
            durationConfig: sibling.durationConfig,
          });
          delete data.pricingOptions;
          takeGroupPrice = (sibling as any).pricingOptions || [];
        }
      }
    }

    const include = {
      merchant: { select: { id: true, name: true } },
      category: { select: { id: true, name: true } },
      outletStock: {
        include: {
          outlet: { select: { id: true, name: true } }
        }
      },
      pricingOptions: true
    };

    if (!hasOptions) {
      // Legacy mobile clients only send rentPrice. Keep the default option in
      // sync without deleting additional options (for example DAILY).
      if (data.rentPrice !== undefined) {
        data.pricingOptions = {
          updateMany: {
            // #1200: the legacy price sync never rewrites a BLOCK option for an old client
            where: options.keepBlockOptions ? { isDefault: true, type: { not: 'BLOCK' } } : { isDefault: true },
            data: { price: data.rentPrice }
          }
        };
      }
      if (!groupId) return await prisma.product.update({ where: { id }, data, include });
      return await prisma.$transaction(async (tx) => {
        if (takeGroupPrice) {
          await tx.productPricingOption.deleteMany({ where: { productId: id } });
          const rows = takeGroupPrice.map((o: any) => ({
            productId: id, type: o.type, price: o.price, unit: o.unit ?? null, blockSize: o.blockSize ?? null,
            blockTiers: o.blockTiers ?? undefined, blockStartDay: o.blockStartDay ?? null,
            blockExtraMode: o.blockExtraMode ?? null, blockExtraPrice: o.blockExtraPrice ?? null,
            isDefault: !!o.isDefault, isActive: o.isActive !== false, sortOrder: o.sortOrder ?? 0,
          }));
          if (rows.length > 0) await tx.productPricingOption.createMany({ data: rows as any });
        }
        const saved = await tx.product.update({ where: { id }, data, include });
        await propagateGroupShared(tx, id);
        return saved;
      });
    }

    // Replace option set atomically (FK onDelete: SetNull keeps OrderItem snapshots intact)
    return await prisma.$transaction(async (tx) => {
      // #1200: an old client (no pricingSchemaVersion) keeps the BLOCK options it cannot see
      await tx.productPricingOption.deleteMany({
        where: pricingOptionsDeleteWhere(id, { keepBlockOptions: options.keepBlockOptions }),
      });
      if (normalized.length > 0) {
        await tx.productPricingOption.createMany({
          data: normalized.map((o) => ({ ...o, productId: id }))
        });
      }
      const saved = await tx.product.update({ where: { id }, data, include });
      if (groupId) await propagateGroupShared(tx, id);
      return saved;
    });
  },

  /**
   * Delete product (soft delete) (simplified API)
   */
  delete: async (id: number) => {
    return await prisma.product.update({
      where: { id },
      data: { isActive: false }
    });
  },

  /**
   * Find first product matching criteria (simplified API)
   */
  findFirst: async (whereClause: any) => {
    // Handle both direct where clause and object with where property
    const where = whereClause?.where || whereClause || {};
    return await prisma.product.findFirst({
      where,
      include: {
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        outletStock: {
          include: {
            outlet: { select: { id: true, name: true } }
          }
        },
        pricingOptions: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } }
      }
    });
  },

  /**
   * Get product statistics (simplified API)
   */
  getStats: async (whereClause?: any) => {
    // Handle both direct where clause and object with where property
    const where = whereClause?.where || whereClause || {};
    return await prisma.product.count({ where });
  },

  /**
   * Search products with simple filters (simplified API)
   * Handles conversion of public IDs (numbers) to CUIDs for database queries
   */
  search: async (filters: any) => {
    const { page = 1, limit = 20, sortBy, sortOrder, ...whereFilters } = filters;
    const skip = (page - 1) * limit;

    // Build where clause
    const where: any = {
      isActive: whereFilters.isActive !== undefined ? whereFilters.isActive : true,
      deletedAt: null, // #389 soft-deleted products never list, whatever the isActive filter
    };
    
    // Convert merchantId (public ID) to CUID
    if (whereFilters.merchantId) {
      const merchant = await prisma.merchant.findUnique({
        where: { id: whereFilters.merchantId },
        select: { id: true }
      });
      if (merchant) {
        where.merchantId = merchant.id; // Use CUID
      } else {
        // Merchant not found, return empty result
        return {
          data: [],
          total: 0,
          page,
          limit,
          hasMore: false
        };
      }
    }
    
    // #1536 any of several categories (the merchant filter above keeps it inside the shop); wins over categoryId
    if (Array.isArray(whereFilters.categoryIds) && whereFilters.categoryIds.length > 0) {
      where.categoryId = { in: whereFilters.categoryIds };
    } else if (whereFilters.categoryId) {
      // Convert categoryId (public ID) to CUID
      const category = await prisma.category.findUnique({
        where: { id: whereFilters.categoryId },
        select: { id: true }
      });
      if (category) {
        where.categoryId = category.id; // Use number ID (Category uses Int id)
      } else {
        // Category not found, return empty result
        return {
          data: [],
          total: 0,
          page,
          limit,
          hasMore: false
        };
      }
    }
    
    // Convert outletId (public ID) to CUID and filter by outlet stock
    // Show all products at outlet (including qty = 0) unless available filter is explicitly set to true
    if (whereFilters.outletId) {
      const outlet = await prisma.outlet.findUnique({
        where: { id: whereFilters.outletId },
        select: { id: true }
      });
      if (outlet) {
        // If available filter is not set or is false, show all products at outlet (including qty = 0)
        // If available filter is true, only show products with available > 0
        if (whereFilters.available === true) {
        where.outletStock = {
          some: {
            outletId: outlet.id, // Use CUID
              available: { gt: 0 }
          }
        };
        } else {
          // Show all products at outlet, including those with qty = 0
          where.outletStock = {
            some: {
              outletId: outlet.id // Use CUID, no stock filter
            }
          };
        }
      } else {
        // Outlet not found, return empty result
        return {
          data: [],
          total: 0,
          page,
          limit,
          hasMore: false
        };
      }
    }
    
    // #1341 "Hiện ở chi nhánh": only the products listed at this branch (listed with stock 0 included). A separate AND, so it
    // also works for a merchant (no outletId filter above) and next to the `available` filters.
    if (whereFilters.listedOutletId) {
      where.AND = [...(Array.isArray(where.AND) ? where.AND : []), { outletStock: { some: { outletId: whereFilters.listedOutletId, isListed: true } } }];
    }

    // Availability filter (only if outletId is not specified, as outletId filter already handles available)
    // Only filter when available=true is explicitly set - show all products (including qty = 0 and < 0) otherwise
    if (whereFilters.available === true && !whereFilters.outletId) {
        where.outletStock = {
          some: {
            available: { gt: 0 }
          }
        };
          }
    // If available=false or undefined, don't filter - show all products
    
    // Text search matches the product name, or a barcode that contains the typed text.
    if (whereFilters.search) {
      const searchTerm = whereFilters.search.trim();
      const words = searchTerm.split(/\s+/).filter((word: string) => word.length > 0);

      if (words.length > 0) {
        const barcodeCondition = { barcode: { contains: searchTerm, mode: 'insensitive' } };
        where.OR = await buildProductSearchOr(searchTerm, where.merchantId, barcodeCondition);
      }
    }

    // Price range
    if (whereFilters.minPrice !== undefined || whereFilters.maxPrice !== undefined) {
      where.rentPrice = {};
      if (whereFilters.minPrice !== undefined) where.rentPrice.gte = whereFilters.minPrice;
      if (whereFilters.maxPrice !== undefined) where.rentPrice.lte = whereFilters.maxPrice;
    }

    // Build orderBy clause
    const orderBy = buildProductOrderByClause(sortBy, sortOrder);

    const listInclude = {
      merchant: { select: { id: true, name: true } },
      category: { select: { id: true, name: true } },
      outletStock: {
        include: {
          outlet: { select: { id: true, name: true, address: true } }
        }
      },
      pricingOptions: {
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' as const }
      }
    };

    // #1305 grouped: one row per main product. The rows that match stay as they are, except that every loại of a
    // group is replaced by the group's first loại (variantSort, then id), even when only another loại matched
    // (a barcode). Pages and `total` count these rows. The groups come back in `groups` with all their loại.
    let finalWhere = where;
    let groupIds: number[] = [];
    if (whereFilters.grouped === true) {
      const matched = await prisma.product.findMany({
        where: { ...where, groupId: { not: null } },
        distinct: ['groupId'],
        select: { groupId: true },
      });
      groupIds = matched.map((row: { groupId: number | null }) => row.groupId as number);
      if (groupIds.length > 0) {
        const siblings = await prisma.product.findMany({
          where: { groupId: { in: groupIds }, deletedAt: null, isActive: true },
          orderBy: [{ variantSort: 'asc' }, { id: 'asc' }],
          select: { id: true, groupId: true },
        });
        const firstIds: number[] = [];
        const seen = new Set<number>();
        for (const row of siblings) {
          if (row.groupId != null && !seen.has(row.groupId)) {
            seen.add(row.groupId);
            firstIds.push(row.id);
          }
        }
        finalWhere = { OR: [{ AND: [where, { groupId: null }] }, { id: { in: firstIds } }] };
      }
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where: finalWhere,
        include: listInclude,
        orderBy,
        skip,
        take: limit
      }),
      prisma.product.count({ where: finalWhere })
    ]);

    // #1305 the groups of this page: name and every loại (same shape as a list row)
    let groups: Array<{ id: number; name: string; variants: any[] }> | undefined;
    if (whereFilters.grouped === true) {
      const pageGroupIds = Array.from(
        new Set(products.map((row: any) => row.groupId).filter((id: number | null) => id != null))
      ) as number[];
      groups = [];
      if (pageGroupIds.length > 0) {
        const [groupRows, variantRows] = await Promise.all([
          prisma.productGroup.findMany({ where: { id: { in: pageGroupIds }, deletedAt: null }, select: { id: true, name: true } }),
          prisma.product.findMany({
            where: { groupId: { in: pageGroupIds }, deletedAt: null, isActive: true },
            include: listInclude,
            orderBy: [{ variantSort: 'asc' }, { id: 'asc' }],
          }),
        ]);
        groups = groupRows.map((group: { id: number; name: string }) => ({
          id: group.id,
          name: group.name,
          variants: variantRows.filter((row: any) => row.groupId === group.id),
        }));
      }
    }

    return {
      data: products,
      total,
      page,
      limit,
      hasMore: skip + limit < total,
      ...(groups ? { groups } : {}),
    };
  },

  count: async (options?: { where?: any }) => {
    const where = options?.where || {};
    return await prisma.product.count({ where });
  }
};
