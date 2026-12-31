import { readOldAppsMode, repriceOrderEdit } from '../../../../lib/order-block-pricing';
import { blockPricingErrorResponse } from '../../../../lib/block-pricing-errors';
import { NextRequest, NextResponse } from 'next/server';
import { withPermissions } from '@rentalshop/auth/server';
import { db, prisma } from '@rentalshop/database';
import { 
  ResponseBuilder, 
  handleApiError, 
  formatFullName, 
  parseProductImages,
  generateStagingKey,
  generateFileName,
  splitKeyIntoParts,
  extractStagingKeysFromUrls,
  mapStagingUrlsToProductionUrls,
  normalizeLegacyPlanDays
} from '@rentalshop/utils';
import { uploadToS3, commitStagingFiles, createAuditHelper } from '@rentalshop/utils/server';
import { bodyExceedsNoteImageLimit, compressImageTo1MB, exceedsNoteImageLimit, noteImageCount } from '../../../../lib/image-compression';
import { buildOrderAuditSnapshot, safeAudit } from '../../../../lib/change-timeline';
import { ORDER_SCHEDULE_CONFLICT } from '../../../../lib/schedule-conflict';
import { checkOrderRefsInMerchant } from '../../../../lib/order-scope';
import { hasCapability } from '../../../../lib/client-capabilities';
import { staffCannotCancelReturned } from '../../../../lib/order-cancel-returned';
import { rejectsPastPickupChange } from '../../../../lib/order-pickup-day';
import { readOrderSettings } from '../../../../lib/order-settings';
import { ITEMS_RECEIVED_SERVER_KEYS, itemsReceivedJson, planItemsReceived } from '../../../../lib/items-received';
import { shapeOrderInstallments, loadShop, unpaidAtPickupBody, unpaidStagesBlockingPickup, recomputeDepositFromPayments, installmentsView, parseCancelRequest, planCancellation, recordPlanCancellation, cancelAuditDescription, keepsCancelAmount, type PlanCancellation } from '../../../../lib/installments';
import { parseDepositPlan, recalcAfterTotalChange } from '../../../../../../packages/utils/src/core/deposit-plan';
import { isInstallmentPayment, shapeOrderPayments } from '../../../../lib/order-payments';
import { clampOrderDiscount, sumLineTotals } from '../../../../lib/order-discount';
import {
  findEditSaleConflicts,
  findEditScheduleConflicts,
  scheduleConflictBody,
  SCHEDULE_CONFLICT_STATUS,
  type ScheduleDbClient,
} from '../../../../lib/schedule-conflict-check';
import { API, USER_ROLE, ORDER_STATUS, VALIDATION, canChangeOrderStatus, isOutletRole, isStaffLikeRole } from '@rentalshop/constants';
import {
  adjustRedeemOnOrderEdit,
  calculateAmountDue,
  getLoyaltyProgram,
  handleLoyaltyOnCancel,
  merchantHasLoyaltyFeature,
} from '@rentalshop/loyalty';

export const runtime = 'nodejs';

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
    if (!raw || typeof (raw as File).arrayBuffer !== 'function') continue;
    const reportedSize = Number((raw as File).size || 0);
    if (reportedSize > 0 && reportedSize < 100) continue;

    const bytes = Buffer.from(new Uint8Array(await (raw as File).arrayBuffer()));
    if (bytes.length < 100) continue;

    // Prefer magic bytes over multipart MIME (Android often sends empty/octet-stream).
    const sniffed = sniffImageMime(bytes);
    const name = ((raw as File).name || 'order-note.jpg').trim() || 'order-note.jpg';
    const type = sniffed || (raw as File).type || 'image/jpeg';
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

    const baseName = fakeFile.name.replace(/\.[^/.]+$/, '') || 'order-note-image';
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
      throw new Error(uploadResult.error || 'IMAGE_UPLOAD_FAILED');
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
  const fileName = generateFileName('order-note-image');
  const stagingKey = generateStagingKey(fileName);
  const { folder: targetFolder } = splitKeyIntoParts(stagingKey);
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
 * GET /api/orders/[orderId]
 * Get order by ID
 * 
 * Authorization: All roles with 'orders.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 * - No subscription required (read-only operation)
 */
export const GET = async (
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> | { orderId: string } }
) => {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { orderId } = resolvedParams;
  
  return withPermissions(['orders.view'], { requireActiveSubscription: false })(async (request, { user, userScope }) => {
    try {
      console.log('🔍 GET /api/orders/[orderId] - Looking for order with ID:', orderId);

      // Check if the ID is numeric (public ID)
      if (!/^\d+$/.test(orderId)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_ORDER_ID_FORMAT'),
          { status: 400 }
        );
      }

      const orderIdNum = parseInt(orderId);
      
      // Get user scope for merchant isolation
      // ADMIN may have no merchantId (system-wide) — same rule as PUT on this route.
      const userMerchantId = userScope.merchantId;
      
      if (!userMerchantId && user.role !== USER_ROLE.ADMIN) {
        return NextResponse.json(
          ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
          { status: 400 }
        );
      }
      
      // Get order using the optimized database API
      const detail: any = await db.orders.findByIdDetail(orderIdNum);
      // #1200: payments[] gets paymentMethod / paymentDate; INSTALLMENT rows only for clients that declare `installments`
      const order: any = detail ? shapeOrderPayments(detail, request) : detail;

      if (!order) {
        console.log('❌ Order not found in database for orderId:', orderIdNum);
        throw new Error('Order not found');
      }

      // The order must belong to the caller's merchant (#521); same rule as PUT (#361). Not found, not
      // forbidden, so ids of other shops are not confirmed.
      if (user.role !== USER_ROLE.ADMIN) {
        const orderOutlet = await db.outlets.findById(order.outletId);
        if (!orderOutlet || orderOutlet.merchantId !== userMerchantId) {
          return NextResponse.json(ResponseBuilder.error('ORDER_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
        }
        // Outlet roles see only their own outlet's orders, like the list (#731)
        if (isOutletRole(user.role) && order.outletId !== userScope.outletId) {
          return NextResponse.json(ResponseBuilder.error('ORDER_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
        }
      }

      console.log('✅ Order found:', order);

      // #1199: the plan columns are dropped for a client without `installments`; a capable one gets the stages
      const planShaped: any = await shapeOrderInstallments(
        order,
        request,
        hasCapability(request, 'installments') ? (await db.outlets.findById(order.outletId))?.merchantId : null,
        db.prisma
      );

      // Flatten order items for mobile (iOS/Android cart edit needs productName/productId
      // on the line — not only nested `product`). Same shape as PUT response.
      const flattenedOrder = {
        ...planShaped,
        orderItems: order.orderItems?.map((item: any) => {
          const snapshotImages = parseProductImages(item.productImages);
          const productImages = snapshotImages.length > 0
            ? snapshotImages
            : parseProductImages(item.product?.images);

          return {
            id: item.id,
            productId: item.productId ?? item.product?.id ?? null,
            productName: item.product?.name || item.productName || null,
            productBarcode: item.product?.barcode || item.productBarcode || null,
            productImages,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            deposit: item.deposit ?? item.product?.deposit ?? 0,
            notes: item.notes,
            rentalDays: item.rentalDays,
            pricingType: item.pricingType,
            pricingOptionId: item.pricingOptionId,
            ...(item.pricingSnapshot ? { pricingSnapshot: item.pricingSnapshot } : {}), // #1189 (additive)
            product: item.product
              ? {
                  id: item.product.id,
                  name: item.product.name,
                  barcode: item.product.barcode,
                  images: parseProductImages(item.product.images),
                  rentPrice: item.product.rentPrice,
                  deposit: item.product.deposit,
                }
              : null,
          };
        }) || [],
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

      return NextResponse.json({
        success: true,
        data: normalizedOrder,
        code: 'ORDER_RETRIEVED_SUCCESS',
        message: 'Order retrieved successfully'
      });

    } catch (error: any) {
      console.error('❌ Error fetching order:', error);
      
      // Use unified error handling system (uses ResponseBuilder internally)
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}

/**
 * PUT /api/orders/[orderId]
 * Update order by ID
 * 
 * Authorization: All roles with 'orders.update' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const PUT = async (
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> | { orderId: string } }
) => {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { orderId } = resolvedParams;
  
  return withPermissions(['orders.update'])(async (request, { user, userScope }) => {
    try {
      console.log(`🔍 PUT /api/orders/[orderId] - User: ${user.email} (${user.role})`);
      console.log(`🔍 PUT /api/orders/[orderId] - UserScope:`, userScope);

      // Check if the ID is numeric (public ID)
      if (!/^\d+$/.test(orderId)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_ORDER_ID_FORMAT'),
          { status: 400 }
        );
      }

      const orderIdNum = parseInt(orderId);

      // Get user scope for merchant isolation
      const userMerchantId = userScope.merchantId;
      
      if (!userMerchantId && user.role !== USER_ROLE.ADMIN) {
        return NextResponse.json(
          ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
          { status: 400 }
        );
      }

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
        
        // Get existing order to merge with existing images
        let existingOrder: any = await db.orders.findById(orderIdNum);
        if (!existingOrder) {
          return NextResponse.json(
            ResponseBuilder.error('ORDER_NOT_FOUND'),
            { status: API.STATUS.NOT_FOUND }
          );
        }
        
        // Store existingOrder temporarily for reuse below
        body._existingOrder = existingOrder;
        
        // Helper function to combine images arrays
        const combineImages = (existing: string[] | null | undefined, newImages: string[]): string[] => {
          const existingArray = Array.isArray(existing) ? existing : [];
          return [...existingArray, ...newImages];
        };
        
        // Upload and process notesImages
        const notesImageFiles = (formData.getAll('notesImages') as unknown[]).filter(
          (entry): entry is File =>
            !!entry &&
            typeof entry === 'object' &&
            typeof (entry as File).arrayBuffer === 'function'
        );
        if (exceedsNoteImageLimit(noteImageCount(existingOrder.notesImages) + notesImageFiles.length)) {
          return NextResponse.json(ResponseBuilder.error('IMAGE_VALIDATION_FAILED'), { status: 400 });
        }
        if (notesImageFiles.length > 0) {
          try {
            const uploadResult = await uploadOrderNotesImages(notesImageFiles, userMerchantId || 0);
            if (uploadResult.urls.length === 0) {
              throw new Error('IMAGE_VALIDATION_FAILED');
            }
            const productionUrls = await commitOrderNotesImages(
              uploadResult.urls,
              uploadResult.stagingKeys,
              userMerchantId || 0
            );
            body.notesImages = combineImages(existingOrder.notesImages, productionUrls);
          } catch (error: any) {
            console.error('❌ Error uploading notesImages:', error);
            const raw = String(error?.message || '');
            const code =
              raw === 'IMAGE_TOO_LARGE' ||
              raw === 'IMAGE_UPLOAD_FAILED' ||
              raw === 'IMAGE_VALIDATION_FAILED'
                ? raw
                : raw.includes('Invalid file type') || raw.includes('File size')
                  ? 'IMAGE_VALIDATION_FAILED'
                  : 'NOTES_IMAGES_UPLOAD_FAILED';
            return NextResponse.json(
              ResponseBuilder.error(code),
              { status: code === 'NOTES_IMAGES_UPLOAD_FAILED' || code === 'IMAGE_UPLOAD_FAILED' ? 500 : 400 }
            );
          }
        }
        
        // Upload and process pickupNotesImages
        const pickupNotesImageFiles = formData.getAll('pickupNotesImages') as File[];
        if (exceedsNoteImageLimit(noteImageCount(existingOrder.pickupNotesImages) + pickupNotesImageFiles.length)) {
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
            body.pickupNotesImages = combineImages(existingOrder.pickupNotesImages, productionUrls);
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
        if (exceedsNoteImageLimit(noteImageCount(existingOrder.returnNotesImages) + returnNotesImageFiles.length)) {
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
            body.returnNotesImages = combineImages(existingOrder.returnNotesImages, productionUrls);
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
        if (exceedsNoteImageLimit(noteImageCount(existingOrder.damageNotesImages) + damageNotesImageFiles.length)) {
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
            body.damageNotesImages = combineImages(existingOrder.damageNotesImages, productionUrls);
          } catch (error: any) {
            console.error('❌ Error uploading damageNotesImages:', error);
            return NextResponse.json(
              ResponseBuilder.error('DAMAGE_NOTES_IMAGES_UPLOAD_FAILED'),
              { status: 500 }
            );
          }
        }
        
        console.log('🔍 PUT /api/orders/[orderId] - Processed FormData with images');
      } else {
        // Parse JSON request body (backward compatibility)
        body = await request.json();
        if (bodyExceedsNoteImageLimit(body)) {
          return NextResponse.json(ResponseBuilder.error('IMAGE_VALIDATION_FAILED'), { status: 400 });
        }
      }

      // JSON clients (Android two-step, web delete/set-list) may send staging CDN URLs
      // from POST /api/upload/image — commit them into orders/merchant-*/notes/.
      if (
        !isFormData &&
        Array.isArray(body?.notesImages) &&
        body.notesImages.length > 0 &&
        (userMerchantId || 0) > 0
      ) {
        try {
          body.notesImages = await commitOrderNotesImages(
            body.notesImages.filter((u: unknown) => typeof u === 'string' && u.startsWith('http')),
            [],
            userMerchantId || 0
          );
        } catch (commitError) {
          console.error('❌ Error committing JSON notesImages:', commitError);
          // Keep original URLs if commit fails (staging URLs still work while present)
        }
      }
      
      console.log('🔍 PUT /api/orders/[orderId] - Update request body:', body);

      // ✅ Auto-fill outletId for outlet users only. A MERCHANT login carries the default outlet;
      // filling it would move an order at another branch there (#851). Apps send only {status}.
      if (!body.outletId && userScope.outletId && isOutletRole(user.role)) {
        console.log(`✅ Auto-filling outletId from userScope: ${userScope.outletId}`);
        body.outletId = userScope.outletId;
      }

      // Check if order exists and user has access to it
      // Note: If FormData was processed above, existingOrder was already fetched
      let existingOrder: any = isFormData ? body._existingOrder : null;
      if (!existingOrder) {
        existingOrder = await db.orders.findById(orderIdNum);
        if (!existingOrder) {
          return NextResponse.json(
            ResponseBuilder.error('ORDER_NOT_FOUND'),
            { status: API.STATUS.NOT_FOUND }
          );
        }
      } else {
        // Remove temporary field used for FormData processing
        delete body._existingOrder;
      }

      // The order itself must belong to the caller's merchant (#361), whatever outletId the body carries
      if (user.role !== USER_ROLE.ADMIN) {
        const orderOutlet = await db.outlets.findById(existingOrder.outletId);
        if (!orderOutlet || orderOutlet.merchantId !== userScope.merchantId) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_UPDATE_ORDER_FROM_OTHER_MERCHANT'),
            { status: 403 }
          );
        }
      }

      // Outlet roles work only on their own outlet's orders (#730). Checked before the outletId below is
      // auto-filled into a "move to my outlet", which used to let an order of another outlet be taken over.
      if (isOutletRole(user.role) && existingOrder.outletId !== userScope.outletId) {
        return NextResponse.json(
          ResponseBuilder.error('CANNOT_UPDATE_ORDER_FROM_OTHER_OUTLET'),
          { status: 403 }
        );
      }

      // Only valid status changes (#361); iOS/Android send status through this route, and an echo of
      // the current status is a no-op
      if (body.status !== undefined && body.status !== null &&
          !canChangeOrderStatus(existingOrder.orderType, existingOrder.status, body.status)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_ORDER_STATUS'),
          { status: 400 }
        );
      }

      // #1688: only MERCHANT / OUTLET_ADMIN / platform roles cancel a rental that was already returned
      if (body.status && staffCannotCancelReturned(user.role, existingOrder.orderType, existingOrder.status, body.status)) {
        return NextResponse.json(
          ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'),
          { status: API.STATUS.FORBIDDEN }
        );
      }

      // ✅ Validate outletId if provided in update
      if (body.outletId !== undefined) {
        const targetOutletId = body.outletId;
        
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

      // Filter to only valid Order fields (exclude calculated fields like subtotal, taxAmount, id)
      const { subtotal, taxAmount, id, loyaltyRedeem, ...validUpdateData } = body;

      // #1744 "Nhận đồ, trả sau": only `itemsReceived` sets the received columns; status and returnedAt stay as they are
      const writable = validUpdateData as Record<string, unknown>;
      for (const key of [...ITEMS_RECEIVED_SERVER_KEYS, 'itemsReceived', 'itemsComplete']) delete writable[key];
      // The token carries no name: read it once, only for a first receive (never the email)
      let receiverName = '';
      if (body.itemsReceived === true && !existingOrder.itemsReceivedAt) {
        const me = await db.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true } });
        receiverName = formatFullName(me?.firstName, me?.lastName) || '';
      }
      const received = planItemsReceived(body, existingOrder, receiverName);
      if (received.kind === 'error') {
        return NextResponse.json(ResponseBuilder.error(received.code), { status: 400 });
      }
      if (received.kind === 'set') Object.assign(validUpdateData, received.fields);

      // #577: the Android cart before #413 sends the return day as `R T23:59:00Z` (= R+1 in Vietnam)
      {
        const days = normalizeLegacyPlanDays(validUpdateData);
        if (days.legacy) {
          validUpdateData.pickupPlanAt = days.pickupPlanAt;
          validUpdateData.returnPlanAt = days.returnPlanAt;
        }
      }

      // Preserve each item's pricing snapshot when older clients update an order
      // without sending the newly supported pricing fields.
      // pricingOptionId is optional — stale IDs are nullified in updateOrder before write.
      if (Array.isArray(validUpdateData.orderItems)) {
        validUpdateData.orderItems = validUpdateData.orderItems.map((item: any) => {
          const existingItem = existingOrder.orderItems?.find(
            (candidate: any) => candidate.productId === item.productId
          );
          const sendsPricingType = Object.prototype.hasOwnProperty.call(item, 'pricingType');
          const sendsPricingOptionId = Object.prototype.hasOwnProperty.call(item, 'pricingOptionId');

          return {
            ...item,
            pricingSnapshot: undefined, // #1189: only the server writes a snapshot, never a client
            rentalDays: item.rentalDays ?? item.rentDays ?? existingItem?.rentalDays,
            pricingType: item.pricingType ?? existingItem?.pricingType,
            // Intent is pricingType. Only keep a client-sent option id when present;
            // clearing happens when client sends a new pricingType without an option.
            pricingOptionId: sendsPricingOptionId
              ? item.pricingOptionId ?? null
              : sendsPricingType
                ? null
                : existingItem?.pricingOptionId,
          };
        });
      }
      
      // #1070: a discount above the lines (sent in this edit, else the stored ones) is clamped, never rejected.
      // Only fields the client sent are rewritten; the client's totalAmount is kept as before.
      if ('discountAmount' in validUpdateData || 'discountValue' in validUpdateData) {
        const lines = Array.isArray(validUpdateData.orderItems) ? validUpdateData.orderItems : existingOrder.orderItems;
        const discount = clampOrderDiscount(
          {
            discountType: 'discountType' in validUpdateData ? validUpdateData.discountType : existingOrder.discountType,
            discountValue: validUpdateData.discountValue,
            discountAmount: validUpdateData.discountAmount,
          },
          sumLineTotals(lines)
        );
        if ('discountValue' in validUpdateData) validUpdateData.discountValue = discount.discountValue;
        if ('discountAmount' in validUpdateData) validUpdateData.discountAmount = discount.discountAmount;
      }

      console.log('🔧 Filtered update data keys:', Object.keys(validUpdateData));

      const existingOutlet = await db.outlets.findById(existingOrder.outletId);
      const merchantId = existingOutlet?.merchantId;

      // #1767: with "Cho chọn ngày quá khứ" off, an edit cannot MOVE a rental's pickup to a Vietnam day before today. The day
      // the order already has stays (compared as Vietnam days, not instants); Gia hạn and status bodies send no pickup. The
      // setting is read only when the edit would otherwise be refused, before anything is written.
      if (
        rejectsPastPickupChange(
          validUpdateData.orderType ?? existingOrder.orderType,
          existingOrder.pickupPlanAt,
          validUpdateData.pickupPlanAt
        )
      ) {
        const settingsRow =
          merchantId != null
            ? await db.prisma.merchant.findUnique({ where: { id: merchantId }, select: { settings: true } })
            : null;
        if (!readOrderSettings(settingsRow?.settings).allowPastDates) {
          return NextResponse.json(ResponseBuilder.error('PICKUP_DATE_IN_PAST'), { status: 400 });
        }
      }

      // #1199 staged deposits. The plan columns are never written through this route (the MERCHANT edits the plan on
      // PUT .../deposit-plan); for a plan order the server owns `depositAmount` (sum of the collected stages), so the
      // value an old app echoes back is ignored and the correct one comes back in the response.
      delete (validUpdateData as any).depositPlan;
      delete (validUpdateData as any).cancelKeptAmount;
      delete (validUpdateData as any).cancelledAt;
      delete (validUpdateData as any).cancelNote;
      // #1199 cancelling a plan order: `cancelKeptAmount` (default 0 = refund everything) and `cancelNote`, checked
      // before anything changes; the refund is recorded after the status changed
      const cancelAt = new Date();
      let cancelPlan: PlanCancellation | null = null;
      const isCancelling = validUpdateData.status === ORDER_STATUS.CANCELLED && existingOrder.status !== ORDER_STATUS.CANCELLED;
      if (isCancelling) {
        const checked = await planCancellation(db.prisma, {
          order: existingOrder,
          role: user.role,
          request: parseCancelRequest(body),
        });
        if ('error' in checked) {
          return NextResponse.json(ResponseBuilder.error(checked.error.code), { status: checked.error.status });
        }
        cancelPlan = checked.plan;
        (validUpdateData as any).cancelledAt = cancelAt;
      }
      const orderHasPlan = parseDepositPlan(existingOrder.depositPlan) != null;
      const clientKnowsInstallments = hasCapability(request, 'installments');
      const planShop = orderHasPlan || clientKnowsInstallments ? await loadShop(db.prisma, merchantId) : null;
      if (orderHasPlan && planShop) {
        delete (validUpdateData as any).depositAmount;
        const handedOver = existingOrder.status !== ORDER_STATUS.RESERVED;
        if (!handedOver && validUpdateData.totalAmount !== undefined && validUpdateData.totalAmount !== null) {
          const change = recalcAfterTotalChange(existingOrder, Number(validUpdateData.totalAmount), planShop);
          if (change.overpaid) {
            return NextResponse.json(ResponseBuilder.error('INSTALLMENT_OVERPAID'), { status: 409 });
          }
          if (change.overflow > 0) {
            return NextResponse.json(ResponseBuilder.error('INSTALLMENT_EXCEEDS_TOTAL'), { status: 400 });
          }
        }
        if (validUpdateData.status === ORDER_STATUS.PICKUPED && existingOrder.status !== ORDER_STATUS.PICKUPED) {
          const unpaid = unpaidStagesBlockingPickup(existingOrder, planShop);
          if (unpaid) return NextResponse.json(unpaidAtPickupBody(unpaid), { status: 400 });
        }
      }

      // The products and the customer of the edited order belong to the merchant of its outlet (#789)
      if (merchantId != null) {
        const refsCheck = await checkOrderRefsInMerchant({
          merchantId,
          productIds: Array.isArray(validUpdateData.orderItems)
            ? validUpdateData.orderItems.map((item: any) => item.productId)
            : [],
          customerId: 'customerId' in validUpdateData ? (validUpdateData as any).customerId : undefined,
        });
        if (!refsCheck.ok) {
          return NextResponse.json(ResponseBuilder.error(refsCheck.code), { status: 404 });
        }
      }

      // #1189 day-block pricing: an old app (no `block-pricing` capability) gets BLOCK lines priced by the server
      // from the table and the Vietnam civil days; a client that knows BLOCK is checked. Only when this edit touches
      // lines, dates, total or discount of a RENT order.
      {
        const effectiveType = (validUpdateData as any).orderType ?? existingOrder.orderType;
        const touchesPrice = ['orderItems', 'pickupPlanAt', 'returnPlanAt', 'totalAmount', 'discountAmount', 'discountValue', 'discountType']
          .some((key) => key in validUpdateData);
        if (merchantId != null && effectiveType === 'RENT' && touchesPrice) {
          let shop: { currency?: string; timezone?: string } | null = null;
          try {
            shop = (await db.merchants.findById(merchantId)) as any;
          } catch {
            shop = null;
          }
          const edit = await repriceOrderEdit({
            existingItems: existingOrder.orderItems ?? [],
            bodyItems: Array.isArray(validUpdateData.orderItems) ? validUpdateData.orderItems : null,
            pickup: (validUpdateData as any).pickupPlanAt ?? existingOrder.pickupPlanAt,
            returnDate: (validUpdateData as any).returnPlanAt ?? existingOrder.returnPlanAt,
            datesSent: 'pickupPlanAt' in validUpdateData || 'returnPlanAt' in validUpdateData,
            totalOrDiscountSent: ['totalAmount', 'discountAmount', 'discountValue', 'discountType'].some((key) => key in validUpdateData),
            timeZone: shop?.timezone,
            currency: shop?.currency,
            clientKnowsBlock: hasCapability(request, 'block-pricing'),
            loadProduct: async (productId: number) => {
              try {
                return (await db.products.findById(productId)) as any;
              } catch {
                return null;
              }
            },
            loadOldAppsMode: async () => {
              const row = await (db.prisma as any).merchant.findUnique({ where: { id: merchantId }, select: { settings: true } });
              return readOldAppsMode(row?.settings);
            },
            discount: {
              type: 'discountType' in validUpdateData ? (validUpdateData as any).discountType : existingOrder.discountType,
              value: 'discountValue' in validUpdateData ? (validUpdateData as any).discountValue : existingOrder.discountValue,
              amount: 'discountAmount' in validUpdateData ? (validUpdateData as any).discountAmount : existingOrder.discountAmount,
            },
          });
          if (edit.error) {
            return NextResponse.json(blockPricingErrorResponse(edit.error), { status: 400 });
          }
          if (edit.items) validUpdateData.orderItems = edit.items;
          if (edit.totalAmount !== undefined) {
            (validUpdateData as any).totalAmount = edit.totalAmount;
            if ('discountAmount' in validUpdateData || Number(existingOrder.discountAmount) > 0) {
              (validUpdateData as any).discountAmount = edit.discountAmount;
            }
          }
        }
      }

      // #518: shop setting "Cho tạo đơn khi trùng lịch" OFF → refuse an edit that over-books (new dates,
      // outlet, or more units). Runs before any write (loyalty below). Default ON queries nothing extra.
      const scheduleConflicts = await findEditScheduleConflicts(db.prisma as unknown as ScheduleDbClient, {
        existingOrder,
        next: {
          orderType: validUpdateData.orderType,
          status: validUpdateData.status,
          outletId: validUpdateData.outletId,
          pickupPlanAt: validUpdateData.pickupPlanAt,
          returnPlanAt: validUpdateData.returnPlanAt,
          orderItems: validUpdateData.orderItems,
        },
        resolveMerchantId: async (outletId: number) =>
          outletId === existingOrder.outletId ? merchantId : (await db.outlets.findById(outletId))?.merchantId,
      });
      if (scheduleConflicts.length > 0) {
        return NextResponse.json(
          scheduleConflictBody(ResponseBuilder.error(ORDER_SCHEDULE_CONFLICT), scheduleConflicts),
          { status: SCHEDULE_CONFLICT_STATUS }
        );
      }
      // #1856: a COMPLETED sale whose units grow, or that moves outlet, may only take what rentals leave (every shop)
      const saleConflicts = await findEditSaleConflicts(db.prisma as unknown as ScheduleDbClient, {
        existingOrder,
        next: {
          orderType: validUpdateData.orderType,
          status: validUpdateData.status,
          outletId: validUpdateData.outletId,
          orderItems: validUpdateData.orderItems,
        },
      });
      if (saleConflicts.length > 0) {
        return NextResponse.json(
          scheduleConflictBody(ResponseBuilder.error(ORDER_SCHEDULE_CONFLICT), saleConflicts),
          { status: SCHEDULE_CONFLICT_STATUS }
        );
      }

      // ---- Loyalty on edit (Req 7) ----
      // Detect a customer change and whether this order carries any loyalty state.
      const newCustomerId =
        'customerId' in validUpdateData ? (validUpdateData as any).customerId : existingOrder.customerId;
      const customerChanged = newCustomerId !== existingOrder.customerId;
      const hasLoyaltyState =
        (existingOrder.loyaltyDiscount ?? 0) > 0 || (existingOrder.loyaltyPointsEarned ?? 0) > 0;

      // Only touch loyalty (and pay the feature query) when there is real loyalty involvement.
      if (
        merchantId &&
        (loyaltyRedeem || customerChanged || hasLoyaltyState) &&
        (await merchantHasLoyaltyFeature(merchantId))
      ) {
        const program = await getLoyaltyProgram(merchantId);

        // Req 7.1 (DECISION: REJECT): an edit must not drive finalAmount below 0 given the
        // effective loyalty discount. Staff must reduce redeemed points first.
        const newTotal = Number((validUpdateData as any).totalAmount ?? existingOrder.totalAmount) || 0;
        const newManualDiscount = Number((validUpdateData as any).discountAmount ?? existingOrder.discountAmount ?? 0);
        let effectiveLoyaltyDiscount = existingOrder.loyaltyDiscount ?? 0;
        if (loyaltyRedeem && program?.isActive) {
          effectiveLoyaltyDiscount = (loyaltyRedeem.points ?? 0) * program.pointValue;
        }
        // A customer change reverses old loyalty, so its discount no longer applies to the guard.
        if (customerChanged) effectiveLoyaltyDiscount = 0;

        if (newTotal - newManualDiscount - effectiveLoyaltyDiscount < 0) {
          return NextResponse.json(
            ResponseBuilder.error('REDEEM_EXCEEDS_TOTAL'),
            { status: 400 }
          );
        }

        if (customerChanged && existingOrder.customerId) {
          // Req 7.3: reverse loyalty for the OLD customer (refund redeem + reverse earn).
          // Do NOT auto-apply for the new customer — staff re-applies redeem manually;
          // earn for the new customer happens at the normal completion trigger.
          await prisma.$transaction((tx) => handleLoyaltyOnCancel(tx, existingOrder, merchantId));
        } else if (loyaltyRedeem && existingOrder.customerId && program?.isActive) {
          // Redeem amount changed on edit — adjust to the new amount (fail-closed).
          await prisma.$transaction((tx) =>
            adjustRedeemOnOrderEdit(
              tx,
              existingOrder,
              loyaltyRedeem.points ?? 0,
              { id: user.id },
              program,
              merchantId
            )
          );
        }
      }

      // Update the order using the simplified database API
      const updatedOrder = await db.orders.update(orderIdNum, validUpdateData);
      console.log('✅ Order updated successfully:', updatedOrder);
      // #1199: hand-over time and totals move which stage payments count as "before delivery"
      if (orderHasPlan) await recomputeDepositFromPayments(db.prisma, orderIdNum);
      // #1199: what went back and what the shop kept (if this fails, the order stays cancelled with no amounts, which
      // every screen reads as "everything refunded", the old behaviour)
      if (cancelPlan) {
        try {
          await recordPlanCancellation(db.prisma, {
            orderId: orderIdNum,
            merchantId,
            currency: planShop?.currency || 'VND',
            plan: cancelPlan,
            userId: user.id,
            at: cancelAt,
          });
          await safeAudit('cancel', () => createAuditHelper(prisma).logCustom({
            action: 'CUSTOM',
            entityType: 'Order',
            entityId: String(orderIdNum),
            entityName: existingOrder.orderNumber || String(orderIdNum),
            description: cancelAuditDescription(existingOrder.orderNumber || String(orderIdNum), cancelPlan as PlanCancellation),
            category: 'BUSINESS',
            oldValues: { collected: cancelPlan.collected },
            newValues: { kept: cancelPlan.kept, refunded: cancelPlan.refund, note: cancelPlan.note ?? null },
            context: buildAuditContext(request, user, userScope)
          }));
        } catch (cancelError) {
          console.error('⚠️ Recording the cancel refund failed (order is cancelled; everything counts as refunded):', cancelError);
        }
      }

      // Get full order details after update (with all relations)
      const fullOrder: any = await db.orders.findByIdDetail(orderIdNum);

      // #519: snapshots (dates, totals, deposits, note + image count, items) so the change history
      // can show "Giao đồ", "Sửa món", "Thu cọc", … for this edit. The full re-read has the item names.
      await safeAudit('update', () => createAuditHelper(prisma).logUpdate({
        entityType: 'Order',
        entityId: String(orderIdNum),
        entityName: existingOrder.orderNumber || String(orderIdNum),
        oldValues: buildOrderAuditSnapshot(existingOrder),
        newValues: buildOrderAuditSnapshot(fullOrder ?? updatedOrder),
        description: `Order updated: ${existingOrder.orderNumber || orderIdNum}`,
        context: buildAuditContext(request, user, userScope)
      }));
      
      console.log('🔍 PUT /api/orders/[orderId]: Full order after update:', {
        orderId: orderIdNum,
        orderItemsCount: fullOrder?.orderItems?.length,
        firstItem: fullOrder?.orderItems?.[0],
        firstItemProduct: fullOrder?.orderItems?.[0]?.product,
        firstItemProductName: fullOrder?.orderItems?.[0]?.productName,
        firstItemHasProduct: !!fullOrder?.orderItems?.[0]?.product,
        firstItemHasProductName: !!fullOrder?.orderItems?.[0]?.productName
      });
      
      if (!fullOrder) {
        return NextResponse.json(
          ResponseBuilder.error('ORDER_NOT_FOUND'),
          { status: API.STATUS.NOT_FOUND }
        );
      }
      
      // Flatten order response (consistent with create order response)
      // #1200: a deposit stage (notes INSTALLMENT) is not counted for clients without the `installments` capability
      const countedPayments: any[] = (fullOrder.payments || []).filter(
        (payment: any) => hasCapability(request, 'installments') || !isInstallmentPayment(payment)
      );
      const flattenedOrder = {
        id: fullOrder.id,
        orderNumber: fullOrder.orderNumber,
        orderType: fullOrder.orderType,
        status: fullOrder.status,
        outletId: fullOrder.outletId,
        outletName: fullOrder.outlet?.name || null,
        customerId: fullOrder.customerId,
        customerFirstName: fullOrder.customer?.firstName || null,
        customerLastName: fullOrder.customer?.lastName || null,
        customerName: fullOrder.customer ? formatFullName(fullOrder.customer.firstName, fullOrder.customer.lastName) : null,
        customerPhone: fullOrder.customer?.phone || null,
        customerEmail: fullOrder.customer?.email || null,
        merchantId: null, // Will be populated from outlet if needed
        merchantName: null, // Will be populated from outlet if needed
        createdById: fullOrder.createdById,
        createdByName: fullOrder.createdBy ? formatFullName(fullOrder.createdBy.firstName, fullOrder.createdBy.lastName) : null,
        totalAmount: fullOrder.totalAmount,
        pickupTotalAmount: fullOrder.pickupTotalAmount ?? null, // #505 (additive): total collected at hand-over
        depositAmount: fullOrder.depositAmount,
        securityDeposit: fullOrder.securityDeposit,
        damageFee: fullOrder.damageFee,
        lateFee: fullOrder.lateFee,
        discountType: fullOrder.discountType,
        discountValue: fullOrder.discountValue,
        discountAmount: fullOrder.discountAmount,
        loyaltyPointsRedeemed: fullOrder.loyaltyPointsRedeemed ?? 0,
        loyaltyDiscount: fullOrder.loyaltyDiscount ?? 0,
        loyaltyPointsEarned: fullOrder.loyaltyPointsEarned ?? 0,
        amountDue: calculateAmountDue(fullOrder.totalAmount, fullOrder.loyaltyDiscount ?? 0),
        pickupPlanAt: fullOrder.pickupPlanAt,
        returnPlanAt: fullOrder.returnPlanAt,
        pickedUpAt: fullOrder.pickedUpAt,
        returnedAt: fullOrder.returnedAt,
        rentalDuration: fullOrder.rentalDuration,
        isReadyToDeliver: fullOrder.isReadyToDeliver,
        ...itemsReceivedJson(fullOrder), // #1744 (additive)
        collateralType: fullOrder.collateralType,
        collateralDetails: fullOrder.collateralDetails,
        notes: fullOrder.notes,
        pickupNotes: fullOrder.pickupNotes,
        returnNotes: fullOrder.returnNotes,
        damageNotes: fullOrder.damageNotes,
        createdAt: fullOrder.createdAt,
        updatedAt: fullOrder.updatedAt,
        // Flatten order items with product info
        orderItems: fullOrder.orderItems?.map((item: any) => {
          // Priority 1: Use productImages (snapshot field saved when order was created)
          // Priority 2: Fallback to product.images (from product relation - current images)
          const snapshotImages = parseProductImages(item.productImages);
          const productImages = snapshotImages.length > 0 
            ? snapshotImages 
            : parseProductImages(item.product?.images);
          
          const productName = item.product?.name || item.productName || null;
          const productBarcode = item.product?.barcode || item.productBarcode || null;

          console.log('🔍 PUT /api/orders/[orderId]: Mapping orderItem:', {
            itemId: item.id,
            productId: item.productId,
            hasProduct: !!item.product,
            productNameFromProduct: item.product?.name,
            productNameFromSnapshot: item.productName,
            finalProductName: productName,
            productBarcodeFromProduct: item.product?.barcode,
            productBarcodeFromSnapshot: item.productBarcode,
            finalProductBarcode: productBarcode
          });

          return {
            id: item.id,
            productId: item.productId,
            productName: productName,
            productBarcode: productBarcode,
            productImages: productImages,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            deposit: item.deposit,
            notes: item.notes,
            rentalDays: item.rentalDays,
            pricingType: item.pricingType,
            pricingOptionId: item.pricingOptionId,
            ...(item.pricingSnapshot ? { pricingSnapshot: item.pricingSnapshot } : {}), // #1189 (additive)
            // Sanitize nested product so Prisma Json `images` never breaks mobile decoders
            // (iOS OrderItem used to fail PUT response parse → Ready-to-deliver appeared broken).
            product: item.product
              ? {
                  id: item.product.id,
                  name: item.product.name,
                  barcode: item.product.barcode,
                  images: parseProductImages(item.product.images),
                  rentPrice: item.product.rentPrice,
                  deposit: item.product.deposit,
                }
              : null,
          };
        }) || [],
        // Calculated fields
        itemCount: fullOrder.orderItems?.length || 0,
        paymentCount: countedPayments.length,
        totalPaid: countedPayments.reduce((sum: number, payment: any) => sum + (payment.amount || 0), 0),
        // #1199 (additive, only for a client that declared `installments`)
        ...(clientKnowsInstallments && planShop ? installmentsView(fullOrder, planShop) : {})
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

      // Push when status changed via full order update
      if (
        existingOrder.status &&
        fullOrder.status &&
        String(existingOrder.status) !== String(fullOrder.status) &&
        fullOrder.outletId
      ) {
        const { notifyOutletOrderEvent } = await import('../../../../lib/push-notifications');
        notifyOutletOrderEvent(fullOrder.outletId, {
          type: 'ORDER_STATUS_CHANGED',
          orderId: String(fullOrder.id),
          orderNumber: fullOrder.orderNumber,
          status: String(fullOrder.status),
          outletId: String(fullOrder.outletId),
          orderType: fullOrder.orderType ? String(fullOrder.orderType) : undefined,
          previousStatus: String(existingOrder.status),
        }, user);
      }

      return NextResponse.json({
        success: true,
        data: normalizedOrder,
        code: 'ORDER_UPDATED_SUCCESS',
        message: 'Order updated successfully'
      });

    } catch (error: any) {
      console.error('❌ Error updating order:', error);
      
      // Use unified error handling system (uses ResponseBuilder internally)
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}

/**
 * DELETE /api/orders/[orderId]
 * Soft delete order by ID
 * 
 * Authorization: Users with 'orders.manage' permission can delete orders
 * - ADMIN: can delete any order regardless of status
 * - MERCHANT, OUTLET_ADMIN: can only delete CANCELLED orders
 * - OUTLET_STAFF: cannot delete orders (no orders.manage permission)
 */
export const DELETE = async (
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> | { orderId: string } }
) => {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { orderId } = resolvedParams;
  
  return withPermissions(['orders.manage'])(async (request, { user, userScope }) => {
    try {
      console.log(`🔍 DELETE /api/orders/[orderId] - User: ${user.email} (${user.role})`);
      console.log(`🔍 DELETE /api/orders/[orderId] - UserScope:`, userScope);

      // Check if the ID is numeric (public ID)
      if (!/^\d+$/.test(orderId)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_ORDER_ID_FORMAT'),
          { status: 400 }
        );
      }

      const orderIdNum = parseInt(orderId);

      // Check if order exists and user has access to it
      const existingOrder = await db.orders.findById(orderIdNum);
      if (!existingOrder) {
        return NextResponse.json(
          ResponseBuilder.error('ORDER_NOT_FOUND'),
          { status: API.STATUS.NOT_FOUND }
        );
      }

      // Only allow deleting CANCELLED orders for MERCHANT and OUTLET_ADMIN
      // ADMIN can delete any order regardless of status
      // OUTLET_STAFF cannot delete orders (no orders.manage permission)
      if (user.role !== USER_ROLE.ADMIN && existingOrder.status !== ORDER_STATUS.CANCELLED) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_DELETE_NON_CANCELLED_ORDER'),
            { status: API.STATUS.FORBIDDEN }
          );
        }

      // #1199: a cancelled order that kept money stays in the history
      if (keepsCancelAmount(existingOrder as any)) {
        return NextResponse.json(
          ResponseBuilder.error('CANCELLED_ORDER_KEEPS_AMOUNT'),
          { status: 400 }
        );
      }

      // Authorization checks based on user role
      // OUTLET_STAFF cannot delete orders (no orders.manage permission, but double-check here)
      if (isStaffLikeRole(user.role)) {
        return NextResponse.json(
          ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'),
          { status: API.STATUS.FORBIDDEN }
        );
      }

      if (user.role === USER_ROLE.OUTLET_ADMIN) {
        // Outlet admin can only delete orders from their outlet
        if (existingOrder.outletId !== userScope.outletId) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_DELETE_ORDER_FROM_OTHER_OUTLET'),
            { status: API.STATUS.FORBIDDEN }
          );
        }
      } else if (user.role !== USER_ROLE.ADMIN) {
        // MERCHANT can only delete orders from their merchant
        const existingOutlet = await db.outlets.findById(existingOrder.outletId);
        if (existingOutlet && existingOutlet.merchantId !== userScope.merchantId) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_DELETE_ORDER_FROM_OTHER_MERCHANT'),
            { status: API.STATUS.FORBIDDEN }
          );
        }
      }

      // Soft delete the order
      await db.orders.softDelete(orderIdNum);
      const auditHelper = createAuditHelper(prisma);
      await auditHelper.logDelete({
        entityType: 'Order',
        entityId: String(orderIdNum),
        entityName: existingOrder.orderNumber || String(orderIdNum),
        oldValues: buildOrderAuditSnapshot(existingOrder),
        description: `Order deleted: ${existingOrder.orderNumber || orderIdNum}`,
        context: buildAuditContext(request, user, userScope)
      }).catch((err) => console.error('Audit log delete failed:', err));
      console.log('✅ Order soft deleted successfully:', orderIdNum);

      return NextResponse.json(
        ResponseBuilder.success('ORDER_DELETED_SUCCESS', {
          id: orderIdNum,
          deletedAt: new Date().toISOString()
        })
      );

    } catch (error: any) {
      console.error('❌ Error deleting order:', error);
      
      // Use unified error handling system (uses ResponseBuilder internally)
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}
