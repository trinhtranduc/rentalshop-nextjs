import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { hasPermission, withPermissions } from '@rentalshop/auth/server';
import { db, prisma } from '@rentalshop/database';
import { ORDER_STATUS, ORDER_TYPE, USER_ROLE, VALIDATION, isOutletRole } from '@rentalshop/constants';
import { 
  ordersQuerySchema, 
  orderCreateSchema, 
  orderUpdateSchema, 
  PricingResolver,
  resolveSelectedOption,
  calculateDurationInUnit,
  countRentalDays,
  getDurationUnitLabel,
  ResponseBuilder, 
  handleApiError, 
  formatFullName, 
  parseProductImages,
  generateStagingKey,
  generateFileName,
  splitKeyIntoParts,
  extractStagingKeysFromUrls,
  mapStagingUrlsToProductionUrls,
  getUtcRangeForDateKeys,
  toDateKeyInTimeZone,
  normalizeLegacyPlanDays
} from '@rentalshop/utils';
import { checkPlanLimitIfNeeded, createAuditHelper } from '@rentalshop/utils/server';
import { checkOrderRefsInMerchant } from '../../../lib/order-scope';
import { orderListFlagFilters } from '../../../lib/order-list-flags';
import {
  findBlockOption,
  priceBlockLine,
  readOldAppsMode,
  rentalDaysFor,
  sameLinePrice,
  tableOf,
  totalAfterReprice,
  type BlockSnapshot,
} from '../../../lib/order-block-pricing';
import { blockPricingErrorResponse } from '../../../lib/block-pricing-errors';
import { uploadToS3, commitStagingFiles } from '@rentalshop/utils/server';
import { bodyExceedsNoteImageLimit, compressImageTo1MB, exceedsNoteImageLimit } from '../../../lib/image-compression';
import type { PricingType } from '@rentalshop/constants';
import type { Product } from '@rentalshop/types';
import { API } from '@rentalshop/constants';
import { PerformanceMonitor } from '@rentalshop/utils';
import {
  calculateAmountDue,
  handleLoyaltyOnOrderCreate,
  merchantHasLoyaltyFeature,
} from '@rentalshop/loyalty';
import { readAnalyticsTimeZone } from '../../../lib/analytics-days';
import { narrowOrderOutlets } from '../../../lib/order-outlet-ids';
import { resolveOrderDeposits } from '../../../lib/order-deposits';
import { clampOrderDiscount, sumLineTotals } from '../../../lib/order-discount';
import { BookingRequestClosedError, effectiveBookingStatus } from '../../../lib/booking-requests';
import { buildOrderAuditSnapshot, safeAudit } from '../../../lib/change-timeline';
import { attachOrderBalances, loadCompletedPaymentSums } from '../../../lib/order-balance-batch';
import { ORDER_SCHEDULE_CONFLICT, type ScheduleConflict } from '../../../lib/schedule-conflict';
import { hasCapability } from '../../../lib/client-capabilities';
import { rejectsPastPickup } from '../../../lib/order-pickup-day';
import { readOrderSettings } from '../../../lib/order-settings';
import { isOldListingClient } from '../../../lib/product-listing';
import {
  installmentsView,
  shapeListPlans,
  planForNewOrder,
  recomputeDepositFromPayments,
  recordInstallmentPayment,
  loadShop,
  shopFromMerchant,
} from '../../../lib/installments';
import {
  depositPlanItemInputSchema,
  depositPlanSchema,
  effectivePlan,
  planOverflow,
} from '../../../../../packages/utils/src/core/deposit-plan';
import { isStaffLikeRole } from '@rentalshop/constants';
import { isInstallmentPayment } from '../../../lib/order-payments';
import {
  findEditSaleConflicts,
  findEditScheduleConflicts,
  loadSaleReservation,
  loadScheduleConflicts,
  scheduleConflictBody,
  SCHEDULE_CONFLICT_STATUS,
  type EditableOrder,
  type ScheduleDbClient
} from '../../../lib/schedule-conflict-check';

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

/**
 * GET /api/orders
 * Get orders with filtering, pagination
 *
 * #389 (additive): rows carry `amountDue` / `refundDue` (computeOrderBalance); `sortBy=nearestTask` lists late
 * tasks, then the nearest planned pickup/return, then closed orders; `dateField=pickupPlanAt|returnPlanAt` filters
 * planned dates by civil days (startDate/endDate); `dateField=pickupDay` (#1472, web) = planned OR actual pickup day
 * (`pickedUpAt` has no index: the OR is filtered inside the outlet scope). Indexed: (status, outletId),
 * (pickupPlanAt, returnPlanAt), Payment (orderId, status).
 * #1744 `itemsReceived=true|false` and #1751 `isReadyToDeliver=true|false` (optional, additive): items back / marked
 * prepared. The "Đã soạn đồ" tag sends `status=RESERVED&isReadyToDeliver=true` (the flag stays after the hand-over).
 * 
 * Authorization: All roles with 'orders.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const GET = withPermissions(['orders.view'])(async (request, { user, userScope }) => {
  console.log(`🔍 GET /api/orders - User: ${user.email} (${user.role})`);
  console.log(`🔍 GET /api/orders - UserScope:`, userScope);
  
  // Validate that non-admin users have merchant association
  if (user.role !== USER_ROLE.ADMIN && !userScope.merchantId) {
    console.log('❌ Non-admin user without merchant association:', {
      role: user.role,
      merchantId: userScope.merchantId,
      outletId: userScope.outletId
    });
    return NextResponse.json(
      ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
      { status: 403 }
    );
  }
  
  try {
    const { searchParams } = new URL(request.url);
    console.log('Search params:', Object.fromEntries(searchParams.entries()));
    
    const parsed = ordersQuerySchema.safeParse(Object.fromEntries(searchParams.entries()));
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
      orderType,
      status,
      merchantId: queryMerchantId,
      outletId: queryOutletId,
      customerId,
      productId,
      startDate,
      endDate,
      dateField,
      sortBy,
      sortOrder,
    } = parsed.data;

    console.log('Parsed filters:', { 
      page, limit, q, search, orderType, status, 
      queryMerchantId, queryOutletId, customerId, productId, startDate, endDate,
      sortBy, sortOrder
    });
    
    // Date filter = civil days of the shop (Asia/Ho_Chi_Minh) or of a valid `timeZone` (#350, #355).
    // A YYYY-MM-DD key is that day; an ISO instant is the civil day that contains it. A start without an
    // end is open-ended (iOS loads "everything since 2000" that way), and the reverse.
    const timeZone = readAnalyticsTimeZone(searchParams);
    if (!timeZone) {
      return NextResponse.json(ResponseBuilder.error('INVALID_QUERY'), { status: 400 });
    }
    const startKey = startDate ? toDateKeyInTimeZone(String(startDate), timeZone) : null;
    const endKey = endDate ? toDateKeyInTimeZone(String(endDate), timeZone) : null;
    let searchFilters: any = {
      customerId,
      productId,
      orderType,
      status,
      ...(startKey || endKey
        ? {
            startDate: startKey ? getUtcRangeForDateKeys({ from: startKey }, timeZone).start : undefined,
            endDate: endKey ? getUtcRangeForDateKeys({ from: endKey }, timeZone).end : undefined,
            exactDateRange: true,
          }
        : {}),
      dateField,
      // #1744 `itemsReceived`, #1751 `isReadyToDeliver` (additive params; absent = no key)
      ...orderListFlagFilters(parsed.data),
      q: q || search, // Pass 'q' parameter (database function uses 'q')
      page: page || 1,
      limit: limit || 50,
      sortBy: sortBy || 'createdAt',
      sortOrder: sortOrder || 'desc'
    };

    // Role-based merchant filtering:
    // - ADMIN role: Can see orders from all merchants (unless queryMerchantId is specified)
    // - MERCHANT role: Can only see orders from their own merchant
    // - OUTLET_ADMIN/OUTLET_STAFF: Can only see orders from their merchant
    if (user.role === USER_ROLE.ADMIN) {
      // Admins can see all merchants unless specifically filtering by merchant
      searchFilters.merchantId = queryMerchantId;
    } else {
      // Non-admin users restricted to their merchant
      searchFilters.merchantId = userScope.merchantId;
    }

    // Role-based outlet filtering:
    // - MERCHANT role: Can see orders from all outlets of their merchant (unless queryOutletId is specified)
    // - OUTLET_ADMIN/OUTLET_STAFF: Can only see orders from their assigned outlet
    if (user.role === USER_ROLE.MERCHANT) {
      // Merchants can see all outlets unless specifically filtering by outlet
      searchFilters.outletId = queryOutletId;
      // #852: or by some of their outlets (`outletIds=1,3`, each checked); a single outletId wins
      if (!queryOutletId) {
        const narrowed = await narrowOrderOutlets(db, user.role, userScope.merchantId, searchParams.get('outletIds'));
        if (!narrowed.ok) {
          return NextResponse.json(ResponseBuilder.error(narrowed.code), { status: narrowed.status });
        }
        if (narrowed.outletIds) searchFilters.outletId = { in: narrowed.outletIds };
      }
    } else if (isOutletRole(user.role)) {
      // Outlet users can only see orders from their assigned outlet
      searchFilters.outletId = userScope.outletId;
    } else if (user.role === USER_ROLE.ADMIN) {
      // Admins can see all orders (no outlet filtering unless specified)
      searchFilters.outletId = queryOutletId;
    }

    // Add product filtering if specified
    if (productId) {
      // Optional: Validate product exists and belongs to user's scope (for better UX)
      try {
        const product = await db.products.findById(productId);
        if (!product) {
          return NextResponse.json(
            ResponseBuilder.error('PRODUCT_NOT_FOUND'),
            { status: API.STATUS.NOT_FOUND }
          );
        }
        
        // Verify product belongs to user's merchant (if not admin)
        if (user.role !== USER_ROLE.ADMIN && product.merchantId !== userScope.merchantId) {
          console.log('❌ Product does not belong to user\'s merchant:', {
            productMerchantId: product.merchantId,
            userMerchantId: userScope.merchantId
          });
          return NextResponse.json(
            ResponseBuilder.error('PRODUCT_NOT_FOUND'), // Security: don't reveal product exists
            { status: API.STATUS.NOT_FOUND }
          );
        }
      } catch (productError) {
        // If product validation fails, log but continue (product might be deleted)
        console.warn('⚠️ Product validation failed (continuing with filter):', productError);
      }
      
      searchFilters.productId = productId;
    }

    console.log(`🔍 Role-based filtering for ${user.role}:`, {
      'userScope.merchantId': userScope.merchantId,
      'userScope.outletId': userScope.outletId,
      'queryMerchantId': queryMerchantId,
      'queryOutletId': queryOutletId,
      'final merchantId filter': searchFilters.merchantId,
      'final outletId filter': searchFilters.outletId,
      'productId filter': searchFilters.productId
    });

    console.log('🔍 Using simplified db.orders.search with filters:', searchFilters);
    console.log('📊 PAGINATION DEBUG: page=', searchFilters.page, ', limit=', searchFilters.limit);
    
    // Use performance monitoring for query optimization
    // For large datasets, use lightweight method for better performance
    const result = await PerformanceMonitor.measureQuery(
      'orders.search',
      () => db.orders.findManyLightweight({
        ...searchFilters,
        includeInstallments: hasCapability(request, 'installments'),
        includeDepositPlan: hasCapability(request, 'installments'),
      })
    );
    
    console.log('✅ Search completed, found:', result.data?.length || 0, 'orders');
    console.log('📊 RESULT DEBUG: page=', result.page, ', total=', result.total, ', limit=', result.limit);

    // #389: what the counter collects / hands back per row, from one grouped payment query for this page
    const pageOrders = result.data || [];
    const paymentSums = await loadCompletedPaymentSums(prisma, pageOrders.map((order: any) => order.id));
    // #1222: `hasDepositPlan` + a slim `installmentSummary` only for a client that declared `installments`
    const ordersWithBalance = await shapeListPlans(
      attachOrderBalances(pageOrders as any[], paymentSums),
      hasCapability(request, 'installments'),
      prisma
    );

    // Normalize date fields in order list to UTC ISO strings using toISOString()
    const normalizedOrders = ordersWithBalance.map(order => ({
      ...order,
      createdAt: order.createdAt?.toISOString() || null,
      updatedAt: order.updatedAt?.toISOString() || null,
      deletedAt: order.deletedAt?.toISOString() || null, // Include deletedAt in response
      pickupPlanAt: order.pickupPlanAt?.toISOString() || null,
      returnPlanAt: order.returnPlanAt?.toISOString() || null,
      pickedUpAt: order.pickedUpAt?.toISOString() || null,
      returnedAt: order.returnedAt?.toISOString() || null,
    }));

    return NextResponse.json({
      success: true,
      data: {
        orders: normalizedOrders,
        total: result.total || 0,
        page: result.page || 1,
        limit: result.limit || 50,
        offset: ((result.page || 1) - 1) * (result.limit || 50),
        hasMore: (result.page || 1) * (result.limit || 50) < (result.total || 0),
        totalPages: Math.ceil((result.total || 0) / (result.limit || 50))
      },
      code: "ORDERS_FOUND",
      message: `Found ${result.total || 0} orders`
    });

  } catch (error) {
    console.error('Error in GET /api/orders:', error);
    
    // Use unified error handling system for consistency
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});

/**
 * Helper function to validate image file
 */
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
 * Upload order notes images to S3
 */
async function uploadOrderNotesImages(
  imageFiles: File[],
  merchantId: number
): Promise<{ stagingKeys: string[]; urls: string[] }> {
  const stagingKeys: string[] = [];
  const urls: string[] = [];

  for (const raw of imageFiles) {
    const file = normalizeMultipartImageFile(raw);
    if (!file || file.size === 0) continue;

    const validation = validateImage(file);
    if (!validation.isValid) {
      throw new Error(validation.error || 'IMAGE_VALIDATION_FAILED');
    }

    const bytes = await file.arrayBuffer();
    const buffer = await compressImageTo1MB(Buffer.from(new Uint8Array(bytes)));

    if (buffer.length > VALIDATION.IMAGE_SIZES.PRODUCT) {
      throw new Error('IMAGE_TOO_LARGE');
    }

    const baseName = (file.name || 'order-note-image').replace(/\.[^/.]+$/, '') || 'order-note-image';
    const fileName = generateFileName(baseName);
    const stagingKey = generateStagingKey(fileName);
    const { folder, fileName: finalFileName } = splitKeyIntoParts(stagingKey);

    const uploadResult = await uploadToS3(buffer, {
      folder,
      fileName: finalFileName,
      contentType: 'image/jpeg',
      preserveOriginalName: false
    });

    if (!uploadResult.success || !uploadResult.data) {
      throw new Error('IMAGE_UPLOAD_FAILED');
    }

    stagingKeys.push(uploadResult.data.key);
    urls.push(uploadResult.data.url);
  }

  return { stagingKeys, urls };
}

/** OkHttp / Alamofire parts may arrive as octet-stream or with an empty type. */
function normalizeMultipartImageFile(file: File | Blob | null | undefined): File | null {
  if (!file || typeof (file as File).size !== 'number' || (file as File).size === 0) {
    return null;
  }
  const asFile = file as File;
  const name = (asFile.name && asFile.name !== 'blob' ? asFile.name : 'order-note.jpg').trim();
  let type = (asFile.type || '').toLowerCase();
  if (!type || type === 'application/octet-stream') {
    const lower = name.toLowerCase();
    if (lower.endsWith('.png')) type = 'image/png';
    else if (lower.endsWith('.webp')) type = 'image/webp';
    else if (lower.endsWith('.gif')) type = 'image/gif';
    else type = 'image/jpeg';
  }
  if (asFile.type === type && asFile.name === name && typeof File !== 'undefined' && asFile instanceof File) {
    return asFile;
  }
  const hasExt = /\.(jpe?g|png|webp|gif)$/i.test(name);
  return new File([asFile], hasExt ? name : `${name}.jpg`, { type });
}

/**
 * Commit staging images to production and return production URLs
 */
async function commitOrderNotesImages(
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

  // Use orders folder structure: orders/merchant-{id}/notes/
  const ordersFolder = `orders/merchant-${merchantId}/notes/`;

  const commitResult = await commitStagingFiles(stagingKeys, ordersFolder);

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
 * POST /api/orders
 * Create a new order using simplified database API
 * Supports both JSON and FormData formats (similar to product creation)
 * 
 * Authorization: All roles with 'orders.create' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const POST = withPermissions(['orders.create'])(async (request, { user, userScope }) => {
  console.log(`🔍 POST /api/orders - User: ${user.email} (${user.role})`);
  console.log(`🔍 POST /api/orders - UserScope:`, userScope);
  
  try {
    // Check if request is FormData or JSON
    const contentType = request.headers.get('content-type') || '';
    const isFormData = contentType.includes('multipart/form-data');
    
    let body: any;
    
    if (isFormData) {
      // Parse multipart form data
      console.log('🔍 Processing multipart form data with image uploads');
      const formData = await request.formData();
      
      // Extract JSON data from 'data' field
      const jsonDataStr = formData.get('data') as string;
      if (!jsonDataStr) {
        return NextResponse.json(
          ResponseBuilder.error('MISSING_ORDER_DATA'),
          { status: 400 }
        );
      }
      
      try {
        body = JSON.parse(jsonDataStr);
      } catch (parseError) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_JSON_DATA'),
          { status: 400 }
        );
      }
      
      // Get merchantId for image uploads
      const userMerchantId = userScope.merchantId;
      if (!userMerchantId && user.role !== USER_ROLE.ADMIN) {
        return NextResponse.json(
          ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
          { status: 400 }
        );
      }
      
      // Upload and process notesImages
      const notesImageFiles = formData.getAll('notesImages') as File[];
      if (exceedsNoteImageLimit(notesImageFiles.length)) {
        return NextResponse.json(ResponseBuilder.error('IMAGE_VALIDATION_FAILED'), { status: 400 });
      }
      if (notesImageFiles.length > 0) {
        try {
          const uploadResult = await uploadOrderNotesImages(notesImageFiles, userMerchantId || 0);
          const productionUrls = await commitOrderNotesImages(
            uploadResult.urls,
            uploadResult.stagingKeys,
            userMerchantId || 0
          );
          body.notesImages = productionUrls;
        } catch (error: any) {
          console.error('❌ Error uploading notesImages:', error);
          return NextResponse.json(
            ResponseBuilder.error('NOTES_IMAGES_UPLOAD_FAILED'),
            { status: 500 }
          );
        }
      }
      
      // Upload and process pickupNotesImages
      const pickupNotesImageFiles = formData.getAll('pickupNotesImages') as File[];
      if (exceedsNoteImageLimit(pickupNotesImageFiles.length)) {
        return NextResponse.json(ResponseBuilder.error('IMAGE_VALIDATION_FAILED'), { status: 400 });
      }
      if (pickupNotesImageFiles.length > 0) {
        try {
          const uploadResult = await uploadOrderNotesImages(pickupNotesImageFiles, userMerchantId || 0);
          const productionUrls = await commitOrderNotesImages(
            uploadResult.urls,
            uploadResult.stagingKeys,
            userMerchantId || 0
          );
          body.pickupNotesImages = productionUrls;
        } catch (error: any) {
          console.error('❌ Error uploading pickupNotesImages:', error);
          return NextResponse.json(
            ResponseBuilder.error('PICKUP_NOTES_IMAGES_UPLOAD_FAILED'),
            { status: 500 }
          );
        }
      }
      
      // Upload and process returnNotesImages
      const returnNotesImageFiles = formData.getAll('returnNotesImages') as File[];
      if (exceedsNoteImageLimit(returnNotesImageFiles.length)) {
        return NextResponse.json(ResponseBuilder.error('IMAGE_VALIDATION_FAILED'), { status: 400 });
      }
      if (returnNotesImageFiles.length > 0) {
        try {
          const uploadResult = await uploadOrderNotesImages(returnNotesImageFiles, userMerchantId || 0);
          const productionUrls = await commitOrderNotesImages(
            uploadResult.urls,
            uploadResult.stagingKeys,
            userMerchantId || 0
          );
          body.returnNotesImages = productionUrls;
        } catch (error: any) {
          console.error('❌ Error uploading returnNotesImages:', error);
          return NextResponse.json(
            ResponseBuilder.error('RETURN_NOTES_IMAGES_UPLOAD_FAILED'),
            { status: 500 }
          );
        }
      }
      
      // Upload and process damageNotesImages
      const damageNotesImageFiles = formData.getAll('damageNotesImages') as File[];
      if (exceedsNoteImageLimit(damageNotesImageFiles.length)) {
        return NextResponse.json(ResponseBuilder.error('IMAGE_VALIDATION_FAILED'), { status: 400 });
      }
      if (damageNotesImageFiles.length > 0) {
        try {
          const uploadResult = await uploadOrderNotesImages(damageNotesImageFiles, userMerchantId || 0);
          const productionUrls = await commitOrderNotesImages(
            uploadResult.urls,
            uploadResult.stagingKeys,
            userMerchantId || 0
          );
          body.damageNotesImages = productionUrls;
        } catch (error: any) {
          console.error('❌ Error uploading damageNotesImages:', error);
          return NextResponse.json(
            ResponseBuilder.error('DAMAGE_NOTES_IMAGES_UPLOAD_FAILED'),
            { status: 500 }
          );
        }
      }
      
      console.log('🔍 POST /api/orders - Processed FormData with images');
    } else {
      // Parse JSON request body (backward compatibility)
      body = await request.json();
      if (bodyExceedsNoteImageLimit(body)) {
        return NextResponse.json(ResponseBuilder.error('IMAGE_VALIDATION_FAILED'), { status: 400 });
      }
    }
    
    // ✅ Auto-fill outletId from userScope if not provided
    if (!body.outletId && userScope.outletId) {
      console.log(`✅ Auto-filling outletId from userScope: ${userScope.outletId}`);
      body.outletId = userScope.outletId;
    }

    // A MERCHANT login has no outlet; iOS and Android send no outletId (#398).
    // Use the merchant's default outlet, else its only active outlet.
    if (!body.outletId && user.role === USER_ROLE.MERCHANT) {
      const defaultOutlet = await db.outlets.findDefaultForMerchant(userScope.merchantId);
      if (!defaultOutlet) {
        return NextResponse.json(
          ResponseBuilder.error('OUTLET_REQUIRED'),
          { status: 400 }
        );
      }
      body.outletId = defaultOutlet.id;
    }

    const parsed = orderCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        ResponseBuilder.validationError(parsed.error.flatten()),
        { status: 400 }
      );
    }
    // #577: the Android cart before #413 sends `R T23:59:00Z` (= R+1 in Vietnam): store the chosen days
    {
      const days = normalizeLegacyPlanDays(parsed.data);
      if (days.legacy) {
        parsed.data.pickupPlanAt = days.pickupPlanAt as string | undefined;
        parsed.data.returnPlanAt = days.returnPlanAt as string | undefined;
      }
    }

    // ✅ Validate outletId based on user role
    if (isOutletRole(user.role)) {
      // Outlet users can only create orders for their assigned outlet
      if (parsed.data.outletId !== userScope.outletId) {
        console.log('❌ Outlet user trying to create order for different outlet:', {
          requestedOutletId: parsed.data.outletId,
          userOutletId: userScope.outletId
        });
        return NextResponse.json(
          ResponseBuilder.error('CANNOT_CREATE_ORDER_FOR_OTHER_OUTLET'),
          { status: 403 }
        );
      }
    } else if (user.role === USER_ROLE.MERCHANT) {
      // Merchant users can create orders for any outlet of their merchant
      // Validation will happen when we check outlet.merchantId
    }
    // ADMIN users can create orders for any outlet (no restriction)

    // Get outlet and merchant to check association and plan limits
    const outlet = await db.outlets.findById(parsed.data.outletId);
    if (!outlet) {
      return NextResponse.json(
        ResponseBuilder.error('OUTLET_NOT_FOUND'),
        { status: 404 }
      );
    }

    // ✅ Validate merchant association for non-admin users
    if (user.role !== USER_ROLE.ADMIN) {
      if (outlet.merchantId !== userScope.merchantId) {
        console.log('❌ User trying to create order for outlet from different merchant:', {
          outletMerchantId: outlet.merchantId,
          userMerchantId: userScope.merchantId
        });
        return NextResponse.json(
          ResponseBuilder.error('CANNOT_CREATE_ORDER_FOR_OTHER_MERCHANT'),
          { status: 403 }
        );
      }
    }

    // Get merchant for pricing configuration
    const merchant = await db.merchants.findById(outlet.merchantId);
    if (!merchant) {
      return NextResponse.json(
        ResponseBuilder.error('MERCHANT_NOT_FOUND'),
        { status: 404 }
      );
    }

    // #1684: no rental for a day before today (Vietnam day). #1767: for every client, with or without the `no-past-orders`
    // capability (installed apps, direct calls). #1698: a shop that turned on "Cho chọn ngày quá khứ" is never refused; its
    // setting is read only when the order would otherwise be refused.
    if (rejectsPastPickup(parsed.data.orderType, parsed.data.pickupPlanAt)) {
      const settingsRow = await db.prisma.merchant.findUnique({ where: { id: outlet.merchantId }, select: { settings: true } });
      if (!readOrderSettings(settingsRow?.settings).allowPastDates) {
        return NextResponse.json(ResponseBuilder.error('PICKUP_DATE_IN_PAST'), { status: 400 });
      }
    }

    // Check plan limits before creating order (ADMIN bypass)
    const planLimitError = await checkPlanLimitIfNeeded(user, outlet.merchantId, 'orders');
    if (planLimitError) return planLimitError;

    // ✅ Validate customerId exists and belongs to the same merchant
    if (parsed.data.customerId) {
      const customer = await db.customers.findById(parsed.data.customerId);
      if (!customer) {
        return NextResponse.json(
          ResponseBuilder.error('CUSTOMER_NOT_FOUND'),
          { status: 404 }
        );
      }
      // The customer belongs to the merchant of the outlet, for every role (#789: an admin was skipped)
      if (customer.merchantId !== outlet.merchantId) {
        return NextResponse.json(
          ResponseBuilder.error('CUSTOMER_NOT_FOUND'), // Don't reveal customer exists for another merchant
          { status: 404 }
        );
      }
    }

    // The products of the order belong to the merchant of the outlet too (#789: never checked)
    const refsCheck = await checkOrderRefsInMerchant({
      merchantId: outlet.merchantId,
      productIds: parsed.data.orderItems?.map((item) => item.productId),
    });
    if (!refsCheck.ok) {
      return NextResponse.json(ResponseBuilder.error(refsCheck.code), { status: 404 });
    }

    // Generate order number: 6-digit random number (e.g., 123456, 789012)
    // Use atomic transaction to ensure uniqueness
    const orderNumberResult = await db.prisma.$transaction(async (tx: any) => {
      const maxRetries = 10;
      
      // Generate random 6-digit number (100000 to 999999)
      const generateRandom6Digits = (): string => {
        return Math.floor(100000 + Math.random() * 900000).toString();
      };

      for (let attempt = 0; attempt < maxRetries; attempt++) {
        const orderNumber = generateRandom6Digits();

        // Check for uniqueness
      const existingOrder = await tx.order.findUnique({
        where: { orderNumber },
        select: { id: true }
      });

        if (!existingOrder) {
          return orderNumber;
        }
      }

      throw new Error('Failed to generate unique 6-digit random order number after maximum retries');
    });
    
    const orderNumber = orderNumberResult;

    // Determine initial status based on order type
    // SALE orders start as COMPLETED (immediate purchase)
    // RENT orders start as RESERVED (scheduled rental)
    const initialStatus = parsed.data.orderType === ORDER_TYPE.SALE ? ORDER_STATUS.COMPLETED : ORDER_STATUS.RESERVED;

    // Determine rentalDuration: prefer client-sent value, fallback to server calculation
    // This ensures mobile manual override is respected (Req 2.4, 6.4)
    let rentalDuration: number | null = parsed.data.rentalDuration ?? null;
    let rentalDurationUnit: string | null = parsed.data.rentalDurationUnit ?? null;

    // Get dominant pricing type from first product (for server-side fallback calculation)
    let dominantPricingType: PricingType = 'FIXED';
    if (parsed.data.orderItems && parsed.data.orderItems.length > 0) {
      const firstProductId = parsed.data.orderItems[0].productId;
      const firstProduct = await db.products.findById(firstProductId) as any;
      if (firstProduct?.pricingType) {
        dominantPricingType = firstProduct.pricingType as PricingType;
      }
    }

    // If client didn't send rentalDuration, calculate from dates
    if (rentalDuration == null && parsed.data.pickupPlanAt && parsed.data.returnPlanAt) {
      const pickup = new Date(parsed.data.pickupPlanAt);
      const returnDate = new Date(parsed.data.returnPlanAt);

      if (dominantPricingType === 'HOURLY') {
        const diffTime = returnDate.getTime() - pickup.getTime();
        rentalDuration = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60)));
        console.log('🔍 Calculated rental duration:', rentalDuration, 'hours');
      } else if (dominantPricingType === 'DAILY') {
        // Pickup and return day both count (#351), same as iOS and Android
        rentalDuration = countRentalDays(pickup, returnDate);
        console.log('🔍 Calculated rental duration:', rentalDuration, 'days');
      } else {
        rentalDuration = 1;
        console.log('🔍 FIXED pricing: rental duration = 1 rental');
      }
    }

    // Resolve rentalDurationUnit if not sent by client
    if (!rentalDurationUnit) {
      rentalDurationUnit = dominantPricingType === 'DAILY' ? 'day' : dominantPricingType === 'HOURLY' ? 'hour' : null;
    }

    // #1189 day-block pricing: a client without the `block-pricing` capability (every installed app) gets its BLOCK
    // lines priced by the server; a client with it is checked against the same function.
    const clientKnowsBlock = hasCapability(request, 'block-pricing');
    const blockErrors: string[] = [];
    let blockRepriced = false;
    let oldAppsModePromise: Promise<'recompute' | 'block'> | null = null;
    const loadOldAppsMode = () =>
      (oldAppsModePromise ??= db.prisma.merchant
        .findUnique({ where: { id: outlet.merchantId }, select: { settings: true } })
        .then((row: { settings?: unknown } | null) => readOldAppsMode(row?.settings)));

    // Process order items - use pricing from request (frontend calculated)
    const orderItemsData = await Promise.all(parsed.data.orderItems?.map(async item => {
          // Get product details for snapshot
          const product = await db.products.findById(item.productId) as any;
          if (!product) {
            throw new Error(`Product with ID ${item.productId} not found`);
          }

          // ✅ ALWAYS USE PRICING FROM REQUEST (frontend calculated)
          // Backend trusts frontend pricing - no recalculation
          const finalUnitPrice = item.unitPrice;
          const finalTotalPrice = item.totalPrice || (item.quantity * item.unitPrice);
          // Deposit from request is per unit (frontend calculates total)
          const finalDeposit = (item.deposit || 0) / (item.quantity || 1);
          
          console.log(`✅ Using pricing from request for product ${item.productId}:`, {
            unitPrice: finalUnitPrice,
            totalPrice: finalTotalPrice,
            deposit: finalDeposit,
            notes: item.notes
          });

          // Resolve pricing mode for this line:
          // Source of truth for the order is pricingType (+ snapshot prices).
          // pricingOptionId is optional catalog linkage — only persist when the
          // option still exists on this product (stale cart IDs must not fail create).
          const requestedOptionId = (item as any).pricingOptionId ?? null;
          const productOptions = Array.isArray(product.pricingOptions)
            ? product.pricingOptions
            : [];
          const requestedExists =
            requestedOptionId != null &&
            productOptions.some((option: { id?: number }) => option.id === requestedOptionId);

          const selectedOption = resolveSelectedOption(
            product as Product,
            requestedExists ? requestedOptionId : null
          );
          const optionType = (
            (requestedExists ? selectedOption?.type : null) ||
            item.pricingType ||
            selectedOption?.type ||
            PricingResolver.resolvePricingType(product as Product, merchant as any)
          ) as PricingType;

          // Determine rentalDays: prefer client-sent value (item.rentDays), then calculate from dates
          // This ensures mobile manual override of rental days is respected (Req 2.4, 6.4)
          let rentalDays: number | null = null;
          if (optionType === 'FIXED') {
            rentalDays = 1;
          } else if (item.rentDays && item.rentDays >= 1) {
            // Trust client-sent rentDays (mobile staff may have manually entered)
            rentalDays = item.rentDays;
          } else if (parsed.data.pickupPlanAt && parsed.data.returnPlanAt) {
            const pickup = new Date(parsed.data.pickupPlanAt);
            const returnDate = new Date(parsed.data.returnPlanAt);
            const { duration } = calculateDurationInUnit(pickup, returnDate, optionType);
            rentalDays = Math.max(1, duration);
          } else {
            rentalDays = rentalDuration || 1;
          }

          // Persist FK only for a real ProductPricingOption on this product.
          // Prefer the client-selected id when valid; otherwise the active option
          // matching optionType (if any). Never write a stale id.
          let pricingOptionId: number | null = null;
          if (requestedExists) {
            pricingOptionId = requestedOptionId;
          } else {
            const matchingOption = productOptions.find(
              (option: { id?: number; type?: string; isActive?: boolean }) =>
                option.id != null &&
                option.type === optionType &&
                option.isActive !== false
            );
            pricingOptionId = matchingOption?.id ?? null;
          }

          // #1189: price a day-block line (RENT only) from the table and the Vietnam civil days
          let lineUnitPrice = finalUnitPrice;
          let lineTotalPrice = finalTotalPrice;
          let lineType = optionType;
          let pricingSnapshot: BlockSnapshot | undefined;
          if (parsed.data.orderType === ORDER_TYPE.RENT) {
            const blockOption = findBlockOption(product, { pricingOptionId: item.pricingOptionId, pricingType: item.pricingType }, { clientKnowsBlock });
            const table = tableOf(blockOption);
            if (blockOption && table) {
              if (!clientKnowsBlock && (await loadOldAppsMode()) === 'block') {
                blockErrors.push('PRICING_TYPE_REQUIRES_UPDATE');
              } else {
                const currency = (merchant as { currency?: string }).currency;
                const priced = priceBlockLine({
                  table,
                  optionId: blockOption.id ?? null,
                  days: rentalDaysFor(parsed.data.pickupPlanAt, parsed.data.returnPlanAt, (merchant as { timezone?: string }).timezone, item.rentDays),
                  quantity: item.quantity,
                  currency,
                });
                lineType = 'BLOCK' as PricingType;
                rentalDays = priced.rentalDays;
                if (blockOption.id != null) pricingOptionId = blockOption.id;
                if (clientKnowsBlock) {
                  if (!item.priceOverridden && !sameLinePrice(finalTotalPrice, priced.totalPrice, currency)) {
                    blockErrors.push('BLOCK_PRICE_MISMATCH');
                  }
                  pricingSnapshot = { ...priced.snapshot, ...(item.priceOverridden ? { overridden: true } : {}) };
                } else {
                  lineUnitPrice = priced.unitPrice;
                  lineTotalPrice = priced.totalPrice;
                  pricingSnapshot = priced.snapshot;
                  blockRepriced = true;
                }
              }
            }
          }

          // Snapshot product info + selected option to preserve them even if changed later
          return {
            productId: product.id, // Use database ID from product object (not item.productId which might be publicId)
            // Snapshot fields
            productName: product.name || null,
            productBarcode: product.barcode || null,
            productImages: product.images || null,
            // Order item fields - use pricing from request if provided
            quantity: item.quantity,
            unitPrice: lineUnitPrice,
            totalPrice: lineTotalPrice,
            deposit: finalDeposit, // Deposit per unit
            notes: item.notes || null, // ✅ Preserve notes from request (can be null or empty string)
            rentalDays: rentalDays,
            pricingType: lineType,
            pricingOptionId,
            ...(pricingSnapshot ? { pricingSnapshot } : {}),
          };
    }) || []);

    if (blockErrors.length > 0) {
      return NextResponse.json(blockPricingErrorResponse(blockErrors[0]), { status: 400 });
    }

    // Use depositAmount from request (frontend calculates it from items); a SALE holds no deposit (#361)
    const deposits = resolveOrderDeposits(
      parsed.data.orderType,
      parsed.data.depositAmount,
      parsed.data.securityDeposit
    );

    // #1070: a discount above the lines is stored clamped to them (old apps send it unclamped), never rejected
    const discount = clampOrderDiscount(parsed.data, sumLineTotals(orderItemsData));

    // #1199 staged deposits. Only a client that declared `installments` and sent `paymentPlan` (or `depositPlan`)
    // can create a plan order, and only a STAGED shop makes one; every other create is exactly as before.
    const clientKnowsInstallments = hasCapability(request, 'installments');
    // `db.merchants.findById` does not select `settings`: read the shop's deposit mode with a query that does (#1138)
    // (only a client with `installments` reads the stages, so an installed app costs no extra query)
    const shopContext = clientKnowsInstallments ? await loadShop(prisma, outlet.merchantId) : shopFromMerchant(merchant as any);
    let newDepositPlan: ReturnType<typeof planForNewOrder> = null;
    let collectFirstNow: { method: string; reference: string; amount: number } | null = null;
    const planBody = (body as any)?.paymentPlan ?? ((body as any)?.depositPlan ? { items: (body as any).depositPlan.items } : undefined);
    if (clientKnowsInstallments && planBody && typeof planBody === 'object') {
      const planInput = z
        .object({
          templateId: z.string().max(40).optional().nullable(),
          items: z.array(depositPlanItemInputSchema).min(1).max(3).optional(),
          collectFirstNow: z
            .object({ method: z.enum(['CASH', 'TRANSFER', 'CHECK', 'MANUAL']), reference: z.string().trim().min(8).max(100) })
            .optional(),
        })
        .safeParse(planBody);
      if (!planInput.success) {
        return NextResponse.json(ResponseBuilder.validationError(planInput.error.flatten()), { status: 400 });
      }
      newDepositPlan = planForNewOrder({
        shop: shopContext,
        orderType: parsed.data.orderType,
        capable: true,
        canEditItems: !isStaffLikeRole(user.role),
        input: planInput.data,
      });
      if (newDepositPlan) {
        if ((parsed.data as any).loyaltyRedeem?.points) {
          return NextResponse.json(ResponseBuilder.error('INSTALLMENT_LOYALTY_UNSUPPORTED'), { status: 400 });
        }
        if (!depositPlanSchema.safeParse(newDepositPlan).success) {
          return NextResponse.json(ResponseBuilder.error('INSTALLMENT_EXCEEDS_TOTAL'), { status: 400 });
        }
        const draft = {
          totalAmount: parsed.data.totalAmount,
          depositPlan: newDepositPlan,
          createdAt: new Date(),
          pickupPlanAt: parsed.data.pickupPlanAt ? new Date(parsed.data.pickupPlanAt) : null,
          returnPlanAt: parsed.data.returnPlanAt ? new Date(parsed.data.returnPlanAt) : null,
          payments: [],
        };
        if (planOverflow(draft, shopContext) > 0) {
          return NextResponse.json(ResponseBuilder.error('INSTALLMENT_EXCEEDS_TOTAL'), { status: 400 });
        }
        const first = planInput.data.collectFirstNow;
        const firstStage = effectivePlan(draft, shopContext)[0];
        if (first && firstStage && !firstStage.isRest && firstStage.amount > 0) {
          collectFirstNow = { method: first.method, reference: first.reference, amount: firstStage.plannedAmount };
        }
      }
    }
    // #1189: the server repriced a day-block line for an old app: the total comes from the lines, not from the app
    // (it holds the day-1 price). Everything else keeps the app's total, as before.
    let totalAmount = parsed.data.totalAmount;
    if (blockRepriced) {
      const repriced = totalAfterReprice({
        lineTotals: orderItemsData.map((line: { totalPrice: number }) => line.totalPrice),
        discountType: parsed.data.discountType,
        discountValue: discount.discountValue,
        discountAmount: discount.discountAmount,
        currency: (merchant as { currency?: string }).currency,
      });
      totalAmount = repriced.totalAmount;
      if (discount.discountValue !== undefined || discount.discountAmount !== undefined) {
        discount.discountAmount = repriced.discountAmount;
      }
    }

    // Create order with proper relations (Order does NOT have direct merchant relation)
    const orderData = {
      orderNumber,
      outlet: { connect: { id: parsed.data.outletId } },
      customer: parsed.data.customerId ? { connect: { id: parsed.data.customerId } } : undefined,
      createdBy: { connect: { id: user.id } },
      orderType: parsed.data.orderType,
      status: initialStatus,
      totalAmount,
      // #1199: a plan order starts with nothing collected; the server keeps depositAmount from the stage payments
      depositAmount: newDepositPlan ? 0 : deposits.depositAmount,
      ...(newDepositPlan ? { depositPlan: newDepositPlan as any } : {}),
      securityDeposit: deposits.securityDeposit,
      damageFee: parsed.data.damageFee || 0,
      lateFee: parsed.data.lateFee || 0,
      discountType: parsed.data.discountType,
      discountValue: discount.discountValue || 0,
      discountAmount: discount.discountAmount || 0,
      pickupPlanAt: parsed.data.pickupPlanAt ? new Date(parsed.data.pickupPlanAt) : null,
      returnPlanAt: parsed.data.returnPlanAt ? new Date(parsed.data.returnPlanAt) : null,
      rentalDuration: rentalDuration,
      rentalDurationUnit: rentalDurationUnit,
      isReadyToDeliver: parsed.data.isReadyToDeliver || false,
      collateralType: parsed.data.collateralType,
      collateralDetails: parsed.data.collateralDetails,
      notes: parsed.data.notes,
      notesImages: (parsed.data.notesImages as string[] | undefined) || null, // Array of image URLs for notes
      pickupNotes: parsed.data.pickupNotes,
      pickupNotesImages: (parsed.data.pickupNotesImages as string[] | undefined) || null, // Array of image URLs for pickup notes
      returnNotes: parsed.data.returnNotes,
      returnNotesImages: (parsed.data.returnNotesImages as string[] | undefined) || null, // Array of image URLs for return notes
      damageNotes: parsed.data.damageNotes,
      damageNotesImages: (parsed.data.damageNotesImages as string[] | undefined) || null, // Array of image URLs for damage notes
      // Add order items with pricing calculation
      orderItems: {
        create: orderItemsData
      }
    };

    console.log('🔍 Creating order with data:', orderData);

    // #341: one Save / Confirm = one order. A second in-flight or retried create (same optional
    // Idempotency-Key, or for installed apps an identical order within 60 s) returns the existing
    // order instead of inserting; `isReplay` then skips the create side effects below.
    const createGuard = {
      outletId: parsed.data.outletId,
      customerId: parsed.data.customerId ?? null,
      createdById: user.id,
      orderType: parsed.data.orderType,
      totalAmount, // #341 guard compares the stored (server computed) total
      pickupPlanAt: orderData.pickupPlanAt,
      returnPlanAt: orderData.returnPlanAt,
      items: orderItemsData.map((item: { productId: number; quantity: number }) => ({
        productId: item.productId,
        quantity: item.quantity
      })),
      idempotencyKey: request.headers.get('idempotency-key')
    };

    // #518: a shop with "Cho tạo đơn khi trùng lịch" OFF refuses a rental that would exceed outlet stock on
    // some VN civil day. Default ON (or missing column) runs no extra query. The check runs inside the create
    // transaction after the #341 replay lookup, so a retried create still returns its order.
    // #1124 confirming an online booking request: same shop, still PENDING and not expired. Marked CONFIRMED in the
    // create transaction (afterInsert); a request closed in between throws there and rolls the order back.
    const bookingRequestId = (parsed.data as { bookingRequestId?: number }).bookingRequestId;
    if (bookingRequestId) {
      // Confirming a request is its own permission (#1124): Nhân viên kho can create orders but not confirm requests
      if (!(await hasPermission(user as Parameters<typeof hasPermission>[0], 'bookings.manage'))) {
        return NextResponse.json(ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'), { status: 403 });
      }
      const booking = await db.prisma.bookingRequest.findUnique({ where: { id: bookingRequestId } });
      if (!booking || booking.merchantId !== outlet.merchantId) {
        return NextResponse.json(ResponseBuilder.error('BOOKING_REQUEST_NOT_FOUND'), { status: 404 });
      }
      if (booking.orderId || effectiveBookingStatus(booking) !== 'PENDING') {
        return NextResponse.json(ResponseBuilder.error('BOOKING_REQUEST_CLOSED'), { status: 409 });
      }
    }
    const confirmBooking = bookingRequestId
      ? async (tx: unknown, created: { id: number }) => {
          const now = new Date();
          const marked = await (tx as Prisma.TransactionClient).bookingRequest.updateMany({
            where: { id: bookingRequestId, status: 'PENDING', orderId: null, expiresAt: { gt: now } },
            data: {
              status: 'CONFIRMED',
              orderId: created.id,
              customerId: parsed.data.customerId ?? null,
              decidedById: user.id,
              decidedAt: now,
            },
          });
          if (marked.count === 0) throw new BookingRequestClosedError();
        }
      : undefined;

    // #1199: "collect stage 1 now" runs in the create transaction, like confirming a booking: a replay or a failure
    // in between leaves neither a duplicate Payment nor an order without its first stage.
    const collectFirstStage = collectFirstNow
      ? async (tx: unknown, created: { id: number }) => {
          const client = tx as Prisma.TransactionClient;
          const payment = await recordInstallmentPayment(client, {
            orderId: created.id,
            merchantId: outlet.merchantId,
            stage: { key: 'i1', plannedAmount: collectFirstNow!.amount },
            amount: collectFirstNow!.amount,
            currency: shopContext.currency,
            method: collectFirstNow!.method,
            reference: collectFirstNow!.reference,
            userId: user.id,
            source: 'CREATE_ORDER',
          });
          const deposit = await recomputeDepositFromPayments(client, created.id);
          Object.assign(created, { depositAmount: deposit ?? collectFirstNow!.amount, payments: [payment] });
        }
      : undefined;
    const afterInsertHook =
      confirmBooking || collectFirstStage
        ? async (tx: unknown, created: { id: number }) => {
            if (confirmBooking) await confirmBooking(tx, created);
            if (collectFirstStage) await collectFirstStage(tx, created);
          }
        : undefined;

    const checkSchedule =
      parsed.data.orderType === ORDER_TYPE.RENT &&
      (merchant as { allowOverlappingOrders?: boolean }).allowOverlappingOrders === false &&
      Boolean(orderData.pickupPlanAt && orderData.returnPlanAt);
    const requestItems = () =>
      orderItemsData.map((item: { productId: number; quantity: number; productName?: string | null }) => ({
        productId: item.productId,
        quantity: item.quantity,
        productName: item.productName ?? null
      }));
    // #1856: a sale may only take the units rentals already on the books do not need. Every shop (the #518 setting is
    // about rentals); inside the create transaction, after the #341 replay lookup, like the rental check.
    const beforeInsert = checkSchedule
      ? async (tx: unknown) => {
          const conflicts = await loadScheduleConflicts(tx as ScheduleDbClient, {
            outletId: parsed.data.outletId,
            pickupPlanAt: orderData.pickupPlanAt,
            returnPlanAt: orderData.returnPlanAt,
            items: requestItems()
          });
          return conflicts.length > 0 ? conflicts : null;
        }
      : parsed.data.orderType === ORDER_TYPE.SALE
        ? async (tx: unknown) => {
            const { conflicts } = await loadSaleReservation(tx as ScheduleDbClient, {
              outletId: parsed.data.outletId,
              items: requestItems()
            });
            return conflicts.length > 0 ? conflicts : null;
          }
        : undefined;
    let createResult: Awaited<ReturnType<typeof db.orders.createOnce>>;
    try {
      createResult =
        beforeInsert || afterInsertHook
          ? await db.orders.createOnce(createGuard, orderData, {
              ...(afterInsertHook ? { afterInsert: afterInsertHook } : {}),
              ...(beforeInsert ? { beforeInsert } : {})
            })
          : await db.orders.createOnce(createGuard, orderData);
    } catch (error) {
      if (error instanceof BookingRequestClosedError) {
        return NextResponse.json(ResponseBuilder.error('BOOKING_REQUEST_CLOSED'), { status: 409 });
      }
      throw error;
    }
    if (createResult.blocked) {
      return NextResponse.json(
        scheduleConflictBody(ResponseBuilder.error(ORDER_SCHEDULE_CONFLICT), createResult.blocked as ScheduleConflict[]),
        { status: SCHEDULE_CONFLICT_STATUS }
      );
    }
    const { order, replay: isReplay } = createResult;
    if (isReplay) {
      console.warn('⚠️ Duplicate order create, returning existing order:', order.orderNumber);
    }

    let loyaltyOrder = order;
    // Resolve the loyalty feature flag AT MOST ONCE per request (INV-7), and only when
    // there is an actual loyalty intent: an explicit redeem, or a SALE order with a customer
    // (SALE earns immediately). No customer / no intent -> zero loyalty query.
    const wantsRedeem = Boolean(parsed.data.customerId && parsed.data.loyaltyRedeem?.points);
    const wantsSaleEarn = Boolean(
      parsed.data.customerId && order.orderType === ORDER_TYPE.SALE
    );
    if (!isReplay && (wantsRedeem || wantsSaleEarn)) {
      const hasLoyalty = await merchantHasLoyaltyFeature(outlet.merchantId);
      if (hasLoyalty && wantsRedeem) {
        // Redeem is FAIL-CLOSED (INV-6): a redeem failure must not leave a mispriced order.
        try {
          loyaltyOrder = await handleLoyaltyOnOrderCreate(
            order,
            parsed.data.loyaltyRedeem,
            { id: user.id },
            outlet.merchantId
          );
        } catch (loyaltyError) {
          console.error('❌ Loyalty processing failed, rolling back order:', loyaltyError);
          await db.orders.delete(order.id).catch(() => undefined);
          throw loyaltyError;
        }
      } else if (hasLoyalty && wantsSaleEarn) {
        // Earn is FAIL-OPEN (INV-6): order stays created even if earn fails.
        try {
          loyaltyOrder = await handleLoyaltyOnOrderCreate(
            order,
            undefined,
            { id: user.id },
            outlet.merchantId
          );
        } catch (loyaltyEarnError) {
          console.error('⚠️ Loyalty earn failed (order still created):', loyaltyEarnError);
        }
      }
    }

    if (!isReplay) await safeAudit('create', () => createAuditHelper(prisma).logCreate({
      entityType: 'Order',
      entityId: String(loyaltyOrder.id),
      entityName: loyaltyOrder.orderNumber || String(loyaltyOrder.id),
      // #519: full snapshot (dates, totals, deposits, items) so the change history can diff later rows
      newValues: { ...buildOrderAuditSnapshot(loyaltyOrder), outletId: loyaltyOrder.outletId },
      description: `Order created: ${loyaltyOrder.orderNumber || loyaltyOrder.id}`,
      context: buildAuditContext(request, user, userScope)
    }));
    console.log('✅ Order created successfully:', loyaltyOrder);

    // #1341 "Hiện ở chi nhánh": an old app has no tick and sees every product, so a product it puts on an order is listed
    // at the branch of the order (one updateMany). An app / the web that sends `branch-listing` is not touched: a draft
    // cart holding a product the owner unticked still creates its order and does not undo the untick. Best effort.
    if (!isReplay && isOldListingClient(request) && loyaltyOrder.outletId && loyaltyOrder.orderItems?.length) {
      try {
        const productIds = Array.from(
          new Set(loyaltyOrder.orderItems.map((item) => item.productId || 0).filter((id) => id > 0))
        );
        if (productIds.length > 0) {
          await prisma.outletStock.updateMany({
            where: { outletId: loyaltyOrder.outletId, productId: { in: productIds }, isListed: false },
            data: { isListed: true },
          });
        }
      } catch (error) {
        console.error('❌ Error listing the products of a new order at its branch:', error);
      }
    }

    // Update outlet stock if order is SALE with COMPLETED status or RENT with RESERVED/PICKUPED status
    if (!isReplay && loyaltyOrder.orderItems && loyaltyOrder.orderItems.length > 0) {
      try {
        // Import the function from product module (same pattern as updateOrder in order.ts)
        // Use dynamic import - order.ts uses './product' from same package
        // From API route, we need to use absolute path from workspace root
        const { updateOutletStockForOrder } = await import('@rentalshop/database');
        
        if (updateOutletStockForOrder) {
          // For SALE orders with COMPLETED status: decrease stock permanently
          // For RENT orders with RESERVED/PICKUPED status: update renting/available
          const shouldUpdateStock = 
            (loyaltyOrder.orderType === ORDER_TYPE.SALE && loyaltyOrder.status === ORDER_STATUS.COMPLETED) ||
            (loyaltyOrder.orderType === ORDER_TYPE.RENT && (loyaltyOrder.status === ORDER_STATUS.RESERVED || loyaltyOrder.status === ORDER_STATUS.PICKUPED));
          
          if (shouldUpdateStock) {
            await updateOutletStockForOrder(
              loyaltyOrder.id,
              null, // oldStatus (null for new orders)
              loyaltyOrder.status,
              loyaltyOrder.orderType as 'RENT' | 'SALE',
              loyaltyOrder.outletId,
              loyaltyOrder.orderItems.map(item => ({
                productId: item.productId || 0,
                quantity: item.quantity,
              })).filter(item => item.productId > 0)
            );
            console.log('✅ Outlet stock updated successfully for new order');
          }
        } else {
          console.warn('⚠️ updateOutletStockForOrder function not found in product module');
        }
      } catch (error) {
        console.error('❌ Error updating outlet stock for new order:', error);
        // Don't throw - order creation succeeded, stock update failed
        // Log error for manual review
      }
    }

    // #1200: a deposit stage (notes INSTALLMENT) is not counted for clients without the `installments` capability
    const countedPayments = (loyaltyOrder.payments || []).filter(
      (payment) => hasCapability(request, 'installments') || !isInstallmentPayment(payment)
    );

    // Flatten order response (consistent with order list response)
    const flattenedOrder = {
      id: loyaltyOrder.id,
      orderNumber: loyaltyOrder.orderNumber,
      orderType: loyaltyOrder.orderType,
      status: loyaltyOrder.status,
      outletId: loyaltyOrder.outletId,
      outletName: loyaltyOrder.outlet?.name || null,
      customerId: loyaltyOrder.customerId,
      customerFirstName: order.customer?.firstName || null,
      customerLastName: order.customer?.lastName || null,
      customerName: loyaltyOrder.customer ? formatFullName(loyaltyOrder.customer.firstName, loyaltyOrder.customer.lastName) : null,
      customerPhone: loyaltyOrder.customer?.phone || null,
      customerEmail: loyaltyOrder.customer?.email || null,
      merchantId: null, // Will be populated from outlet if needed
      merchantName: null, // Will be populated from outlet if needed
      createdById: loyaltyOrder.createdById,
      createdByName: loyaltyOrder.createdBy ? formatFullName(loyaltyOrder.createdBy.firstName, loyaltyOrder.createdBy.lastName) : null,
      totalAmount: loyaltyOrder.totalAmount,
      depositAmount: loyaltyOrder.depositAmount,
      securityDeposit: loyaltyOrder.securityDeposit,
      damageFee: loyaltyOrder.damageFee,
      lateFee: loyaltyOrder.lateFee,
      discountType: loyaltyOrder.discountType,
      discountValue: loyaltyOrder.discountValue,
      discountAmount: loyaltyOrder.discountAmount,
      loyaltyPointsRedeemed: loyaltyOrder.loyaltyPointsRedeemed ?? 0,
      loyaltyDiscount: loyaltyOrder.loyaltyDiscount ?? 0,
      loyaltyPointsEarned: loyaltyOrder.loyaltyPointsEarned ?? 0,
      amountDue: calculateAmountDue(
        loyaltyOrder.totalAmount,
        loyaltyOrder.loyaltyDiscount ?? 0
      ),
      pickupPlanAt: loyaltyOrder.pickupPlanAt,
      returnPlanAt: loyaltyOrder.returnPlanAt,
      pickedUpAt: loyaltyOrder.pickedUpAt,
      returnedAt: loyaltyOrder.returnedAt,
      rentalDuration: loyaltyOrder.rentalDuration,
      isReadyToDeliver: loyaltyOrder.isReadyToDeliver,
      collateralType: loyaltyOrder.collateralType,
      collateralDetails: loyaltyOrder.collateralDetails,
      notes: loyaltyOrder.notes,
      pickupNotes: loyaltyOrder.pickupNotes,
      returnNotes: loyaltyOrder.returnNotes,
      damageNotes: loyaltyOrder.damageNotes,
      createdAt: loyaltyOrder.createdAt,
      updatedAt: loyaltyOrder.updatedAt,
      // Flatten order items with product info
      orderItems: loyaltyOrder.orderItems?.map((item: any) => {
        // Priority 1: Use productImages (snapshot field saved when order was created)
        // Priority 2: Fallback to product.images (from product relation - current images)
        const snapshotImages = parseProductImages(item.productImages);
        const productImages = snapshotImages.length > 0 
          ? snapshotImages 
          : parseProductImages(item.product?.images);

        return {
          id: item.id,
          productId: item.productId,
          productName: item.productName || item.product?.name || null,
          productBarcode: item.productBarcode || item.product?.barcode || null,
          productImages: productImages,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          deposit: item.deposit,
          notes: item.notes,
          rentalDays: item.rentalDays,
          pricingType: item.pricingType,
          pricingOptionId: item.pricingOptionId,
          // #1189 (additive): only a day-block line has a snapshot; other lines keep the exact old keys
          ...(item.pricingSnapshot ? { pricingSnapshot: item.pricingSnapshot } : {})
        };
      }) || [],
      // Calculated fields
      itemCount: loyaltyOrder.orderItems?.length || 0,
      paymentCount: countedPayments.length,
      totalPaid: countedPayments.reduce((sum, payment) => sum + (payment.amount || 0), 0),
      // #1199 (additive, only for a client that declared `installments`)
      ...(clientKnowsInstallments ? installmentsView(loyaltyOrder as any, shopContext) : {}),
    };

    // Normalize date fields to UTC ISO strings using toISOString()
    const normalizedOrder = {
      ...flattenedOrder,
      createdAt: flattenedOrder.createdAt?.toISOString() || null,
      updatedAt: flattenedOrder.updatedAt?.toISOString() || null,
      pickupPlanAt: flattenedOrder.pickupPlanAt?.toISOString() || null,
      returnPlanAt: flattenedOrder.returnPlanAt?.toISOString() || null,
      pickedUpAt: flattenedOrder.pickedUpAt?.toISOString() || null,
      returnedAt: flattenedOrder.returnedAt?.toISOString() || null,
    };

    // Push to outlet users (fire-and-forget — do not block response)
    if (!isReplay && loyaltyOrder.outletId) {
      const { notifyOutletOrderEvent } = await import('../../../lib/push-notifications');
      notifyOutletOrderEvent(loyaltyOrder.outletId, {
        type: 'ORDER_CREATED',
        orderId: String(loyaltyOrder.id),
        orderNumber: loyaltyOrder.orderNumber,
        status: String(loyaltyOrder.status),
        outletId: String(loyaltyOrder.outletId),
        orderType: String(loyaltyOrder.orderType),
        actorName: flattenedOrder.createdByName,
        customerName: flattenedOrder.customerName,
        totalAmount: loyaltyOrder.totalAmount,
      }, user);
    }

    return NextResponse.json({
      success: true,
      data: normalizedOrder,
      code: 'ORDER_CREATED_SUCCESS',
      message: 'Order created successfully'
    });

  } catch (error: any) {
    console.error('Error in POST /api/orders:', error);
    
    // Use unified error handling system (uses ResponseBuilder internally)
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});

/**
 * PUT /api/orders?id={id}
 * Update an order using simplified database API
 * 
 * Authorization: All roles with 'orders.update' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const PUT = withPermissions(['orders.update'])(async (request, { user, userScope }) => {
  console.log(`🔍 PUT /api/orders - User: ${user.email} (${user.role})`);
  console.log(`🔍 PUT /api/orders - UserScope:`, userScope);
  
  try {
    // Extract id from query params first
    const { searchParams } = new URL(request.url);
    const id = parseInt(searchParams.get('id') || '0');

    if (!id) {
      return NextResponse.json(
        ResponseBuilder.error('ORDER_ID_REQUIRED'),
        { status: 400 }
      );
    }

    const body = await request.json();
    
    // ✅ Auto-fill outletId for outlet users only. A MERCHANT login carries the default outlet;
    // filling it would move an order at another branch there (#851). Apps send only {status}.
    if (!body.outletId && userScope.outletId && isOutletRole(user.role)) {
      console.log(`✅ Auto-filling outletId from userScope: ${userScope.outletId}`);
      body.outletId = userScope.outletId;
    }
    
    // Note: orderUpdateSchema does NOT require id field (id comes from query params)
    const parsed = orderUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        ResponseBuilder.validationError(parsed.error.flatten()),
        { status: 400 }
      );
    }
    // #577: same old Android pattern on edit
    {
      const days = normalizeLegacyPlanDays(parsed.data);
      if (days.legacy) {
        parsed.data.pickupPlanAt = days.pickupPlanAt as string | undefined;
        parsed.data.returnPlanAt = days.returnPlanAt as string | undefined;
      }
    }

    if (!id) {
      return NextResponse.json(
        ResponseBuilder.error('ORDER_ID_REQUIRED'),
        { status: 400 }
      );
    }

    // Get existing order to check permissions
    const existingOrder = await db.orders.findById(id);
    if (!existingOrder) {
      return NextResponse.json(
        ResponseBuilder.error('ORDER_NOT_FOUND'),
        { status: 404 }
      );
    }

    // ✅ Validate outletId if provided in update
    if (parsed.data.outletId !== undefined) {
      const targetOutletId = parsed.data.outletId;
      
      // If updating outletId, validate based on user role
      if (targetOutletId !== existingOrder.outletId) {
        // Get target outlet to validate
        const targetOutlet = await db.outlets.findById(targetOutletId);
        if (!targetOutlet) {
          return NextResponse.json(
            ResponseBuilder.error('OUTLET_NOT_FOUND'),
            { status: 404 }
          );
        }

        // Outlet users cannot change order outlet
        if (isOutletRole(user.role)) {
          if (targetOutletId !== userScope.outletId) {
            return NextResponse.json(
              ResponseBuilder.error('CANNOT_CREATE_ORDER_FOR_OTHER_OUTLET'),
              { status: 403 }
            );
          }
        }

        // Non-admin users can only move to outlets from same merchant
        if (user.role !== USER_ROLE.ADMIN) {
          // Get existing order's outlet to check merchant
          const existingOutlet = await db.outlets.findById(existingOrder.outletId);
          if (!existingOutlet) {
            return NextResponse.json(
              ResponseBuilder.error('OUTLET_NOT_FOUND'),
              { status: 404 }
            );
          }

          if (targetOutlet.merchantId !== existingOutlet.merchantId) {
            return NextResponse.json(
              ResponseBuilder.error('CANNOT_CREATE_ORDER_FOR_OTHER_MERCHANT'),
              { status: 403 }
            );
          }

          // Verify target outlet belongs to user's merchant
          if (targetOutlet.merchantId !== userScope.merchantId) {
            return NextResponse.json(
              ResponseBuilder.error('CANNOT_CREATE_ORDER_FOR_OTHER_MERCHANT'),
              { status: 403 }
            );
          }
        }
      } else if (isOutletRole(user.role)) {
        // If not changing outletId but user is outlet-level, validate current order belongs to their outlet
        if (existingOrder.outletId !== userScope.outletId) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_UPDATE_ORDER_FROM_OTHER_OUTLET'),
            { status: 403 }
          );
        }
      }
    } else {
      // If no outletId in update, validate existing order belongs to user's scope
      if (isOutletRole(user.role)) {
        if (existingOrder.outletId !== userScope.outletId) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_UPDATE_ORDER_FROM_OTHER_OUTLET'),
            { status: 403 }
          );
        }
      } else if (user.role !== USER_ROLE.ADMIN) {
        // Non-admin users can only update orders from their merchant
        const existingOutlet = await db.outlets.findById(existingOrder.outletId);
        if (existingOutlet && existingOutlet.merchantId !== userScope.merchantId) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_UPDATE_ORDER_FROM_OTHER_MERCHANT'),
            { status: 403 }
          );
        }
      }
    }

    // Extract only basic fields for update (avoid complex orderItems)
    const updateData: any = {
      status: (parsed.data as any).status,
      totalAmount: parsed.data.totalAmount,
      depositAmount: parsed.data.depositAmount,
      pickupPlanAt: parsed.data.pickupPlanAt ? new Date(parsed.data.pickupPlanAt) : undefined,
      returnPlanAt: parsed.data.returnPlanAt ? new Date(parsed.data.returnPlanAt) : undefined,
      notes: parsed.data.notes,
      // Add outletId if provided
      ...(parsed.data.outletId !== undefined && { outletId: parsed.data.outletId }),
      // Add other simple fields as needed
    };

    // #518: shop setting "Cho tạo đơn khi trùng lịch" OFF → refuse new dates / outlet / reactivation that
    // over-book. Answered here: this route's catch would turn any thrown error into a 500.
    const scheduleConflicts = await findEditScheduleConflicts(db.prisma as unknown as ScheduleDbClient, {
      existingOrder: existingOrder as unknown as EditableOrder,
      next: {
        status: updateData.status,
        outletId: updateData.outletId,
        pickupPlanAt: updateData.pickupPlanAt,
        returnPlanAt: updateData.returnPlanAt
      },
      resolveMerchantId: async (outletId: number) => (await db.outlets.findById(outletId))?.merchantId
    });
    // #1856: this route edits no lines, but moving a COMPLETED sale to another outlet takes its units there
    const saleConflicts =
      scheduleConflicts.length > 0
        ? []
        : await findEditSaleConflicts(db.prisma as unknown as ScheduleDbClient, {
            existingOrder: existingOrder as unknown as EditableOrder,
            next: { orderType: updateData.orderType, status: updateData.status, outletId: updateData.outletId }
          });
    const blockedBy = scheduleConflicts.length > 0 ? scheduleConflicts : saleConflicts;
    if (blockedBy.length > 0) {
      return NextResponse.json(
        scheduleConflictBody(ResponseBuilder.error(ORDER_SCHEDULE_CONFLICT), blockedBy),
        { status: SCHEDULE_CONFLICT_STATUS }
      );
    }

    console.log('🔍 Updating order with data:', { id, ...updateData });
    
    // Use simplified database API with basic update
    const updatedOrder = await db.orders.update(id, updateData);
    await safeAudit('update', () => createAuditHelper(prisma).logUpdate({
      entityType: 'Order',
      entityId: String(id),
      entityName: existingOrder.orderNumber || String(id),
      oldValues: buildOrderAuditSnapshot(existingOrder),
      newValues: buildOrderAuditSnapshot(updatedOrder),
      description: `Order updated: ${existingOrder.orderNumber || id}`,
      context: buildAuditContext(request, user, userScope)
    }));
    console.log('✅ Order updated successfully:', updatedOrder);

    // Push when status changed via PUT /api/orders
    const newStatus = updateData.status ?? updatedOrder?.status;
    if (
      existingOrder.status &&
      newStatus &&
      String(existingOrder.status) !== String(newStatus) &&
      (updatedOrder?.outletId || existingOrder.outletId)
    ) {
      const outletId = updatedOrder?.outletId ?? existingOrder.outletId;
      const { notifyOutletOrderEvent } = await import('../../../lib/push-notifications');
      notifyOutletOrderEvent(outletId, {
        type: 'ORDER_STATUS_CHANGED',
        orderId: String(updatedOrder?.id ?? id),
        orderNumber: updatedOrder?.orderNumber ?? existingOrder.orderNumber,
        status: String(newStatus),
        outletId: String(outletId),
        orderType: (updatedOrder?.orderType ?? existingOrder.orderType)
          ? String(updatedOrder?.orderType ?? existingOrder.orderType)
          : undefined,
        previousStatus: String(existingOrder.status),
      }, user);
    }

    return NextResponse.json({
      success: true,
      data: updatedOrder,
      code: 'ORDER_UPDATED_SUCCESS',
        message: 'Order updated successfully'
    });

  } catch (error: any) {
    console.error('Error in PUT /api/orders:', error);
    
    return NextResponse.json(
      ResponseBuilder.error('UPDATE_ORDER_FAILED'),
      { status: 500 }
    );
  }
});
