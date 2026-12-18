import { blockOptionsIssue } from '../../../lib/block-options-issue';
import { NextRequest, NextResponse } from 'next/server';
import { withPermissions, hasPermission } from '@rentalshop/auth/server';
import { db, prisma, createGroupWithVariants, checkVariantNames, resolveProductCategoryId } from '@rentalshop/database';
import { productsQuerySchema, productCreateSchema, handleApiError, ResponseBuilder, generateStagingKey, generateProductImageKey, generateFileName, splitKeyIntoParts, extractStagingKeysFromUrls, mapStagingUrlsToProductionUrls, combineProductImages, normalizeImagesInput, parseProductImages } from '@rentalshop/utils';
import { checkPlanLimitIfNeeded, createAuditHelper } from '@rentalshop/utils/server';
import { deleteFromS3, commitStagingFiles, generateAccessUrl, uploadToS3, getBucketName } from '@rentalshop/utils/server';
import { compressImageTo1MB } from '../../../lib/image-compression';
import { buildProductAuditSnapshot, safeAudit } from '../../../lib/change-timeline';
import { searchRateLimiter } from '@rentalshop/middleware';
import { API, USER_ROLE, VALIDATION, isOutletRole } from '@rentalshop/constants';
import { createShowsAtABranch, listedOutletForList, listedRowsForCreate, ownerAppListedOutlet, parseListedParam, shopHasSingleActiveOutlet } from '../../../lib/product-listing';
import { otherActiveOutletsFor, otherOutletStock } from '../../../lib/other-outlet-stock';
import { z } from 'zod';
import { productForClient } from '../../../lib/block-pricing-legacy';
import {
  batchTodayEffectiveAvailability,
  resolveProductListAvailabilityOutletId,
} from '../../../lib/product-list-effective-availability';
import { parseIdList } from '../../../lib/id-list';
import { validateOutletStock } from '../../../lib/product-outlet-stock';

const IMAGE_UPLOAD_ERROR_PREFIX = 'IMAGE_UPLOAD_FAILED::';

function buildAuditContext(request: NextRequest, user: { id: number; email: string; role: string }, userScope: { merchantId?: number; outletId?: number }) {
  return {
    userId: String(user.id),
    userEmail: user.email,
    userRole: user.role,
    merchantId: userScope.merchantId != null ? String(userScope.merchantId) : undefined,
    outletId: userScope.outletId != null ? String(userScope.outletId) : undefined,
    ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || undefined,
    userAgent: request.headers.get('user-agent') || undefined,
    requestId: request.headers.get('x-request-id') || undefined
  };
}

function buildImageUploadErrorResponse() {
  // #1408 The S3 or storage detail stays in the log; message and error are the catalog sentence.
  return NextResponse.json(ResponseBuilder.error('UPLOAD_IMAGE_FAILED'), { status: 500 });
}

/**
 * GET /api/products
 * Get products with filtering and pagination using simplified database API
 * REFACTORED: Now uses permission-based auth (reads from ROLE_PERMISSIONS)
 * 
 * Authorization: All roles with 'products.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const GET = withPermissions(['products.view'])(async (request, { user, userScope }) => {
  console.log(`🔍 GET /api/products - User: ${user.email} (${user.role})`);
  
  try {
    // Apply rate limiting
    const rateLimitResult = searchRateLimiter(request);
    if (rateLimitResult) {
      return rateLimitResult;
    }

    const { searchParams } = new URL(request.url);
    console.log('Search params:', Object.fromEntries(searchParams.entries()));
    
    const parsed = productsQuerySchema.safeParse(Object.fromEntries(searchParams.entries()));
    if (!parsed.success) {
      console.log('Validation error:', parsed.error.flatten());
      return NextResponse.json(
        ResponseBuilder.validationError(parsed.error.flatten()),
        { status: 400 }
      );
    }

    const { 
      page, 
      limit,
      q, 
      search, 
      merchantId: queryMerchantId,
      categoryId, 
      categoryIds: categoryIdsParam,
      outletId: queryOutletId,
      available,
      listed,
      grouped: groupedRaw,
      minPrice,
      maxPrice,
      sortBy,
      sortOrder
    } = parsed.data;

    console.log('Parsed filters:', { 
      page, limit, q, search, queryMerchantId, categoryId, queryOutletId, 
      available, minPrice, maxPrice, sortBy, sortOrder 
    });
    
    // Role-based merchant filtering:
    // - ADMIN role: Can see products from all merchants (unless queryMerchantId is specified)
    // - MERCHANT role: Can only see products from their own merchant
    // - OUTLET_ADMIN/OUTLET_STAFF: Can only see products from their merchant
    let filterMerchantId = userScope.merchantId;
    if (user.role === USER_ROLE.ADMIN) {
      // Admins can see all merchants unless specifically filtering by merchant
      filterMerchantId = queryMerchantId || userScope.merchantId;
    }

    // Role-based outlet filtering:
    // - MERCHANT role: Should see ALL products of merchant (outletId only for viewing stock, NOT filtering)
    // - OUTLET_ADMIN/OUTLET_STAFF: Can only see products from their assigned outlet
    // - ADMIN: No outlet filtering unless specified
    let filterOutletId: number | undefined = undefined;
    
    if (user.role === USER_ROLE.MERCHANT) {
      // MERCHANT: Don't filter by outlet - they should see ALL products of their merchant
      // outletId parameter is only for viewing stock at specific outlet, not for filtering products
      filterOutletId = undefined; // Always show all products for merchant
    } else if (user.role === USER_ROLE.ADMIN) {
      // Admins can see all products (no outlet filtering unless specified)
      filterOutletId = queryOutletId;
    } else {
      // OUTLET_ADMIN/OUTLET_STAFF: Always filter by their assigned outlet
      filterOutletId = userScope.outletId;
    }

    // Use simplified database API with role-based filtering
    // Mobile app (on store) hardcodes sortBy=createdAt&sortOrder=desc.
    // Override to name ASC for consistent storefront UX; Product.name uses
    // ICU natural_sort collation so codes like B2 sort before B19.
    const platform = request.headers.get('x-platform') || request.headers.get('x-client-platform') || '';
    const isMobilePlatform = platform.toLowerCase() === 'mobile';
    const effectiveSortBy = isMobilePlatform ? 'name' : (sortBy as any);
    const effectiveSortOrder = isMobilePlatform ? 'asc' : (sortOrder as any);

    // A merchant login has no outlet (#432). On iOS/Android it works in its default outlet (#398), so
    // count today's free units there, as the availability routes do (and #1601: list what it lists).
    // The web list keeps its all-outlets view; no default and several outlets also keeps it.
    let merchantDefaultOutletId: number | undefined;
    if (user.role === USER_ROLE.MERCHANT && !queryOutletId && isMobilePlatform) {
      const defaultOutlet = await db.outlets.findDefaultForMerchant(userScope.merchantId);
      merchantDefaultOutletId = defaultOutlet?.id;
    }

    // #1341 "Hiện ở chi nhánh": `listed=true` keeps only the products listed at one branch (a branch role: its own; the
    // owner: the outletId of the query). #1601 the owner's iOS / Android app (no `listed`): the branch in use, else the
    // default one. A shop with a single active branch ignores it. The web without `listed` = no change at all.
    let listedOutletId =
      listedOutletForList({
        listed: parseListedParam(listed),
        role: user.role,
        userOutletId: userScope.outletId,
        queryOutletId,
      }) ??
      ownerAppListedOutlet({
        role: user.role,
        isMobile: isMobilePlatform,
        listedRaw: listed,
        queryOutletId,
        defaultOutletId: merchantDefaultOutletId,
      });
    if (listedOutletId && filterMerchantId) {
      const activeOutlets = await prisma.outlet.count({ where: { merchantId: filterMerchantId, isActive: true } });
      if (shopHasSingleActiveOutlet(activeOutlets)) listedOutletId = undefined;
    }

    const categoryIds = parseIdList(categoryIdsParam);
    const grouped = ['1', 'true'].includes(String(groupedRaw ?? '').toLowerCase());
    const searchFilters = {
      merchantId: filterMerchantId,
      outletId: filterOutletId,
      categoryId,
      q: q || search, // Pass 'q' parameter (database function prefers 'q' over 'search')
      search: q || search, // Also pass 'search' for backward compatibility
      available,
      minPrice,
      maxPrice,
      sortBy: effectiveSortBy,
      sortOrder: effectiveSortOrder,
      page: page || 1,
      limit: limit || 50,
      ...(listedOutletId ? { listedOutletId } : {}),
      // #1536 several categories; absent = the same filters as before
      ...(categoryIds.length > 0 ? { categoryIds } : {}),
      // #1305 one row per main product (its first loại) with `group.variants`; absent = as before
      ...(grouped ? { grouped: true } : {}),
    };

    console.log('🔍 Using simplified db.products.search with filters:', searchFilters);
    
    const result = await db.products.search(searchFilters);
    console.log('✅ Search completed, found:', result.data?.length || 0, 'products');

    // Check if user has permission to view costPrice
    const canViewCostPrice = await hasPermission(user, 'products.manage');

    const availabilityOutletId = resolveProductListAvailabilityOutletId({
      role: user.role,
      userOutletId: userScope.outletId,
      queryOutletId: queryOutletId || merchantDefaultOutletId,
      filterOutletId,
    });

    // #1305 grouped: the loại of every group on this page are shown too, so count today's free units for them as well
    const groupVariantRows: any[] = grouped ? (result.groups ?? []).flatMap((group: any) => group.variants) : [];
    const availabilityRows = [...(result.data ?? []), ...groupVariantRows];
    const todayEffectiveByProduct =
      availabilityOutletId && availabilityRows.length
        ? await batchTodayEffectiveAvailability(
            Array.from(new Map(availabilityRows.map((product: { id: number }) => [product.id, { id: product.id }])).values()),
            availabilityOutletId
          )
        : new Map<number, number>();

    // #830: OUTLET_ADMIN / OUTLET_INVENTORY also see the other active outlets' stock (read only). One query.
    const otherOutlets =
      result.data?.length ? await otherActiveOutletsFor(user, userScope) : null;

    // Process product images and filter outletStock based on queryOutletId
    // For MERCHANT role: queryOutletId is only for viewing stock at specific outlet, NOT filtering products
    const processProduct = (product: any) => {
      // Parse images using shared helper function for consistency
      const imageUrls = parseProductImages(product.images);
      
      // For MERCHANT role: if queryOutletId is provided, filter outletStock to show only that outlet
      // This allows merchant to see ALL products but view stock at specific outlet
      let outletStock = product.outletStock || [];
      if (user.role === USER_ROLE.MERCHANT && queryOutletId && outletStock.length > 0) {
        outletStock = outletStock.filter((stock: any) => stock.outlet?.id === queryOutletId);
      }
      
      const effectiveAvailableToday = availabilityOutletId
        ? todayEffectiveByProduct.get(product.id)
        : undefined;

      const scopedOutletStock =
        availabilityOutletId != null
          ? (product.outletStock || []).find(
              (stock: any) => stock.outlet?.id === availabilityOutletId
            )
          : undefined;

      // Product list "Có sẵn": today's schedulable count (matches Order Check calendar for today).
      // Fallback to shelf stock when outlet context is missing (e.g. merchant without outletId).
      const totalRenting = scopedOutletStock
        ? scopedOutletStock.renting || 0
        : (product.outletStock || []).reduce(
            (sum: number, stock: any) => sum + (stock.renting || 0),
            0
          );
      const shelfStock = scopedOutletStock
        ? scopedOutletStock.stock || 0
        : product.totalStock || 0;
      const shelfAvailable = Math.max(0, shelfStock - totalRenting);
      const available =
        effectiveAvailableToday !== undefined ? effectiveAvailableToday : shelfAvailable;

      outletStock = outletStock.map((stock: any) => {
        const outletMatches =
          availabilityOutletId != null && stock.outlet?.id === availabilityOutletId;
        const outletEffective =
          outletMatches && effectiveAvailableToday !== undefined
            ? effectiveAvailableToday
            : Math.max(0, (stock.stock || 0) - (stock.renting || 0));

        return {
          ...stock,
          available: outletEffective,
          isListed: stock.isListed !== false, // #1341 (a row from before the column reads as listed)
        };
      });

      // Build product object, excluding costPrice if user doesn't have permission
      const productData: any = {
        ...productForClient(product, request), // #1189: a client without `block-pricing` sees a BLOCK option as FIXED
        images: imageUrls,
        available,
        effectiveAvailableToday: effectiveAvailableToday ?? available,
        outletStock,
      };
      if (otherOutlets && userScope.outletId) {
        productData.otherOutlets = otherOutletStock(product.outletStock, userScope.outletId, otherOutlets);
      }

      // Mobile list shows product.totalStock / renting — align with scoped outlet when known.
      if (scopedOutletStock && effectiveAvailableToday !== undefined) {
        productData.totalStock = scopedOutletStock.stock ?? 0;
        productData.stock = scopedOutletStock.stock ?? 0;
        productData.renting = scopedOutletStock.renting ?? 0;
      }
      
      // Only include costPrice if user has products.manage permission
      if (canViewCostPrice) {
        productData.costPrice = product.costPrice ?? null;
      } else {
        // Explicitly exclude costPrice for users without permission
        delete productData.costPrice;
      }
      
      return productData;
    };
    const processedProducts = result.data?.map(processProduct) || [];

    // #1305 grouped: the first loại of a group carries `group { id, name, variants }`, every loại shaped like a list row
    if (grouped) {
      const groupsById = new Map<number, any>((result.groups ?? []).map((group: any) => [group.id, group]));
      for (const row of processedProducts) {
        const group = row.groupId != null ? groupsById.get(row.groupId) : undefined;
        if (group) {
          row.group = { id: group.id, name: group.name, variants: group.variants.map(processProduct) };
        }
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        products: processedProducts,
        total: result.total || 0,
        page: result.page || 1,
        limit: result.limit || 50,
        offset: ((result.page || 1) - 1) * (result.limit || 50),
        hasMore: result.hasMore || false,
        totalPages: Math.ceil((result.total || 0) / (result.limit || 50))
      },
      code: "PRODUCTS_FOUND",
      message: `Found ${result.total || 0} products`
    });

  } catch (error) {
    console.error('❌ Error in GET /api/products:', error);
    console.error('Error details:', {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      userScope,
      userRole: user.role
    });
    
    // Use unified error handling system
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function validateImage(file: File): { isValid: boolean; error?: string } {
  const ALLOWED_TYPES = VALIDATION.ALLOWED_IMAGE_TYPES;
  const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
  const MAX_FILE_SIZE = VALIDATION.MAX_FILE_SIZE;
  
  const fileTypeLower = file.type.toLowerCase().trim();
  const fileNameLower = file.name.toLowerCase().trim();
  
  const isValidMimeType = fileTypeLower ? ALLOWED_TYPES.some(type => 
    fileTypeLower === type.toLowerCase()
  ) : false;
  
  const isValidExtension = ALLOWED_EXTENSIONS.some(ext => 
    fileNameLower.endsWith(ext)
  );
  
  if (!isValidMimeType && !isValidExtension) {
    return {
      isValid: false,
      error: `Invalid file type. Allowed types: ${ALLOWED_TYPES.join(', ')} or extensions: ${ALLOWED_EXTENSIONS.join(',')}. File type: "${file.type}", File name: "${file.name}"`
    };
  }
  
  if (file.size > MAX_FILE_SIZE) {
    return {
      isValid: false,
      error: `File size exceeds ${MAX_FILE_SIZE / 1024 / 1024}MB limit`
    };
  }
  
  if (file.size < 100) {
    return {
      isValid: false,
      error: 'File size is too small, file may be corrupted'
    };
  }
  
  return { isValid: true };
}

/**
 * Upload images to S3 staging folder
 * Returns: { stagingKeys: string[], urls: string[] }
 */
async function uploadProductImages(imageFiles: File[]): Promise<{ stagingKeys: string[]; urls: string[] }> {
  const stagingKeys: string[] = [];
  const urls: string[] = [];

  for (const raw of imageFiles) {
    if (!raw || typeof (raw as File).arrayBuffer !== 'function') continue;
    const reportedSize = Number((raw as File).size || 0);
    if (reportedSize > 0 && reportedSize < 100) continue;

    const bytes = Buffer.from(new Uint8Array(await (raw as File).arrayBuffer()));
    if (bytes.length < 100) continue;

    // Prefer magic bytes — Android may send empty or image/* MIME with HEIC renamed .jpg.
    const sniffed = sniffImageMime(bytes);
    const name = ((raw as File).name || 'image_0.jpg').trim() || 'image_0.jpg';
    const type = sniffed || ((raw as File).type === 'image/*' ? 'image/jpeg' : (raw as File).type) || 'image/jpeg';
    const fakeFile = {
      name: /\.(jpe?g|png|webp)$/i.test(name) ? name : `${name}.jpg`,
      type,
      size: bytes.length,
    } as File;

    const validation = validateImage(fakeFile);
    if (!validation.isValid) {
      throw new Error(validation.error || 'IMAGE_VALIDATION_FAILED');
    }

    const buffer = await compressImageTo1MB(bytes);

    if (buffer.length > VALIDATION.IMAGE_SIZES.PRODUCT) {
      throw new Error('IMAGE_TOO_LARGE');
    }

    const fileName = generateFileName(fakeFile.name.replace(/\.[^/.]+$/, '') || 'product-image');
    const stagingKey = generateStagingKey(fileName);
    const { folder, fileName: finalFileName } = splitKeyIntoParts(stagingKey);

    const uploadResult = await uploadToS3(buffer, {
      folder,
      fileName: finalFileName,
      contentType: 'image/jpeg',
      preserveOriginalName: false
    });

    if (!uploadResult.success || !uploadResult.data) {
      const uploadError = uploadResult.error || 'Unknown S3 upload error';
      console.error('❌ uploadProductImages failed:', uploadError);
      throw new Error(`${IMAGE_UPLOAD_ERROR_PREFIX}${uploadError}`);
    }

    stagingKeys.push(uploadResult.data.key);
    urls.push(uploadResult.data.url);
  }

  return { stagingKeys, urls };
}

function sniffImageMime(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Commit staging images to production and return production URLs
 */
async function commitProductImages(
  imageUrls: string[],
  uploadedStagingKeys: string[],
  merchantId: number
): Promise<string[]> {
  if (!imageUrls || imageUrls.length === 0) return [];

  const extractedStagingKeys = extractStagingKeysFromUrls(imageUrls);
  const stagingKeys = [
    ...uploadedStagingKeys,
    ...extractedStagingKeys.filter(key => !uploadedStagingKeys.includes(key))
  ];

  if (stagingKeys.length === 0) return imageUrls;

  const fileName = generateFileName('product-image');
  const productionKey = generateProductImageKey(merchantId, fileName);
  const { folder: targetFolder } = splitKeyIntoParts(productionKey);

  const commitResult = await commitStagingFiles(stagingKeys, targetFolder);

  if (!commitResult.success) {
    console.error('Failed to commit staging files:', commitResult.errors);
    return imageUrls; // Fallback to original URLs
  }

  const cloudfrontDomain = process.env.AWS_CLOUDFRONT_DOMAIN;
  if (!cloudfrontDomain) {
    console.error('AWS_CLOUDFRONT_DOMAIN not configured');
    return imageUrls;
  }

  const productionUrls = commitResult.committedKeys.map(key => 
    `https://${cloudfrontDomain}/${key}`
  );

  return mapStagingUrlsToProductionUrls(imageUrls, commitResult.committedKeys, productionUrls);
}

/**
 * #1305 POST /api/products with `variants`: a main product with its variants (loại), in one create.
 * The main fields (name, price, deposit, images, category) are shared; each variant has its own name, barcode and
 * stock per branch. Old apps never send `variants`, so they never get here.
 */
async function createGroupFromRequest(args: {
  request: NextRequest;
  user: { id: number; email: string; role: string };
  userScope: { merchantId?: number; outletId?: number };
  merchantId: number;
  data: any;
  imageSource: any;
  uploadedStagingKeys: string[];
  uploadedUrls: string[];
}) {
  const { request, user, userScope, merchantId, data, imageSource, uploadedStagingKeys, uploadedUrls } = args;
  const variants: any[] = data.variants;

  const nameError = checkVariantNames(variants.map((v) => v.variantName));
  if (nameError) {
    return NextResponse.json(ResponseBuilder.error(nameError), { status: 400 });
  }

  // Rule 30: every variant counts as one product; the whole create is refused when they do not fit
  const planLimitError = await checkPlanLimitIfNeeded(user, merchantId, 'products', variants.length);
  if (planLimitError) return planLimitError;

  const activeOutlets = await prisma.outlet.findMany({ where: { merchantId, isActive: true }, select: { id: true } });
  const activeOutletIds = activeOutlets.map((o: { id: number }) => o.id);

  const variantInputs = [];
  for (const v of variants) {
    const stockData = v.outletStock || [];
    if (isOutletRole(user.role) && userScope.outletId) {
      if (stockData.length === 0) {
        return NextResponse.json(ResponseBuilder.error('OUTLET_STOCK_REQUIRED'), { status: 400 });
      }
      if (stockData.some((os: any) => os.outletId !== userScope.outletId)) {
        return NextResponse.json(ResponseBuilder.error('CANNOT_CREATE_PRODUCT_AT_OTHER_OUTLET'), { status: API.STATUS.FORBIDDEN });
      }
    }
    const validStock = await validateOutletStock(stockData, merchantId);
    const rows = listedRowsForCreate(validStock, activeOutletIds, user.role);
    if (!createShowsAtABranch(rows, activeOutletIds)) {
      return NextResponse.json(ResponseBuilder.error('PRODUCT_NEEDS_ONE_BRANCH'), { status: 400 });
    }
    variantInputs.push({ ...v, outletStock: rows });
  }

  const imageUrls = Array.isArray(imageSource.images)
    ? imageSource.images
    : typeof imageSource.images === 'string'
      ? imageSource.images.split(',').filter(Boolean)
      : uploadedUrls;
  const committedImageUrls = await commitProductImages(imageUrls, uploadedStagingKeys, merchantId);
  const categoryId = await resolveProductCategoryId(merchantId, data.categoryId);

  const created = await createGroupWithVariants({
    merchantId,
    name: data.name,
    categoryId,
    description: data.description,
    deposit: data.deposit ?? 0,
    images: committedImageUrls,
    rentPrice: data.rentPrice ?? 0,
    salePrice: data.salePrice ?? 0,
    costPrice: data.costPrice ?? 0,
    pricingType: data.pricingType || 'FIXED',
    durationConfig: data.durationConfig || null,
    pricingOptions: data.pricingOptions,
    allowBlock: data.pricingSchemaVersion === 2,
    variants: variantInputs,
  });

  for (const variant of created.variants) {
    await safeAudit('create', () => createAuditHelper(prisma).logCreate({
      entityType: 'Product',
      entityId: String(variant.id),
      entityName: variant.name,
      newValues: buildProductAuditSnapshot(variant),
      description: `Product created: ${variant.name}`,
      context: buildAuditContext(request, user, userScope),
    }));
  }

  // Rule 15: image search holds one entry per main product, the first variant
  const first = created.variants[0];
  if (committedImageUrls.length > 0 && first) {
    try {
      db.embeddingJobs.kickOff({ productId: first.id, source: 'product-create', priority: 20 });
    } catch (error: any) {
      console.error('[Qdrant] Failed to queue embedding job:', error?.message);
    }
  }

  return NextResponse.json({
    success: true,
    data: {
      ...productForClient(first, request),
      images: parseProductImages(first.images),
      group: {
        id: created.group.id,
        name: created.group.name,
        variants: created.variants.map((v: any) => ({
          id: v.id,
          variantName: v.variantName,
          name: v.name,
          barcode: v.barcode,
          ownPrice: v.ownPrice,
          rentPrice: v.rentPrice,
          totalStock: v.totalStock,
        })),
      },
    },
    code: 'PRODUCT_CREATED_SUCCESS',
    message: 'Product created successfully',
  });
}

/**
 * POST /api/products
 * Create a new product using simplified database API
 * UNIFIED FORMAT: Always expects multipart FormData (consistent between mobile and frontend)
 * - Product data: JSON string in 'data' field
 * - Files (optional): File objects in 'images' field
 * REFACTORED: Now uses permission-based auth (reads from ROLE_PERMISSIONS)
 * 
 * Authorization: `products.manage` OR `products.create`; never OUTLET_STAFF (#825, 403 INSUFFICIENT_PERMISSIONS)
 * Requires active subscription
 */
export const POST = withPermissions(['products.manage', 'products.create'])(async (request, { user, userScope }) => {
  try {
    // Parse multipart form data
    const formData = await request.formData();
    const jsonDataStr = formData.get('data') as string;
    
    if (!jsonDataStr) {
      return NextResponse.json(
        ResponseBuilder.error('MISSING_PRODUCT_DATA'),
        { status: 400 }
      );
    }

    let productData: any;
    try {
      productData = JSON.parse(jsonDataStr);
    } catch {
      return NextResponse.json(
        ResponseBuilder.error('INVALID_JSON_DATA'),
        { status: 400 }
      );
    }

    // #825 (owner 2026-10-11): outlet staff do not add products, even with a customised products.create
    if (user.role === USER_ROLE.OUTLET_STAFF) {
      return NextResponse.json(
        ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'),
        { status: API.STATUS.FORBIDDEN }
      );
    }

    // #825: a branch role always works in its outlet; without one the branch checks below cannot run
    if (isOutletRole(user.role) && !userScope.outletId) {
      return NextResponse.json(
        ResponseBuilder.error('OUTLET_REQUIRED'),
        { status: API.STATUS.FORBIDDEN }
      );
    }

    // Upload images to staging (if any)
    const imageFiles = formData.getAll('images') as File[];
    let uploadedStagingKeys: string[] = [];
    let uploadedUrls: string[] = [];

    if (imageFiles.length > 0) {
      console.log(`📤 Uploading ${imageFiles.length} image(s) to staging...`);
      const uploadResult = await uploadProductImages(imageFiles);
      uploadedStagingKeys = uploadResult.stagingKeys;
      uploadedUrls = uploadResult.urls;
      console.log(`✅ Uploaded ${uploadedUrls.length} image(s) to staging:`, uploadedUrls);
      productData.images = combineProductImages(productData.images, uploadedUrls);
      console.log(`📋 Combined images:`, productData.images);
    } else {
      console.log('ℹ️ No images to upload');
    }

    // Validate product data
    const parsed = productCreateSchema.safeParse(productData);
    if (!parsed.success) {
      return NextResponse.json(
        ResponseBuilder.validationError(parsed.error.flatten()),
        { status: 400 }
      );
    }
    // #1189: a client that sends `pricingSchemaVersion: 2` must send a valid day table
    const blockIssue = blockOptionsIssue(parsed.data.pricingOptions, parsed.data.pricingSchemaVersion);
    if (blockIssue) {
      return NextResponse.json(ResponseBuilder.error(blockIssue), { status: 400 });
    }

    // Determine merchantId
    let merchantId = userScope.merchantId;
    if (user.role === USER_ROLE.ADMIN && parsed.data.merchantId) {
      merchantId = parsed.data.merchantId;
    } else if (!merchantId) {
      return NextResponse.json(
        ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
        { status: 400 }
      );
    }

    // #1305 a main product with variants: its own create path (stock per variant, plan limit counts every variant)
    if (parsed.data.variants && parsed.data.variants.length > 0) {
      return await createGroupFromRequest({
        request, user, userScope, merchantId,
        data: parsed.data,
        imageSource: productData,
        uploadedStagingKeys,
        uploadedUrls,
      });
    }

    // Check plan limits
    const planLimitError = await checkPlanLimitIfNeeded(user, merchantId, 'products');
    if (planLimitError) return planLimitError;

    // Normalize outlet stock: support both outletStock (mobile) and outletStocks (web) for backward compatibility
    const outletStockData = parsed.data.outletStock || parsed.data.outletStocks || [];
    
    // ============================================================================
    // AUTHORIZATION: Outlet-scoped roles — stock only at their outlet
    // ============================================================================
    if (
      (isOutletRole(user.role)) &&
      userScope.outletId
    ) {
      if (!outletStockData || !Array.isArray(outletStockData) || outletStockData.length === 0) {
        return NextResponse.json(
          ResponseBuilder.error('OUTLET_STOCK_REQUIRED'),
          { status: 400 }
        );
      }
      
      // Check if all outlet stocks are for user's outlet
      const invalidOutlets = outletStockData.filter(
        (os: any) => os.outletId !== userScope.outletId
      );
      
      if (invalidOutlets.length > 0) {
        console.log('❌ Outlet user cannot create product with stock at other outlets:', {
          userOutletId: userScope.outletId,
          invalidOutlets: invalidOutlets.map((os: any) => os.outletId)
        });
        return NextResponse.json(
          ResponseBuilder.error('CANNOT_CREATE_PRODUCT_AT_OTHER_OUTLET'),
          { status: API.STATUS.FORBIDDEN }
        );
      }
    }
    
    // Validate outlet stock
    const outletStock = await validateOutletStock(outletStockData, merchantId);
    const totalStock = outletStock.reduce((sum, os) => sum + (Number(os.stock) || 0), 0);

    // #825: the new product also gets a 0-stock row at every other active outlet of the shop (stock is entered per
    // branch). #1341: those rows are NOT listed; the rows the caller sent are (the owner can say isListed: false).
    const activeOutlets = await prisma.outlet.findMany({
      where: { merchantId, isActive: true },
      select: { id: true },
    });
    const activeOutletIds = activeOutlets.map((o: { id: number }) => o.id);
    const stockRows = listedRowsForCreate(outletStock, activeOutletIds, user.role);
    // #1603 every product is shown at one open branch at least
    if (!createShowsAtABranch(stockRows, activeOutletIds)) {
      return NextResponse.json(ResponseBuilder.error('PRODUCT_NEEDS_ONE_BRANCH'), { status: 400 });
    }

    // Commit images to production
    // Use productData.images (after combine) instead of parsed.data.images
    // because Zod validation may transform/coerce the data
    const imageUrls = Array.isArray(productData.images)
      ? productData.images
      : typeof productData.images === 'string'
        ? productData.images.split(',').filter(Boolean)
        : uploadedUrls.length > 0 ? uploadedUrls : []; // Fallback to uploadedUrls if productData.images is missing

    console.log(`🔄 Committing ${imageUrls.length} image(s) to production...`);
    console.log(`📋 Image URLs to commit:`, imageUrls);
    console.log(`🔑 Staging keys:`, uploadedStagingKeys);
    
    const committedImageUrls = await commitProductImages(imageUrls, uploadedStagingKeys, merchantId);
    console.log(`✅ Committed ${committedImageUrls.length} image(s) to production:`, committedImageUrls);
    
    // ✅ STANDARDIZED: Always store as JSON array for database consistency
    // Prisma Json? field will automatically serialize array to JSON
    const imagesValue = committedImageUrls.length > 0 
      ? committedImageUrls  // Array: ["url1", "url2"]
      : [];  // Empty array instead of empty string
    console.log(`💾 Final images value for DB (array):`, imagesValue);

    // Get merchant CUID
    const merchant = await db.merchants.findById(merchantId);
    if (!merchant) {
      return NextResponse.json(
        ResponseBuilder.error('MERCHANT_NOT_FOUND'),
        { status: 404 }
      );
    }

    // Create product
    const product = await db.products.create({
      merchant: { connect: { id: merchant.id } },
      name: parsed.data.name,
      description: parsed.data.description,
      barcode: parsed.data.barcode,
      totalStock,
      rentPrice: parsed.data.rentPrice ?? 0,
      salePrice: parsed.data.salePrice ?? 0,
      costPrice: parsed.data.costPrice ?? 0,
      deposit: parsed.data.deposit ?? 0,
      images: imagesValue,
      pricingType: parsed.data.pricingType || 'FIXED', // Default to FIXED if not provided
      durationConfig: parsed.data.durationConfig || null,
      // Multiple pricing options (Phase 1: FIXED + DAILY) - normalized in db layer
      ...(parsed.data.pricingOptions && parsed.data.pricingOptions.length > 0 && { pricingOptions: parsed.data.pricingOptions }),
      // #1189: only a client with `pricingSchemaVersion: 2` may create a BLOCK option (stripped in the db layer)
      ...(parsed.data.pricingSchemaVersion === 2 && { pricingSchemaVersion: 2 }),
      ...(parsed.data.categoryId && { category: { connect: { id: parsed.data.categoryId } } }),
      outletStock: {
        create: stockRows.map(os => ({
          outlet: { connect: { id: os.outletId } },
          stock: os.stock,
          available: os.stock,
          renting: 0,
          isListed: os.isListed
        }))
      }
    });

    await safeAudit('create', () => createAuditHelper(prisma).logCreate({
      entityType: 'Product',
      entityId: String(product.id),
      entityName: product.name,
      // #519: prices, pricing options, per-outlet stock, images, category (never costPrice)
      newValues: buildProductAuditSnapshot(product),
      description: `Product created: ${product.name}`,
      context: buildAuditContext(request, user, userScope)
    }));

    // Sync totalStock
    try {
      const { syncProductTotalStock } = await import('@rentalshop/database');
      if (syncProductTotalStock) {
        await syncProductTotalStock(product.id);
      }
    } catch (error) {
      console.error('Error syncing totalStock:', error);
    }

    // -------------------------------------------------------------------------
    // Flow: Product images -> Qdrant (for image search)
    // 1. generateProductEmbedding(productId) runs in background
    // 2. Fetches product, parses image URLs -> for each URL: fetch image -> Python API /embed -> vector
    // 3. vectorStore.storeProductImagesEmbeddings() -> Qdrant upsert (collection from QDRANT_COLLECTION_ENV)
    // 4. db.products.update(embeddingGeneratedAt) to mark done
    // -------------------------------------------------------------------------
    if (committedImageUrls.length > 0) {
      console.log(`[Qdrant] 🔄 Step 0: Triggering embedding job for product ${product.id} (${committedImageUrls.length} image(s))`);
      console.log(`[Qdrant]    Product ID (publicId): ${product.id}`);
      console.log(`[Qdrant]    Image URLs:`, committedImageUrls.map((url: string) => url.substring(0, 60) + '...'));

      const pythonApiUrl = process.env.PYTHON_EMBEDDING_API_URL;
      const qdrantUrl = process.env.QDRANT_URL;
      const collectionEnv = process.env.QDRANT_COLLECTION_ENV;
      console.log(`[Qdrant]    Env check:`, {
        PYTHON_EMBEDDING_API_URL: pythonApiUrl ? `${pythonApiUrl.substring(0, 50)}...` : '❌ NOT SET',
        QDRANT_URL: qdrantUrl ? `${qdrantUrl.substring(0, 50)}...` : '❌ NOT SET',
        QDRANT_COLLECTION_ENV: collectionEnv || 'not set',
        NODE_ENV: process.env.NODE_ENV || 'undefined'
      });

      try {
        console.log(`[Qdrant]    Queue embedding job (API returns; worker runs in background)`);
        db.embeddingJobs.kickOff({
          productId: product.id,
          source: 'product-create',
          priority: 20
        });
      } catch (error: any) {
        console.error(`[Qdrant] ❌ Failed to queue embedding job:`, error?.message);
      }
    } else {
      console.log(`[Qdrant] ⚠️ Product ${product.id} has no images, skip embedding`);
    }

    return NextResponse.json({
      success: true,
      data: {
        ...productForClient(product, request),
        images: parseProductImages(product.images)
      },
      code: 'PRODUCT_CREATED_SUCCESS',
      message: 'Product created successfully'
    });

  } catch (error: any) {
    console.error('Error in POST /api/products:', error);
    
    // Map common errors to API responses
    if (error.message === 'IMAGE_VALIDATION_FAILED' || error.message === 'IMAGE_TOO_LARGE') {
      return NextResponse.json(
        ResponseBuilder.error(error.message),
        { status: 400 }
      );
    }
    
    if (typeof error.message === 'string' && error.message.startsWith(IMAGE_UPLOAD_ERROR_PREFIX)) {
      return buildImageUploadErrorResponse();
    }

    if (error.message === 'IMAGE_UPLOAD_FAILED') {
      return buildImageUploadErrorResponse();
    }

    if (error.message === 'PRODUCT_VARIANT_NAME_REQUIRED' ||
        error.message === 'PRODUCT_VARIANT_NAME_DUPLICATE' ||
        error.message === 'PRODUCT_VARIANT_LIMIT') {
      return NextResponse.json(ResponseBuilder.error(error.message), { status: 400 });
    }

    if (error.message === 'OUTLET_STOCK_REQUIRED' || 
        error.message === 'INVALID_OUTLET_STOCK' ||
        error.message === 'OUTLET_NOT_FOUND' ||
        error.message === 'FORBIDDEN' ||
        error.message === 'MERCHANT_NOT_FOUND') {
      return NextResponse.json(
        ResponseBuilder.error(error.message),
        { status: error.message === 'FORBIDDEN' ? 403 : 
                 error.message === 'MERCHANT_NOT_FOUND' ? 404 : 400 }
      );
    }

    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});
