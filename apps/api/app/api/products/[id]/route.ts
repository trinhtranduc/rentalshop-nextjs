import { blockOptionsIssue } from '../../../../lib/block-options-issue';
import { pricingOptionsForClient } from '../../../../lib/block-pricing-legacy';
import { salePriceForClient } from '../../../../lib/legacy-sale-price';
import { NextRequest, NextResponse } from 'next/server';
import { db, prisma } from '@rentalshop/database';
import { withPermissions, hasPermission } from '@rentalshop/auth/server';
import { 
  productUpdateSchema, 
  handleApiError, 
  ResponseBuilder, 
  generateStagingKey, 
  generateProductImageKey, 
  generateFileName, 
  splitKeyIntoParts,
  parseProductImages,
  normalizeImagesInput,
  combineProductImages,
  extractStagingKeysFromUrls,
  mapStagingUrlsToProductionUrls
} from '@rentalshop/utils';
import { uploadToS3, commitStagingFiles, deleteFromS3, getBucketName, extractS3KeyFromUrl, createAuditHelper } from '@rentalshop/utils/server';
import { compressImageTo1MB } from '../../../../lib/image-compression';
import { softDeleteProducts, openOrdersByProductAndOutlet, PRODUCT_HAS_OPEN_ORDERS } from '../../../../lib/product-soft-delete';
import { buildProductAuditSnapshot, safeAudit } from '../../../../lib/change-timeline';
import { API, USER_ROLE, VALIDATION, ORDER_STATUS, isOutletRole } from '@rentalshop/constants';
import { otherActiveOutletsFor, otherOutletStock } from '../../../../lib/other-outlet-stock';
import { changedSharedFields, heldOutletsLabel, holdsOrListsAt, otherOutletsHolding, sharedFieldsLockedFor } from '../../../../lib/product-branch-rules';
import { autoListOutletIdsForStockWrite, isOldListingClient } from '../../../../lib/product-listing';
import { availableStock, lowersStockBelowRenting } from '../../../../lib/outlet-stock-upsert';

function buildImageUploadErrorResponse() {
  // #1408 The S3 or storage detail stays in the log; message and error are the catalog sentence.
  return NextResponse.json(ResponseBuilder.error('UPLOAD_IMAGE_FAILED'), { status: 500 });
}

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
  // Allow larger initial upload (5MB), will be compressed to 400KB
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

function sniffProductImageMime(buffer: Buffer): string | null {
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
 * GET /api/products/[id]
 * Get product by ID
 * 
 * Authorization: All roles with 'products.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { id } = resolvedParams;
  
  return withPermissions(['products.view'])(async (request, { user, userScope }) => {
    try {
      console.log('🔍 GET /api/products/[id] - Looking for product with ID:', id);

      // Check if the ID is numeric (public ID)
      if (!/^\d+$/.test(id)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_PRODUCT_ID_FORMAT'),
          { status: 400 }
        );
      }

      const productId = parseInt(id);
      
      // Validate that non-admin users have merchant association
      const userMerchantId = userScope.merchantId;
      if (user.role !== 'ADMIN' && !userMerchantId) {
        return NextResponse.json(
          ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
          { status: 403 }
        );
      }
      
      // Get product using the simplified database API
      const product = await db.products.findById(productId);

      if (!product) {
        console.log('❌ Product not found in database for productId:', productId);
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_NOT_FOUND'),
          { status: API.STATUS.NOT_FOUND }
        );
      }

      // Verify product belongs to user's merchant (security check)
      // Use product.merchant.id (public ID) for comparison, not product.merchantId (CUID)
      const productMerchantId = product.merchant?.id;
      if (user.role !== 'ADMIN' && productMerchantId !== userMerchantId) {
        console.log('❌ Product does not belong to user\'s merchant:', {
          productMerchantId: productMerchantId,
          userMerchantId: userMerchantId
        });
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_NOT_FOUND'), // Return NOT_FOUND for security (don't reveal product exists)
          { status: API.STATUS.NOT_FOUND }
        );
      }

      console.log('✅ Product found, transforming data...');

      // Parse images from database
      const imageUrls = parseProductImages(product.images);

      // Check if user has products.manage permission to view cost price
      const canViewCostPrice = await hasPermission(user, 'products.manage');

      // Calculate total renting from all outlets
      const totalRenting = product.outletStock.reduce((sum: number, os: any) => sum + (os.renting || 0), 0);
      // Calculate available at product level: totalStock - totalRenting
      const available = Math.max(0, (product.totalStock || 0) - totalRenting);
      
      // Transform the data to match the expected format
      const transformedProduct = {
        id: product.id, // Return id directly to frontend
        name: product.name,
        description: product.description,
        barcode: product.barcode,
        categoryId: product.categoryId,
        rentPrice: product.rentPrice,
        salePrice: salePriceForClient(product.salePrice, request), // #1215
        // Only include costPrice if user has products.manage permission
        ...(canViewCostPrice ? { costPrice: product.costPrice ?? null } : {}),
        deposit: product.deposit,
        totalStock: product.totalStock,
        available: available, // Product-level available = totalStock - sum(renting from all outlets)
        images: imageUrls,
        isActive: product.isActive,
        // Set when image search last finished. null = not searchable by photo yet.
        embeddingGeneratedAt: product.embeddingGeneratedAt?.toISOString() || null,
        // Optional pricing configuration
        pricingType: product.pricingType ?? null,
        durationConfig: product.durationConfig ?? null,
        pricingOptions: pricingOptionsForClient((product as any).pricingOptions ?? [], request),
        // #1305 child products: null / false for a plain product; an app that does not know them ignores the keys
        groupId: (product as any).groupId ?? null,
        variantName: (product as any).variantName ?? null,
        ownPrice: (product as any).ownPrice ?? false,
        category: product.category,
        merchant: product.merchant,
        outletStock: product.outletStock.map((os: any) => ({
          id: os.id,
          outletId: os.outlet.id, // Use id for frontend
          stock: os.stock,
          // Calculate available = stock - renting (ensure it's always correct)
          available: Math.max(0, (os.stock || 0) - (os.renting || 0)),
          renting: os.renting,
          isListed: os.isListed !== false, // #1341 "Hiện ở chi nhánh"
          outlet: {
            id: os.outlet.id, // Use id for frontend
            name: os.outlet.name,
            address: os.outlet.address || null // Include address if available
          }
        })),
        createdAt: product.createdAt?.toISOString() || null,
        updatedAt: product.updatedAt?.toISOString() || null
      };

      // #830: OUTLET_ADMIN / OUTLET_INVENTORY also see the other active outlets' stock (read only)
      const otherOutlets = await otherActiveOutletsFor(user, userScope);
      const responseProduct =
        otherOutlets && userScope.outletId
          ? { ...transformedProduct, otherOutlets: otherOutletStock(product.outletStock, userScope.outletId, otherOutlets) }
          : transformedProduct;

      console.log('✅ Transformed product data:', responseProduct);

      return NextResponse.json({
        success: true,
        data: responseProduct,
        code: 'PRODUCT_RETRIEVED_SUCCESS',
        message: 'Product retrieved successfully'
      });

    } catch (error) {
      console.error('❌ Error fetching product:', error);
      
      // Use unified error handling system
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}

/**
 * PUT /api/products/[id]
 * Update product by ID
 * UNIFIED FORMAT: Always expects multipart FormData (consistent with POST)
 * - Product data: JSON string in 'data' field
 * - Files (optional): File objects in 'images' field
 * 
 * Authorization: `products.manage` OR `products.update` (OUTLET_STAFF has neither — cannot update)
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { id } = resolvedParams;
  
  return withPermissions(['products.manage', 'products.update'])(async (request, { user, userScope }) => {
    try {

      // Check if the ID is numeric (public ID)
      if (!/^\d+$/.test(id)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_PRODUCT_ID_FORMAT'),
          { status: 400 }
        );
      }

      const productId = parseInt(id);

      // Get user scope for merchant isolation
      const userMerchantId = userScope.merchantId;
      
      // ADMIN users can update products without merchantId (they have system-wide access)
      // Non-admin users need merchantId
      if (user.role !== USER_ROLE.ADMIN && !userMerchantId) {
        return NextResponse.json(
          ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
          { status: 400 }
        );
      }

      // Parse multipart form data - UNIFIED FORMAT: Always expects FormData (consistent with POST)
      // - Product data: JSON string in 'data' field
      // - Files (optional): File objects in 'images' field
      console.log('🔍 Processing multipart form data with file uploads');
      
      const formData = await request.formData();
      
      // Extract JSON data from form fields
      const jsonDataStr = formData.get('data') as string;
      if (!jsonDataStr) {
        return NextResponse.json(
          ResponseBuilder.error('MISSING_PRODUCT_DATA'),
          { status: 400 }
        );
      }
      
      let productDataFromRequest: any;
      try {
        productDataFromRequest = JSON.parse(jsonDataStr);
        
        // Fix outletStock if it's a string (mobile app compatibility)
        if (productDataFromRequest.outletStock && typeof productDataFromRequest.outletStock === 'string') {
          try {
            productDataFromRequest.outletStock = JSON.parse(productDataFromRequest.outletStock);
          } catch (parseError) {
            console.log('⚠️ Failed to parse outletStock string:', productDataFromRequest.outletStock);
          }
        }
        
        // Normalize images to array of strings
        if (productDataFromRequest.images !== undefined) {
          const normalized = normalizeImagesInput(productDataFromRequest.images);
          productDataFromRequest.images = normalized.length > 0 ? normalized : undefined;
          if (!productDataFromRequest.images) {
            delete productDataFromRequest.images;
          }
        }
      } catch (parseError) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_JSON_DATA'),
          { status: 400 }
        );
      }

      // Upload image files
      const imageFiles = (formData.getAll('images') as unknown[]).filter(
        (entry): entry is File =>
          !!entry &&
          typeof entry === 'object' &&
          typeof (entry as File).arrayBuffer === 'function'
      );
      let uploadedFiles: string[] = [];

      // ============================================================================
      // AUTHORIZATION (before any upload to S3): product, merchant and branch rules
      // ============================================================================
      const existingProduct = await db.products.findById(productId);
      if (!existingProduct) {
        throw new Error('Product not found');
      }

      // Verify product belongs to user's merchant (security check)
      const productMerchantId = existingProduct.merchant?.id;
      if (user.role !== USER_ROLE.ADMIN && productMerchantId !== userMerchantId) {
        console.log('❌ Product does not belong to user\'s merchant:', {
          productMerchantId: productMerchantId,
          userMerchantId: userMerchantId
        });
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_ACCESS_DENIED'),
          { status: API.STATUS.FORBIDDEN }
        );
      }

      const isBranchRole = isOutletRole(user.role);
      // #825: OUTLET_STAFF edits only its own branch stock; OUTLET_ADMIN / OUTLET_INVENTORY may change shared fields
      const sharedLocked = sharedFieldsLockedFor(user.role);
      if (isBranchRole) {
        // #825: a branch role always has its outlet; without one the branch checks below cannot run
        if (!userScope.outletId) {
          return NextResponse.json(
            ResponseBuilder.error('OUTLET_REQUIRED'),
            { status: API.STATUS.FORBIDDEN }
          );
        }

        // #825: name, prices, photos, category... are shared by every branch; OUTLET_STAFF does not change them.
        // The same values sent again (whole payload from an app or a stale tab) are not a change.
        const changed = changedSharedFields(productDataFromRequest, existingProduct);
        const changesShared = imageFiles.length > 0 || changed.length > 0;
        if (sharedLocked && changesShared) {
          console.log('❌ Branch role cannot change shared product fields:', {
            productId,
            role: user.role,
            fields: changed,
            imageFiles: imageFiles.length
          });
          return NextResponse.json(
            ResponseBuilder.error('PRODUCT_SHARED_FIELDS_MERCHANT_ONLY'),
            { status: API.STATUS.FORBIDDEN }
          );
        }

        // OUTLET_ADMIN / OUTLET_INVENTORY change shared fields only of a product their outlet holds (a 0-stock row
        // from #825 does not count) or lists (#1341: a listed product that sold out stays editable): a branch must not
        // rename or reprice what only another branch stocks
        if (!sharedLocked && changesShared && !holdsOrListsAt(existingProduct.outletStock, userScope.outletId)) {
          return NextResponse.json(
            ResponseBuilder.error('PRODUCT_NOT_AVAILABLE_AT_OUTLET'),
            { status: API.STATUS.FORBIDDEN }
          );
        }

        type StockRow = { outletId?: unknown } | null;
        type StoredRow = { outlet?: { id?: number } | null };
        const requestedStock: StockRow[] = Array.isArray(productDataFromRequest.outletStock)
          ? productDataFromRequest.outletStock
          : [];

        // Outlet-scoped users can only update products that already have stock at their outlet,
        // or that they are adding stock to at their outlet in this update
        const hasStockAtOutlet = existingProduct.outletStock?.some(
          (os: StoredRow) => os.outlet?.id === userScope.outletId
        );
        const isUpdatingOwnOutlet = requestedStock.some(
          (os) => Number(os?.outletId) === userScope.outletId
        );
        if (!hasStockAtOutlet && !isUpdatingOwnOutlet) {
          console.log('❌ Outlet user cannot update product without stock at their outlet:', {
            productId: productId,
            userOutletId: userScope.outletId,
            availableOutlets: existingProduct.outletStock?.map((os: StoredRow) => os.outlet?.id) || []
          });
          return NextResponse.json(
            ResponseBuilder.error('PRODUCT_NOT_AVAILABLE_AT_OUTLET'),
            { status: API.STATUS.FORBIDDEN }
          );
        }

        if (requestedStock.some((os) => Number(os?.outletId) !== userScope.outletId)) {
          return NextResponse.json(
            ResponseBuilder.error('CANNOT_CREATE_PRODUCT_AT_OTHER_OUTLET'),
            { status: API.STATUS.FORBIDDEN }
          );
        }
      }
      
      if (imageFiles.length > 0) {
        console.log(`🔍 Processing ${imageFiles.length} image file(s)`);
        
        for (const raw of imageFiles) {
          const reportedSize = Number(raw.size || 0);
          if (reportedSize > 0 && reportedSize < 100) continue;

          const bytes = Buffer.from(new Uint8Array(await raw.arrayBuffer()));
          if (bytes.length < 100) continue;

          const sniffed = sniffProductImageMime(bytes);
          const name = (raw.name || 'image_0.jpg').trim() || 'image_0.jpg';
          const type =
            sniffed ||
            (raw.type === 'image/*' ? 'image/jpeg' : raw.type) ||
            'image/jpeg';
          const fakeFile = {
            name: /\.(jpe?g|png|webp)$/i.test(name) ? name : `${name}.jpg`,
            type,
            size: bytes.length,
          } as File;

          const validation = validateImage(fakeFile);
          if (!validation.isValid) {
            return NextResponse.json(
              {
                ...ResponseBuilder.error('IMAGE_VALIDATION_FAILED'),
                error: validation.error || 'Invalid image',
              },
              { status: 400 }
            );
          }
          
          const buffer = await compressImageTo1MB(bytes);
          
          if (buffer.length > VALIDATION.IMAGE_SIZES.PRODUCT) {
            return NextResponse.json(
              ResponseBuilder.error('IMAGE_TOO_LARGE'),
              { status: 400 }
            );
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
            console.error(`❌ Failed to upload ${fakeFile.name}:`, uploadResult.error);
            return buildImageUploadErrorResponse();
          }
          
          uploadedFiles.push(uploadResult.data.url);
          console.log(`✅ Uploaded: ${fakeFile.name}`);
        }
      }
      
      // Commit staging files to production (if any uploaded)
      if (uploadedFiles.length > 0) {
        const stagingKeys = extractStagingKeysFromUrls(uploadedFiles);
        
        if (stagingKeys.length > 0) {
          console.log('🔍 Committing staging files to production:', stagingKeys.length);
          
          // Structure: products/merchant-{id} (simplified, no env prefix, no outlet level)
          const fileName = generateFileName('product-image');
          const productionKey = generateProductImageKey(userMerchantId, fileName);
          const { folder: targetFolder } = splitKeyIntoParts(productionKey);
          
          // Commit staging files to production
          const commitResult = await commitStagingFiles(stagingKeys, targetFolder);
          
          if (commitResult.success) {
            // Generate production URLs using CloudFront custom domain
            // Uses AWS_CLOUDFRONT_DOMAIN (images.anyrent.shop for prod, dev-images.anyrent.shop for dev)
            const cloudfrontDomain = process.env.AWS_CLOUDFRONT_DOMAIN;
            if (!cloudfrontDomain) {
              console.error('❌ AWS_CLOUDFRONT_DOMAIN not configured');
              // Continue with original URLs if CloudFront not configured
              productDataFromRequest.images = combineProductImages(
                productDataFromRequest.images,
                uploadedFiles
              );
            } else {
              const productionUrls = commitResult.committedKeys.map(key => 
                `https://${cloudfrontDomain}/${key}`
              );
            
              // Map staging URLs to production URLs
              const productionImageUrls = mapStagingUrlsToProductionUrls(
                uploadedFiles,
                commitResult.committedKeys,
                productionUrls
              );
              
              // Combine with existing images
              productDataFromRequest.images = combineProductImages(
                productDataFromRequest.images,
                productionImageUrls
              );
              
              console.log('✅ Committed staging files to production');
            }
          } else {
            console.error('❌ Failed to commit staging files:', commitResult.errors);
            // Continue with staging URLs if commit fails
            productDataFromRequest.images = combineProductImages(
              productDataFromRequest.images,
              uploadedFiles
            );
          }
        } else {
          // No staging keys found, just combine uploaded files as-is
          productDataFromRequest.images = combineProductImages(
            productDataFromRequest.images,
            uploadedFiles
          );
        }
      }

      console.log('🔍 PUT /api/products/[id] - Update request body:', productDataFromRequest);

      // Add productId from URL params to request body for validation
      // Schema requires 'id' field for validation, but it's in URL params, not request body
      const productDataWithId = {
        ...productDataFromRequest,
        id: productId
      };

      // Validate and normalize input data
      const validatedData = productUpdateSchema.parse(productDataWithId);
      const { outletStock, ...productUpdateData } = validatedData;
      
      // Normalize images to array format
      if (productUpdateData.images !== undefined) {
        productUpdateData.images = normalizeImagesInput(productUpdateData.images);
      }

      // Defense in depth: users with products.update but not products.manage must not
      // change pricing fields (rent/sale/cost/options). Default OUTLET_STAFF has no update.
      const canManagePricing = await hasPermission(user, 'products.manage');
      if (!canManagePricing) {
        const protectedPricingFields = [
          'rentPrice',
          'salePrice',
          'costPrice',
          'pricingOptions',
          'pricingType',
          'durationConfig',
          'ownPrice', // #1305 "Giá riêng" is a price switch (rule 25)
        ] as const;
        const attempted = protectedPricingFields.filter(
          (field) => (productUpdateData as any)[field] !== undefined
        );
        if (attempted.length > 0) {
          console.log('🔒 Stripping product pricing fields for non-manage user:', {
            userId: user.id,
            role: user.role,
            productId,
            fields: attempted,
          });
          for (const field of attempted) {
            delete (productUpdateData as any)[field];
          }
        }
      }

      // #1189: a client that sends `pricingSchemaVersion: 2` must send a valid day table
      const blockIssue = blockOptionsIssue(productUpdateData.pricingOptions, productUpdateData.pricingSchemaVersion);
      if (blockIssue) {
        return NextResponse.json(ResponseBuilder.error(blockIssue), { status: 400 });
      }

      // Prepare outletStock nested write if provided.
      // #825: OUTLET_STAFF passed the shared-field check above, so its write is the stock only
      // (totalStock is recomputed from the outlet rows below).
      let finalUpdateData: any = sharedLocked ? {} : { ...productUpdateData };
      
      if (outletStock && Array.isArray(outletStock) && outletStock.length > 0) {
        console.log('🔄 Preparing outlet stock nested write:', outletStock);
        
        // Units out on rent stay rented (#359): keep each outlet's `renting`, available = stock − renting (≥ 0),
        // and leave outlets that are not in the payload untouched.
        const rentingByOutlet = new Map<number, number>(
          (existingProduct.outletStock || []).map((row: any) => [row.outletId, row.renting || 0])
        );
        const savedStockByOutlet = new Map<number, number>(
          (existingProduct.outletStock || []).map((row: { outletId: number; stock?: number | null }) => [row.outletId, row.stock || 0])
        );
        // #1341: an old app has no "Hiện ở chi nhánh" tick; when it raises the stock of an unlisted branch the server lists it.
        // The same stock sent back (an app saves the whole product) never lists, so the owner's untick stays.
        const autoListed = new Set(
          autoListOutletIdsForStockWrite(
            outletStock.filter((s: any) => s?.outletId && typeof s.stock === 'number').map((s: any) => ({ outletId: Number(s.outletId), stock: s.stock })),
            (existingProduct.outletStock || []).map((row: any) => ({ outletId: row.outletId ?? row.outlet?.id, stock: row.stock, isListed: row.isListed })),
            isOldListingClient(request)
          )
        );
        const outletStockUpserts = [];
        for (const stock of outletStock) {
          if (stock.outletId && typeof stock.stock === 'number') {
            const outlet = await db.outlets.findById(stock.outletId);
            // #825: stock only at outlets of the product's shop; unknown or another shop's outlet is refused
            const outletMerchantId = outlet?.merchant?.id ?? outlet?.merchantId;
            if (!outlet || outletMerchantId == null || outletMerchantId !== productMerchantId) {
              console.log(`❌ Outlet ${stock.outletId} is not an outlet of product ${productId}'s shop`);
              return NextResponse.json(
                ResponseBuilder.error('OUTLET_NOT_FOUND'),
                { status: API.STATUS.NOT_FOUND }
              );
            }
            const renting = rentingByOutlet.get(outlet.id) || 0;
            // #1788: only lowering the stock below the units on rent is refused; the saved stock sent back saves
            if (lowersStockBelowRenting(stock.stock, renting, savedStockByOutlet.get(outlet.id) || 0)) {
              return NextResponse.json(
                ResponseBuilder.error('STOCK_BELOW_RENTED'),
                { status: 400 }
              );
            }
            outletStockUpserts.push({
              where: { productId_outletId: { productId, outletId: outlet.id } },
              update: { stock: stock.stock, available: availableStock(stock.stock, renting), ...(autoListed.has(outlet.id) ? { isListed: true } : {}) },
              create: { outletId: outlet.id, stock: stock.stock, available: stock.stock, renting: 0 }
            });
          } else {
            console.log(`❌ Invalid outletStock entry:`, stock);
          }
        }
        
        if (outletStockUpserts.length > 0) {
          finalUpdateData.outletStock = { upsert: outletStockUpserts };
        }
      } else {
        console.log('ℹ️ No outletStock provided or empty array');
      }

      // Update the product using the simplified database API with nested write
      // #1200: a client that sends no `pricingSchemaVersion` (installed apps) cannot see BLOCK options;
      // saving its option list must not delete them.
      const keepBlockOptions = (productDataFromRequest as any)?.pricingSchemaVersion == null;
      const updatedProduct = await db.products.update(productId, finalUpdateData, { keepBlockOptions });
      // #519: snapshots with prices, pricing options, per-outlet stock and images (never costPrice)
      await safeAudit('update', () => createAuditHelper(prisma).logUpdate({
        entityType: 'Product',
        entityId: String(productId),
        entityName: existingProduct.name,
        oldValues: buildProductAuditSnapshot(existingProduct),
        newValues: buildProductAuditSnapshot(updatedProduct),
        description: `Product updated: ${existingProduct.name}`,
        context: buildAuditContext(request, user, userScope)
      }));
      console.log('✅ Product updated successfully with outletStock:', updatedProduct);

      // Sync Product.totalStock = sum of all OutletStock.stock
      // This ensures totalStock always equals the sum of all outlet stocks
      if (outletStock && Array.isArray(outletStock) && outletStock.length > 0) {
        try {
          const { syncProductTotalStock } = await import('@rentalshop/database');
          if (syncProductTotalStock) {
            await syncProductTotalStock(productId);
            // Re-fetch product to get updated totalStock
            const refreshedProduct = await db.products.findById(productId);
            if (refreshedProduct) {
              Object.assign(updatedProduct, { totalStock: refreshedProduct.totalStock });
            }
          }
        } catch (error) {
          console.error('❌ Error syncing Product.totalStock after update:', error);
          // Don't throw - product update succeeded, sync failed
        }
      }

      // Cleanup old images that are no longer in the new images list
      // IMPORTANT: This ensures orphaned images are deleted from S3 when updating product images
      // #825: OUTLET_STAFF never writes images, so it never removes any
      if (!sharedLocked && productUpdateData.images !== undefined) {
        try {
          // Parse existing images before update
          const existingImageUrls = parseProductImages(existingProduct.images);
          // Parse new images after update
          const newImageUrls = parseProductImages(updatedProduct.images);
          
          console.log(`🔍 Image cleanup check for product ${productId}:`, {
            existingCount: existingImageUrls.length,
            newCount: newImageUrls.length
          });
          
          // Find images that existed before but are not in the new list
          const imagesToDelete = existingImageUrls.filter(existingUrl => {
            // Normalize URLs for comparison (remove query params, trailing slashes)
            const normalizedExisting = existingUrl.split('?')[0].replace(/\/$/, '').toLowerCase();
            return !newImageUrls.some(newUrl => {
              const normalizedNew = newUrl.split('?')[0].replace(/\/$/, '').toLowerCase();
              return normalizedExisting === normalizedNew;
            });
          });
          
          // Delete orphaned images from S3
          if (imagesToDelete.length > 0) {
            console.log(`🗑️ Deleting ${imagesToDelete.length} orphaned image(s) from S3 for product ${productId}`);
            const deletePromises = imagesToDelete.map(async (imageUrl) => {
              try {
                const s3Key = extractS3KeyFromUrl(imageUrl);
                if (s3Key) {
                  const deleted = await deleteFromS3(s3Key);
                  if (deleted) {
                    console.log(`✅ Deleted orphaned image from S3: ${s3Key}`);
                    return { success: true, key: s3Key };
                  } else {
                    console.warn(`⚠️ Failed to delete orphaned image from S3: ${s3Key}`);
                    return { success: false, key: s3Key, error: 'Delete failed' };
                  }
                } else {
                  console.warn(`⚠️ Could not extract S3 key from URL: ${imageUrl}`);
                  return { success: false, key: null, error: 'Could not extract S3 key' };
                }
              } catch (error) {
                console.error(`❌ Error deleting orphaned image ${imageUrl}:`, error);
                return { success: false, key: imageUrl, error: 'Unknown error' };
              }
            });
            
            const results = await Promise.all(deletePromises);
            const successCount = results.filter(r => r.success).length;
            const failCount = results.filter(r => !r.success).length;
            
            console.log(`📊 Image cleanup summary for product ${productId}: ${successCount} deleted, ${failCount} failed`);
          } else {
            console.log('ℹ️ No orphaned images to delete - all existing images are still in use');
          }
        } catch (error) {
          console.error('❌ Error cleaning up old images:', error);
          // Don't throw - product update succeeded, cleanup failed (images will remain in S3)
          // This is acceptable as orphaned images don't affect functionality, just storage cost
        }
      }

      // Regenerate embeddings for image search if images were updated (background job)
      // Delete old embeddings first, then generate new ones
      // Check if images actually changed by comparing existing vs new
      const existingImageUrls = parseProductImages(existingProduct.images);
      const newImageUrls = productUpdateData.images !== undefined 
        ? parseProductImages(productUpdateData.images)
        : imageFiles.length > 0
          ? parseProductImages(updatedProduct.images) // Use updated product images if files were uploaded
          : existingImageUrls;
      
      // Normalize URLs for comparison (remove query params, trailing slashes)
      const normalizeUrl = (url: string) => url.split('?')[0].replace(/\/$/, '').toLowerCase();
      const existingNormalized = existingImageUrls.map(normalizeUrl).sort().join(',');
      const newNormalized = newImageUrls.map(normalizeUrl).sort().join(',');
      const imagesChanged = existingNormalized !== newNormalized;
      
      console.log(`🔍 Embedding regeneration check for product ${productId}:`, {
        imageFilesCount: imageFiles.length,
        productUpdateDataImages: productUpdateData.images !== undefined ? 'provided' : 'not provided',
        existingImagesCount: existingImageUrls.length,
        newImagesCount: newImageUrls.length,
        imagesChanged,
        existingNormalized: existingNormalized.substring(0, 100),
        newNormalized: newNormalized.substring(0, 100)
      });
      
      if (imageFiles.length > 0 || imagesChanged) {
        // #1305 rule 15: image search holds one entry per main product, its first variant. The photos reach every
        // variant (rule 4), so a save on any variant refreshes the first one.
        let embedProductId = productId;
        if ((updatedProduct as any).groupId) {
          const first = await prisma.product.findFirst({
            where: { groupId: (updatedProduct as any).groupId, deletedAt: null },
            orderBy: [{ variantSort: 'asc' }, { id: 'asc' }],
            select: { id: true },
          });
          if (first) embedProductId = first.id;
        }
        console.log(`🔄 Triggering embedding regeneration for product ${embedProductId}...`);
        try {
          // Mark as not searchable until the job finishes with the new photo.
          // Do NOT delete vectors here: cooldown / in-flight jobs used to skip
          // regeneration and leave the product with no image-search vectors.
          try {
            await db.products.update(embedProductId, { embeddingGeneratedAt: null });
            (updatedProduct as any).embeddingGeneratedAt = null;
          } catch (clearError) {
            console.warn(
              `⚠️ Could not clear embeddingGeneratedAt for product ${productId}:`,
              (clearError as Error)?.message
            );
          }

          (async () => {
            try {
              await db.embeddingJobs.enqueue({
                productId: embedProductId,
                source: 'product-update',
                priority: 20
              });

              await db.embeddingJobs.processPending({ batchSize: 1, productId: embedProductId });
              console.log(`✅ Embedding regeneration queued/processed for product ${productId}`);
            } catch (error: any) {
              console.error(`❌ Error in embedding regeneration for product ${productId}:`, error);
              console.error('Stack:', error.stack);
              // Don't fail the request if embedding generation fails
            }
          })();
        } catch (error: any) {
          console.error('❌ Error starting embedding regeneration:', error);
          console.error('Stack:', error.stack);
          // Don't fail the request if embedding generation fails
        }
      } else {
        console.log(`ℹ️ Images unchanged for product ${productId}, skipping embedding regeneration`);
      }

      // Check if user has products.manage permission to view cost price
      const canViewCostPrice = await hasPermission(user, 'products.manage');

      // Transform product for response
      const transformedProduct = {
        id: updatedProduct.id,
        name: updatedProduct.name,
        description: updatedProduct.description,
        barcode: updatedProduct.barcode,
        categoryId: updatedProduct.categoryId,
        rentPrice: updatedProduct.rentPrice,
        salePrice: salePriceForClient(updatedProduct.salePrice, request), // #1215
        // Only include costPrice if user has products.manage permission
        ...(canViewCostPrice ? { costPrice: updatedProduct.costPrice ?? null } : {}),
        deposit: updatedProduct.deposit,
        totalStock: updatedProduct.totalStock,
        images: parseProductImages(updatedProduct.images),
        isActive: updatedProduct.isActive,
        embeddingGeneratedAt: updatedProduct.embeddingGeneratedAt?.toISOString() || null,
        pricingType: updatedProduct.pricingType ?? null,
        durationConfig: updatedProduct.durationConfig ?? null,
        pricingOptions: pricingOptionsForClient(updatedProduct.pricingOptions ?? [], request),
        category: updatedProduct.category,
        merchant: updatedProduct.merchant,
        createdAt: updatedProduct.createdAt.toISOString(),
        updatedAt: updatedProduct.updatedAt.toISOString()
      };

      return NextResponse.json({
        success: true,
        data: transformedProduct,
        code: 'PRODUCT_UPDATED_SUCCESS',
        message: 'Product updated successfully'
      });

    } catch (error) {
      console.error('❌ Error updating product:', error);
      
      // Use unified error handling system
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}

/**
 * DELETE /api/products/[id]
 * Soft delete (#389): sets `deletedAt` and `isActive = false`. The row, its images and its order links stay, so
 * orders keep showing the product; lists, search, availability and detail hide it (404).
 * - 409 PRODUCT_HAS_OPEN_ORDERS while the product is on a RESERVED or PICKUPED order (nothing changes).
 * - Response shape unchanged: { id, name, images }, code PRODUCT_DELETED_SUCCESS.
 *
 * Authorization: 'products.manage'; OUTLET_STAFF gets 403 PRODUCT_DELETE_MERCHANT_ONLY (#825); OUTLET_ADMIN and
 * OUTLET_INVENTORY only for a product no other outlet holds (409 PRODUCT_HELD_BY_OTHER_OUTLETS, `data.outlets` lists
 * them). Their own row may have 0 units (#1779: a one-branch shop deletes a sold-out product).
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { id } = resolvedParams;
  
  return withPermissions(['products.manage'])(async (request, { user, userScope }) => {
    try {

      // Check if the ID is numeric (public ID)
      if (!/^\d+$/.test(id)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_PRODUCT_ID_FORMAT'),
          { status: 400 }
        );
      }

      const productId = parseInt(id);

      // Get user scope for merchant isolation
      const userMerchantId = userScope.merchantId;
      
      // ADMIN users can delete products without merchantId (they have system-wide access)
      // Non-admin users need merchantId
      if (user.role !== USER_ROLE.ADMIN && !userMerchantId) {
        return NextResponse.json(
          ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
          { status: 400 }
        );
      }

      // Check if product exists and user has access to it
      // Unknown or already deleted (findById hides soft-deleted products)
      const existingProduct = await db.products.findById(productId);
      if (!existingProduct) {
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_NOT_FOUND'),
          { status: API.STATUS.NOT_FOUND }
        );
      }

      // ============================================================================
      // AUTHORIZATION: Check merchant and outlet scope
      // ============================================================================
      // Verify product belongs to user's merchant (security check)
      // Use product.merchant.id (public ID) for comparison, not product.merchantId (CUID)
      const productMerchantId = existingProduct.merchant?.id;
      if (user.role !== USER_ROLE.ADMIN && productMerchantId !== userMerchantId) {
        console.log('❌ Product does not belong to user\'s merchant:', {
          productMerchantId: productMerchantId,
          userMerchantId: userMerchantId
        });
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_ACCESS_DENIED'),
          { status: API.STATUS.FORBIDDEN }
        );
      }

      // #825: a product is shared by every branch; OUTLET_STAFF does not delete it
      if (sharedFieldsLockedFor(user.role)) {
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_DELETE_MERCHANT_ONLY'),
          { status: API.STATUS.FORBIDDEN }
        );
      }

      // OUTLET_ADMIN and Nhân viên kho (#682) delete a product only when no other outlet still holds it (stock, units on
      // rent, open order; #825). #1779 (owner 2026-12-14): their own row may have 0 units, so a one-branch shop deletes
      // a sold-out product (it used to get 403 PRODUCT_NOT_AVAILABLE_AT_OUTLET).
      if (user.role === USER_ROLE.OUTLET_ADMIN || user.role === USER_ROLE.OUTLET_INVENTORY) {
        const openOrders = (await openOrdersByProductAndOutlet(prisma, [productId])).get(productId) || [];
        const heldElsewhere = otherOutletsHolding(existingProduct.outletStock, userScope.outletId, openOrders);
        if (heldElsewhere.length > 0) {
          return NextResponse.json(
            {
              ...ResponseBuilder.error('PRODUCT_HELD_BY_OTHER_OUTLETS'),
              data: { outlets: heldElsewhere, messageParams: { outlets: heldOutletsLabel(heldElsewhere) } },
            },
            { status: API.STATUS.CONFLICT }
          );
        }
      }

      // ============================================================================
      // DELETE PRODUCT (Soft Delete, #389)
      // ============================================================================
      const { blockedIds } = await softDeleteProducts(prisma, [productId]);
      if (blockedIds.length > 0) {
        return NextResponse.json(
          ResponseBuilder.error(PRODUCT_HAS_OPEN_ORDERS),
          { status: API.STATUS.CONFLICT }
        );
      }

      const auditHelper = createAuditHelper(prisma);
      await auditHelper.logDelete({
        entityType: 'Product',
        entityId: String(productId),
        entityName: existingProduct.name,
        oldValues: buildProductAuditSnapshot(existingProduct),
        description: `Product deleted: ${existingProduct.name}`,
        context: buildAuditContext(request, user, userScope)
      }).catch((err) => console.error('Audit log delete failed:', err));

      // Image search must not find it any more; images stay in S3 for the orders that show them
      try {
        const { getVectorStore } = await import('@rentalshop/database/server');
        getVectorStore().deleteProductEmbeddings(productId).catch((error: any) => {
          console.error(`Error deleting embeddings for product ${productId}:`, error);
        });
      } catch (error) {
        console.error('Error starting embedding deletion:', error);
      }

      return NextResponse.json({
        success: true,
        data: {
          id: productId,
          name: existingProduct.name,
          images: parseProductImages(existingProduct.images),
        },
        code: 'PRODUCT_DELETED_SUCCESS',
        message: `Product "${existingProduct.name}" has been deleted.`
      });

    } catch (error) {
      console.error('❌ Error deleting product:', error);
      
      // Use unified error handling system
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}
