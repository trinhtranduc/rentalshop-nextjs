import { prisma } from './client';
import { Prisma } from '@prisma/client';
import { ORDER_TYPE, ORDER_STATUS, PAYMENT_STATUS } from '@rentalshop/constants';
import type { 
  OrderSearchFilter,
  OrderSearchResult,
  OrderSearchResponse
} from '@rentalshop/types';
import { applyOrderDateRange } from './order-date-range';
import { findNearestTaskPageIds } from './order-nearest-task';
import { createOrderOnce, type CreateOrderOnceOptions, type OrderCreateGuard } from './order-create-guard';
import { removeVietnameseDiacritics, normalizeStartDate, normalizeEndDate, formatFullName, parseProductImages, REVENUE_PLAN_SELECT } from '@rentalshop/utils';

// Date filter lives in ./order-date-range (unit tested; supports exact Vietnam-day bounds)

/** Planned dates can be NULL; PostgreSQL would list those first on DESC (#428). */
const NULLABLE_ORDER_SORT_KEYS = new Set(['pickupPlanAt', 'returnPlanAt']);

/** Order-list orderBy: nullable planned dates sort with NULLs last in both directions (#428). */
export function orderListOrderBy(sortBy: string, sortOrder: 'asc' | 'desc'): Prisma.OrderOrderByWithRelationInput {
  if (NULLABLE_ORDER_SORT_KEYS.has(sortBy)) {
    return { [sortBy]: { sort: sortOrder, nulls: 'last' } } as Prisma.OrderOrderByWithRelationInput;
  }
  return { [sortBy]: sortOrder } as Prisma.OrderOrderByWithRelationInput;
}

/**
 * Build search conditions for orders. A query matches only:
 * - order number
 * - customer phone
 * - customer first name / last name / full name
 *
 * Customer-name matching is diacritics-insensitive via PostgreSQL unaccent(),
 * so "hong ngoc" matches both "Hồng Ngọc" and "Hong Ngoc".
 * Item and product names are not searched.
 *
 * #1852 The matching customers come from ONE Customer query scoped to the merchant (index on merchantId), and the
 * order query then filters `customerId IN (…)`. Before, each customer field was its own `customer` relation filter:
 * Prisma joined Customer five times (ten full scans of every shop's customers with the count query), which held
 * the 5-connection pool and stalled production on 28/12.
 */
/** #1852 Above this many matching customers the order query keeps one `customer` relation filter instead of an id list */
const ORDER_SEARCH_CUSTOMER_LIMIT = 5000;

export async function buildOrderSearchConditions(searchInput: string, merchantId?: number): Promise<any[]> {
  const searchTerm = searchInput.trim();
  const normalizedTerm = removeVietnameseDiacritics(searchTerm).toLowerCase();
  const namePattern = `%${normalizedTerm}%`;
  const plainPattern = `%${searchTerm}%`;

  if (!searchTerm) {
    return [];
  }

  const orderNumberMatch = { orderNumber: { contains: searchTerm, mode: 'insensitive' } };
  const plainNameTerms = Array.from(
    new Set([searchTerm, normalizedTerm].map((term) => term.trim()).filter(Boolean))
  );

  // Step 1: the customers that match, in one query. Same matches as before:
  // - accent-insensitive first / last / full name (unaccent) of a live customer;
  // - phone, first name or last name containing the typed or the accent-free text, deleted or not
  //   (what the old `customer` relation filters matched).
  let matchingCustomerIds: number[] | null = null;
  try {
    const merchantFilter = merchantId != null
      ? Prisma.sql`AND "merchantId" = ${merchantId}`
      : Prisma.empty;
    const customerResults: Array<{ id: number }> = await prisma.$queryRaw`
      SELECT id FROM "Customer"
      WHERE TRUE
      ${merchantFilter}
      AND (
        ("deletedAt" IS NULL AND (
          unaccent(lower(COALESCE("firstName", ''))) LIKE ${namePattern}
          OR unaccent(lower(COALESCE("lastName", ''))) LIKE ${namePattern}
          OR unaccent(lower(COALESCE("firstName", '') || ' ' || COALESCE("lastName", ''))) LIKE ${namePattern}
          OR unaccent(lower(COALESCE("lastName", '') || ' ' || COALESCE("firstName", ''))) LIKE ${namePattern}
        ))
        OR "phone" ILIKE ${plainPattern}
        OR "firstName" ILIKE ${plainPattern}
        OR "lastName" ILIKE ${plainPattern}
        OR "firstName" ILIKE ${namePattern}
        OR "lastName" ILIKE ${namePattern}
      )
      LIMIT 5001
    `;
    matchingCustomerIds = customerResults.map((result) => result.id);
  } catch {
    // unaccent() unavailable — keep the field-level match below.
  }

  // Step 2: the customers are known → no join on Customer at all.
  if (matchingCustomerIds && matchingCustomerIds.length <= ORDER_SEARCH_CUSTOMER_LIMIT) {
    return matchingCustomerIds.length > 0
      ? [orderNumberMatch, { customerId: { in: matchingCustomerIds } }]
      : [orderNumberMatch];
  }

  // Fallback (query failed, or too many customers for an id list): the old field-level match, as ONE relation
  // filter so Prisma joins Customer once instead of five times.
  const conditions: any[] = [
    orderNumberMatch,
    {
      customer: {
        OR: [
          { phone: { contains: searchTerm, mode: 'insensitive' } },
          ...plainNameTerms.flatMap((term) => [
            { firstName: { contains: term, mode: 'insensitive' } },
            { lastName: { contains: term, mode: 'insensitive' } },
          ]),
        ],
      },
    },
  ];

  if (matchingCustomerIds) {
    conditions.push({ customerId: { in: matchingCustomerIds.slice(0, ORDER_SEARCH_CUSTOMER_LIMIT) } });
  }

  return conditions;
}

export interface OrderWithRelations {
  id: number
  orderNumber: string
  orderType: string
  status: string
  totalAmount: number
  /** #505: total collected at hand-over; null = not handed over after this field existed (use totalAmount) */
  pickupTotalAmount?: number | null
  depositAmount: number
  securityDeposit: number
  damageFee: number
  lateFee: number
  discountType?: string
  discountValue: number
  discountAmount: number
  loyaltyPointsRedeemed: number
  loyaltyDiscount: number
  loyaltyPointsEarned: number
  pickupPlanAt?: Date
  returnPlanAt?: Date
  pickedUpAt?: Date
  returnedAt?: Date
  rentalDuration?: number
  isReadyToDeliver: boolean
  /** #1744 items received, money not settled yet (null = not received) */
  itemsReceivedAt?: Date | null
  itemsReceivedByName?: string | null
  itemsComplete?: boolean | null
  collateralType?: string
  collateralDetails?: string
  notes?: string
  notesImages?: string[] // Array of image URLs for notes
  pickupNotes?: string
  pickupNotesImages?: string[] // Array of image URLs for pickup notes
  returnNotes?: string
  returnNotesImages?: string[] // Array of image URLs for return notes
  damageNotes?: string
  damageNotesImages?: string[] // Array of image URLs for damage notes
  createdAt: Date
  updatedAt: Date
  outletId: number
  merchantId?: number // Extracted from outlet relation for authorization
  customerId?: number
  createdById: number
  // Relations
  customer?: {
    id: number
    firstName: string
    lastName: string
    phone?: string
    email?: string
    address?: string
    idNumber?: string
  }
  outlet?: {
    id: number
    name: string
    address: string
    merchantId: number
    merchant: {
      id: number
      name: string
    }
  }
  createdBy?: {
    id: number
    firstName?: string
    email: string
  }
  orderItems?: Array<{
    id: number
    quantity: number
    unitPrice: number
    totalPrice: number
    productId: number
    product?: {
      id: number
      name: string
    }
  }>
  payments?: Array<{
    id: number
    amount: number
    method: string
    status: string
    processedAt?: Date
  }>
}

const orderSelect = {
  id: true,
  orderNumber: true,
  orderType: true,
  status: true,
  totalAmount: true,
  pickupTotalAmount: true,
  depositAmount: true,
  securityDeposit: true,
  damageFee: true,
  lateFee: true,
  discountType: true,
  discountValue: true,
  discountAmount: true,
  pickupPlanAt: true,
  returnPlanAt: true,
  pickedUpAt: true,
  returnedAt: true,
  rentalDuration: true,
  isReadyToDeliver: true,
  itemsReceivedAt: true, // #1744
  itemsReceivedByName: true,
  itemsComplete: true,
  collateralType: true,
  collateralDetails: true,
  notes: true,
  notesImages: true, // Array of image URLs for notes
  pickupNotes: true,
  pickupNotesImages: true, // Array of image URLs for pickup notes
  returnNotes: true,
  returnNotesImages: true, // Array of image URLs for return notes
  damageNotes: true,
  damageNotesImages: true, // Array of image URLs for damage notes
  createdAt: true,
  updatedAt: true,
  outletId: true,
  customerId: true,
  createdById: true,
} as const

const orderInclude = {
  customer: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      address: true,
      idNumber: true,
    }
  },
  outlet: {
    select: {
      id: true,
      name: true,
      address: true,
      merchantId: true, // Include merchantId for authorization checks
      merchant: {
        select: {
          id: true,
          name: true,
        }
      }
    }
  },
  createdBy: {
    select: {
      id: true,
      firstName: true,
      email: true,
    }
  },
  orderItems: {
    select: {
      id: true,
      quantity: true,
      unitPrice: true,
      totalPrice: true,
      productId: true,
      deposit: true,
      notes: true,
      rentalDays: true,
      pricingType: true,
      pricingOptionId: true,
      pricingSnapshot: true,
      product: {
        select: {
          id: true,
          name: true,
        }
      }
    }
  },
  payments: {
    select: {
      id: true,
      amount: true,
      method: true,
      status: true,
      processedAt: true,
    }
  }
} as const

function transformOrder(order: any): OrderWithRelations {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    orderType: order.orderType,
    status: order.status,
    totalAmount: order.totalAmount,
    pickupTotalAmount: order.pickupTotalAmount ?? null,
    depositAmount: order.depositAmount ?? 0,
    securityDeposit: order.securityDeposit ?? 0,
    damageFee: order.damageFee ?? 0,
    lateFee: order.lateFee ?? 0,
    discountType: order.discountType || undefined,
    discountValue: order.discountValue ?? 0,
    discountAmount: order.discountAmount ?? 0,
    loyaltyPointsRedeemed: order.loyaltyPointsRedeemed ?? 0,
    loyaltyDiscount: order.loyaltyDiscount ?? 0,
    loyaltyPointsEarned: order.loyaltyPointsEarned ?? 0,
    pickupPlanAt: order.pickupPlanAt || undefined,
    returnPlanAt: order.returnPlanAt || undefined,
    pickedUpAt: order.pickedUpAt || undefined,
    returnedAt: order.returnedAt || undefined,
    rentalDuration: order.rentalDuration || undefined,
    isReadyToDeliver: order.isReadyToDeliver ?? false,
    itemsReceivedAt: order.itemsReceivedAt ?? null, // #1744
    itemsReceivedByName: order.itemsReceivedByName ?? null,
    itemsComplete: order.itemsComplete ?? null,
    collateralType: order.collateralType || undefined,
    collateralDetails: order.collateralDetails || undefined,
    notes: order.notes || undefined,
    notesImages: Array.isArray(order.notesImages) ? order.notesImages : undefined,
    pickupNotes: order.pickupNotes || undefined,
    pickupNotesImages: Array.isArray(order.pickupNotesImages) ? order.pickupNotesImages : undefined,
    returnNotes: order.returnNotes || undefined,
    returnNotesImages: Array.isArray(order.returnNotesImages) ? order.returnNotesImages : undefined,
    damageNotes: order.damageNotes || undefined,
    damageNotesImages: Array.isArray(order.damageNotesImages) ? order.damageNotesImages : undefined,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    outletId: order.outletId,
    merchantId: order.outlet?.merchantId, // Extract merchantId from outlet relation for authorization
    customerId: order.customerId || undefined,
    createdById: order.createdById,
    // Relations
    customer: order.customer,
    outlet: order.outlet,
    createdBy: order.createdBy,
    orderItems: order.orderItems,
    payments: order.payments,
  }
}

export async function getOrderById(id: number): Promise<OrderWithRelations | null> {
  const order = await prisma.order.findFirst({
    where: { 
      id,
      deletedAt: null // Exclude soft-deleted orders
    },
    include: orderInclude,
  })

  if (!order) return null
  return transformOrder(order)
}

export async function getOrderByNumber(orderNumber: string): Promise<OrderWithRelations | null> {
  const order = await prisma.order.findFirst({
    where: { 
      orderNumber,
      deletedAt: null // Exclude soft-deleted orders
    },
    include: orderInclude,
  })

  if (!order) return null
  return transformOrder(order)
}

export async function getOrdersByOutlet(outletId: number, limit = 50, offset = 0) {
  const orders = await prisma.order.findMany({
    where: { 
      outletId,
      deletedAt: null // Exclude soft-deleted orders
    },
    include: orderInclude,
    orderBy: { createdAt: 'desc' },
    take: limit,
    skip: offset,
  })

  return orders.map(transformOrder)
}

export async function getOrdersByCustomer(customerId: number, limit = 50, offset = 0) {
  const orders = await prisma.order.findMany({
    where: { 
      customerId,
      deletedAt: null // Exclude soft-deleted orders
    },
    include: orderInclude,
    orderBy: { createdAt: 'desc' },
    take: limit,
    skip: offset,
  })

  return orders.map(transformOrder)
}

export async function createOrder(data: {
  orderNumber: string
  orderType: string
  status?: string
  totalAmount: number
  depositAmount?: number
  securityDeposit?: number
  damageFee?: number
  lateFee?: number
  discountType?: string
  discountValue?: number
  discountAmount?: number
  pickupPlanAt?: Date
  returnPlanAt?: Date
  rentalDuration?: number
  isReadyToDeliver?: boolean
  collateralType?: string
  collateralDetails?: string
  notes?: string
  pickupNotes?: string
  outletId: number
  customerId?: number
  createdById: number
}): Promise<OrderWithRelations> {
  const order = await prisma.order.create({
    data: {
      orderNumber: data.orderNumber,
      orderType: data.orderType as any, // ✅ Type safe with Prisma enum
      status: (data.status ?? ORDER_STATUS.RESERVED) as any, // ✅ Type safe with Prisma enum
      totalAmount: data.totalAmount,
      // #505: what is collected at hand-over, so a later raise of totalAmount (gia hạn) is the extra rent
      pickupTotalAmount: data.status === ORDER_STATUS.PICKUPED ? data.totalAmount : null,
      depositAmount: data.depositAmount ?? 0,
      securityDeposit: data.securityDeposit ?? 0,
      damageFee: data.damageFee ?? 0,
      lateFee: data.lateFee ?? 0,
      discountType: data.discountType,
      discountValue: data.discountValue ?? 0,
      discountAmount: data.discountAmount ?? 0,
      pickupPlanAt: data.pickupPlanAt,
      returnPlanAt: data.returnPlanAt,
      rentalDuration: data.rentalDuration,
      isReadyToDeliver: data.isReadyToDeliver ?? false,
      collateralType: data.collateralType,
      collateralDetails: data.collateralDetails,
      notes: data.notes,
      pickupNotes: data.pickupNotes,
      outletId: data.outletId,
      customerId: data.customerId,
      createdById: data.createdById,
    },
    include: orderInclude,
  })

  return transformOrder(order)
}

/**
 * #1762: when an edit of a handed-over RENT order must store the total it was handed over with.
 * Only a PICKUPED order that has none (handed over before #505), whose edit sends a different total and does not
 * move the status (nothing, or PICKUPED again as an old Gia hạn body does).
 */
export function shouldStorePickupTotalOnEdit(input: {
  orderType?: string | null;
  oldStatus?: string | null;
  newStatus?: string | null;
  oldPickupTotal?: number | null;
  oldTotal?: number | null;
  newTotal?: number | null;
}): boolean {
  return (
    input.orderType === ORDER_TYPE.RENT &&
    input.oldStatus === ORDER_STATUS.PICKUPED &&
    (input.newStatus == null || input.newStatus === ORDER_STATUS.PICKUPED) &&
    input.oldPickupTotal == null &&
    input.oldTotal != null &&
    input.newTotal != null &&
    input.newTotal !== input.oldTotal
  );
}

export async function updateOrder(
  id: number,
  data: Partial<{
    orderType: string
    status: string
    totalAmount: number
    depositAmount: number
    securityDeposit: number
    damageFee: number
    lateFee: number
    discountType: string
    discountValue: number
    discountAmount: number
    pickupPlanAt: Date
    returnPlanAt: Date
    pickedUpAt: Date
    returnedAt: Date
    /** #1199: what the shop kept when it cancelled, and when */
    cancelKeptAmount: number
    cancelledAt: Date
    rentalDuration: number
    isReadyToDeliver: boolean
    /** #1744 set by the route from `itemsReceived`, never from the client directly */
    itemsReceivedAt: Date | null
    itemsReceivedByName: string | null
    itemsComplete: boolean | null
    collateralType: string
    collateralDetails: string
    notes: string
    notesImages?: string[] | null
    pickupNotes: string
    pickupNotesImages?: string[] | null
    returnNotes: string
    returnNotesImages?: string[] | null
    damageNotes: string
    damageNotesImages?: string[] | null
    customerId: number
    outletId: number
    orderItems?: Array<{
      productId: number
      quantity: number
      unitPrice: number
      totalPrice: number
      deposit?: number
      notes?: string
      rentalDays?: number
      pricingType?: 'FIXED' | 'HOURLY' | 'DAILY' | 'BLOCK' | null
      pricingOptionId?: number | null
      pricingSnapshot?: unknown
    }>
  }>
): Promise<OrderWithRelations> {
  console.log('🔧 updateOrder called with id:', id);
  console.log('🔧 updateOrder data keys:', Object.keys(data));
  console.log('🔧 updateOrder has orderItems?:', !!data.orderItems, 'length:', data.orderItems?.length);
  
  // Extract relationship IDs and orderItems from data
  const { 
    orderItems: inputOrderItems, 
    customerId, 
    outletId: inputOutletId,
    ...allFields 
  } = data;
  
  // WHITELIST: Only valid Order model fields from schema
  const validFields: (keyof typeof allFields)[] = [
    'orderType', 'status', 'totalAmount', 'depositAmount', 
    'securityDeposit', 'damageFee', 'lateFee', 'discountType', 
    'discountValue', 'discountAmount', 'pickupPlanAt', 'returnPlanAt',
    'pickedUpAt', 'returnedAt', 'rentalDuration', 'isReadyToDeliver',
    'collateralType', 'collateralDetails', 'notes', 'notesImages',
    'pickupNotes', 'pickupNotesImages', 'returnNotes', 'returnNotesImages',
    'damageNotes', 'damageNotesImages',
    'cancelKeptAmount', 'cancelledAt',
    'itemsReceivedAt', 'itemsReceivedByName', 'itemsComplete'
  ];
  
  // Build update data - filter to only valid fields
  const updateData: any = {};
  validFields.forEach(field => {
    if (field in allFields && allFields[field as keyof typeof allFields] !== undefined) {
      updateData[field] = allFields[field as keyof typeof allFields];
    }
  });
  
  console.log('🔧 Filtered update fields:', Object.keys(updateData));
  
  // Handle customer relationship if provided
  if (customerId !== undefined) {
    if (customerId === null) {
      updateData.customer = { disconnect: true };
    } else {
      updateData.customer = { connect: { id: customerId } };
    }
  }
  
  // Handle outlet relationship if provided (should not change usually)
  if (inputOutletId !== undefined) {
    updateData.outlet = { connect: { id: inputOutletId } };
  }
  
  // Old order before update: status/items for stock updates and timestamp auto-setting,
  // item snapshots for re-created items (#359)
  const oldOrder = await prisma.order.findUnique({
    where: { id },
    select: {
      orderType: true,
      status: true,
      totalAmount: true,
      pickupTotalAmount: true, // #1762: an order handed over before #505 has none
      outletId: true,
      pickedUpAt: true, // Include để kiểm tra khi auto-set
      returnedAt: true, // Include để kiểm tra khi auto-set
      orderItems: {
        select: {
          productId: true,
          quantity: true,
          productName: true,
          productBarcode: true,
          productImages: true,
        },
      },
    },
  });

  // Handle order items separately if provided
  if (inputOrderItems && inputOrderItems.length > 0) {
    console.log('🔧 Processing', inputOrderItems.length, 'order items');

    // pricingOptionId is optional catalog linkage. Drop stale IDs so updates
    // never fail OrderItem_pricingOptionId_fkey (P2003).
    const requestedOptionIds = [
      ...new Set(
        inputOrderItems
          .map((item) => item.pricingOptionId)
          .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
      ),
    ];
    const validOptionIds = new Set<number>();
    if (requestedOptionIds.length > 0) {
      const existingOptions = await prisma.productPricingOption.findMany({
        where: { id: { in: requestedOptionIds } },
        select: { id: true, productId: true },
      });
      for (const option of existingOptions) {
        // Only accept the option when it belongs to the same product line.
        const belongsToLine = inputOrderItems.some(
          (item) => item.pricingOptionId === option.id && item.productId === option.productId
        );
        if (belongsToLine) {
          validOptionIds.add(option.id);
        }
      }
    }

    // Same product snapshot as POST /api/orders (#359); fall back to the old item's snapshot
    const snapshotProductIds = [...new Set(inputOrderItems.map((item) => item.productId).filter(Boolean))];
    const snapshotProducts = snapshotProductIds.length > 0
      ? await prisma.product.findMany({
          where: { id: { in: snapshotProductIds } },
          select: { id: true, name: true, barcode: true, images: true },
        })
      : [];
    const productById = new Map(snapshotProducts.map((product) => [product.id, product]));
    const oldSnapshotByProductId = new Map(
      (oldOrder?.orderItems || [])
        .filter((item) => item.productId)
        .map((item) => [item.productId as number, item])
    );
    const snapshotFor = (productId: number) => {
      const product = productById.get(productId);
      if (product) {
        return {
          productName: product.name || null,
          productBarcode: product.barcode || null,
          productImages: product.images ?? undefined,
        };
      }
      const old = oldSnapshotByProductId.get(productId);
      return {
        productName: old?.productName ?? null,
        productBarcode: old?.productBarcode ?? null,
        productImages: old?.productImages ?? undefined,
      };
    };

    updateData.orderItems = {
      // Delete all existing order items
      deleteMany: {},
      // Create new order items
      create: inputOrderItems.map(item => ({
        ...snapshotFor(item.productId),
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice || (item.quantity * item.unitPrice),
        deposit: item.deposit || 0,
        notes: item.notes,
        rentalDays: item.rentalDays,
        pricingType: item.pricingType,
        pricingOptionId:
          item.pricingOptionId != null && validOptionIds.has(item.pricingOptionId)
            ? item.pricingOptionId
            : null,
        ...(item.pricingSnapshot ? { pricingSnapshot: item.pricingSnapshot as any } : {}), // #1189
      }))
    }
    console.log('🔧 Converted orderItems to nested write format');
  }
  
  console.log('🔧 Final update data structure:', {
    hasOrderItems: !!updateData.orderItems,
    hasCustomer: !!updateData.customer,
    hasOutlet: !!updateData.outlet
  });
  
  const oldStatus = oldOrder?.status || null;
  const newStatus = updateData.status;
  const orderType = (updateData.orderType || oldOrder?.orderType) as 'RENT' | 'SALE' | undefined;
  const oldOutletId = oldOrder?.outletId;
  const oldOrderItems = oldOrder?.orderItems || [];
  
  // ============================================================================
  // TỰ ĐỘNG SET TIMESTAMP KHI STATUS THAY ĐỔI
  // ============================================================================
  // CRITICAL: Tự động set pickedUpAt khi status thay đổi sang PICKUPED
  // (nếu chưa được set hoặc không được cung cấp trong updateData)
  if (newStatus === ORDER_STATUS.PICKUPED && newStatus !== oldStatus) {
    if (!updateData.pickedUpAt && !oldOrder?.pickedUpAt) {
      // Chỉ set nếu chưa có trong updateData và chưa có trong database
      updateData.pickedUpAt = new Date();
      console.log('✅ Auto-setting pickedUpAt for PICKUPED order (status changed)');
    }
  }
  
  // #505: remember the total collected at hand-over; a later change of totalAmount is extra rent (or a refund)
  if (newStatus === ORDER_STATUS.PICKUPED && newStatus !== oldStatus) {
    updateData.pickupTotalAmount = updateData.totalAmount ?? oldOrder?.totalAmount ?? null;
  }

  // #1762: a handed-over order with no hand-over total (before #505) that is edited to a new total: keep the total it was
  // handed over with, so the extra rent or refund stays `totalAmount - pickupTotalAmount` (Nhận trả, bills, the apps)
  if (
    shouldStorePickupTotalOnEdit({
      orderType: oldOrder?.orderType,
      oldStatus,
      newStatus,
      oldPickupTotal: oldOrder?.pickupTotalAmount,
      oldTotal: oldOrder?.totalAmount,
      newTotal: updateData.totalAmount,
    })
  ) {
    updateData.pickupTotalAmount = oldOrder!.totalAmount;
  }

  // #1199: the moment of cancellation (revenue shows the refund on that day); an old client sends none
  if (newStatus === ORDER_STATUS.CANCELLED && newStatus !== oldStatus && !updateData.cancelledAt) {
    updateData.cancelledAt = new Date();
  }

  // CRITICAL: Tự động set returnedAt khi status thay đổi sang RETURNED
  // (nếu chưa được set hoặc không được cung cấp trong updateData)
  if (newStatus === ORDER_STATUS.RETURNED && newStatus !== oldStatus) {
    if (!updateData.returnedAt && !oldOrder?.returnedAt) {
      // Chỉ set nếu chưa có trong updateData và chưa có trong database
      updateData.returnedAt = new Date();
      console.log('✅ Auto-setting returnedAt for RETURNED order (status changed)');
    }
  }
  
  // Update the order
  const order = await prisma.order.update({
    where: { id },
    data: updateData,
    include: orderInclude,
  });

  console.log('✅ Order updated successfully');

  // The lines or the outlet of an order that holds stock changed while its status stays the same (nothing moves on a
  // RESERVED order). #504: a rented-out RENT (PICKUPED) moves renting/available by the difference.
  // A COMPLETED SALE moves stock by the difference (khách báo bán nhưng kho không giảm: the edit moved nothing).
  const editedItems = inputOrderItems && inputOrderItems.length > 0 ? inputOrderItems : null;
  const outletChanged = inputOutletId !== undefined && oldOutletId !== undefined && inputOutletId !== oldOutletId;
  const heldStatus =
    orderType === ORDER_TYPE.RENT ? ORDER_STATUS.PICKUPED : orderType === ORDER_TYPE.SALE ? ORDER_STATUS.COMPLETED : null;
  if (
    heldStatus &&
    oldStatus === heldStatus &&
    (!newStatus || newStatus === heldStatus) &&
    oldOutletId &&
    (editedItems || outletChanged)
  ) {
    try {
      const { adjustOutletStockForEditedOrderItems, adjustOutletStockForEditedSaleItems } = await import('./product');
      const adjust = orderType === ORDER_TYPE.SALE ? adjustOutletStockForEditedSaleItems : adjustOutletStockForEditedOrderItems;
      const before = oldOrderItems
        .filter((item) => item.productId)
        .map((item) => ({ productId: item.productId as number, quantity: item.quantity }));
      const after = editedItems
        ? editedItems.filter((item) => item.productId).map((item) => ({ productId: item.productId, quantity: item.quantity }))
        : before;
      if (outletChanged) {
        await adjust(oldOutletId, before, []);
        await adjust(inputOutletId as number, [], after);
      } else {
        await adjust(oldOutletId, before, after);
      }
      console.log(`✅ Outlet stock adjusted for edited ${heldStatus} order`);
    } catch (error) {
      console.error('❌ Error adjusting outlet stock for edited order:', error);
    }
  }

  // Update outlet stock if status changed and we have order items.
  // Leaving a state that holds stock (PICKUPED / COMPLETED) gives back what was taken: the old lines at the old outlet.
  // Entering it takes the lines and outlet that this request saves (#504).
  const leavesHeldStock = oldStatus === ORDER_STATUS.PICKUPED || oldStatus === ORDER_STATUS.COMPLETED;
  const stockItemsSource: Array<{ productId: number | null; quantity: number }> =
    !leavesHeldStock && editedItems ? editedItems : oldOrderItems;
  const stockOutletId = !leavesHeldStock && outletChanged ? (inputOutletId as number) : oldOutletId;
  if (newStatus && newStatus !== oldStatus && orderType && stockOutletId && stockItemsSource.length > 0) {
    try {
      // Import the function from product module
      const productModule = await import('./product');
      const { updateOutletStockForOrder } = productModule;
      
      if (!updateOutletStockForOrder) {
        console.error('❌ updateOutletStockForOrder function not found in product module');
        return transformOrder(order);
      }
      
      await updateOutletStockForOrder(
        id,
        oldStatus,
        newStatus,
        orderType as 'RENT' | 'SALE',
        stockOutletId,
        stockItemsSource.map((item: { productId: number | null; quantity: number }) => ({
          productId: item.productId!,
          quantity: item.quantity,
        })).filter((item: { productId: number }): boolean => item.productId > 0)
      );
      console.log('✅ Outlet stock updated successfully');
    } catch (error) {
      console.error('❌ Error updating outlet stock:', error);
      // Don't throw - order update succeeded, stock update failed
      // Log error for manual review
    }
  }

  return transformOrder(order)
}

export async function deleteOrder(id: number): Promise<boolean> {
  try {
    await prisma.order.delete({
      where: { id },
    })
    return true
  } catch {
    return false
  }
}

export async function getOrderCount(outletId?: number, status?: string): Promise<number> {
  const where: any = {}
  if (outletId) where.outletId = outletId
  if (status) where.status = status

  return prisma.order.count({ where })
}

export async function generateOrderNumber(outletId: number): Promise<string> {
  const outlet = await prisma.outlet.findUnique({
    where: { id: outletId },
    select: { id: true }
  });

  if (!outlet) {
    throw new Error(`Outlet with id ${outletId} not found`);
  }

  // Generate random 6-digit number (100000 to 999999)
  const generateRandom6Digits = (): string => {
    return Math.floor(100000 + Math.random() * 900000).toString();
  };

  const maxRetries = 10;
  for (let i = 0; i < maxRetries; i++) {
    const orderNumber = generateRandom6Digits();
    
    // Check if order number already exists
    const existingOrder = await prisma.order.findUnique({
      where: { orderNumber }
    });

    if (!existingOrder) {
      return orderNumber;
    }
  }

  throw new Error('Failed to generate unique 6-digit random order number after maximum retries');
}

// ============================================================================
// SIMPLIFIED API FUNCTIONS (for db object)
// ============================================================================

// ============================================================================
// LEGACY ORDER SEARCH (for backward compatibility)
// ============================================================================

/**
 * Search orders with filters (legacy function)
 * @deprecated Use simplifiedOrders.search instead
 */
export async function searchOrders(filters: OrderSearchFilter): Promise<OrderSearchResponse> {
  
  const {
    q,
    outletId,
    customerId,
    userId,
    orderType,
    status,
    startDate,
    endDate,
    pickupDate,
    returnDate,
    limit = 20,
    offset = 0
  } = filters;

  const where: any = {};

  // Always exclude soft-deleted orders
  where.deletedAt = null;

  // Text search (diacritics-insensitive for customer names)
  // Uses PostgreSQL unaccent() for true Vietnamese search: "hong ngoc" matches "Hồng Ngọc"
  const trimmedQuery = q?.trim();
  if (trimmedQuery) {
    where.OR = await buildOrderSearchConditions(trimmedQuery);
  }

  // Filter by outlet
  if (outletId) {
    where.outletId = outletId;
  }

  // Filter by customer
  if (customerId) {
    where.customerId = customerId;
  }

  // Filter by user (created by)
  if (userId) {
    where.createdById = userId;  
  }

  // Filter by order type
  if (orderType) {
    where.orderType = orderType;
  }

  // Filter by status
  if (status) {
    where.status = status;
  }

  // Date filters
  if (startDate || endDate) {
    where.createdAt = {};
    const normalizedStart = startDate ? normalizeStartDate(startDate) : null;
    const normalizedEnd = endDate ? normalizeEndDate(endDate) : null;
    if (normalizedStart) where.createdAt.gte = normalizedStart;
    if (normalizedEnd) where.createdAt.lte = normalizedEnd;
  }

  // Pickup date filter
  if (pickupDate) {
    where.pickupPlanAt = {
      gte: new Date(pickupDate),
      lt: new Date(new Date(pickupDate).getTime() + 24 * 60 * 60 * 1000)
    };
  }

  // Return date filter
  if (returnDate) {
    where.returnPlanAt = {
      gte: new Date(returnDate), 
      lt: new Date(new Date(returnDate).getTime() + 24 * 60 * 60 * 1000)
    };
  }

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
      select: {
        id: true,
        orderNumber: true,
        orderType: true,
        status: true,
        totalAmount: true,
        pickupTotalAmount: true,
        depositAmount: true,
        pickupPlanAt: true,
        returnPlanAt: true,
        pickedUpAt: true,
        returnedAt: true,
        createdAt: true,
        updatedAt: true,
        customer: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            email: true,
          }
        },
        outlet: {
          select: {
            id: true,
            name: true,
          }
        }
      }
    }),
    prisma.order.count({ where })
  ]);

  const totalPages = Math.ceil(total / limit);
  const page = Math.floor(offset / limit) + 1;

  const transformedOrders: OrderSearchResult[] = orders.map((order: any) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    orderType: order.orderType as any,
    status: order.status as any,
    totalAmount: order.totalAmount,
    pickupTotalAmount: order.pickupTotalAmount ?? null,
    depositAmount: order.depositAmount,
    pickupPlanAt: order.pickupPlanAt,
    returnPlanAt: order.returnPlanAt,
    pickedUpAt: order.pickedUpAt,
    returnedAt: order.returnedAt,
    isReadyToDeliver: false,
    customer: order.customer ? {
      id: order.customer.id,
      firstName: order.customer.firstName,
      lastName: order.customer.lastName,
      email: order.customer.email,
      phone: order.customer.phone || '',
    } : null,
    outlet: {
      id: order.outlet?.id || 0,
      name: order.outlet?.name || '',
    },
    orderItems: [],
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  }));

  return {
    success: true,
    data: {
      orders: transformedOrders,
      total,
      page,
      limit,
      offset,
      hasMore: offset + limit < total,
      totalPages
    }
  };
}

/** Relations returned by order create (POST /api/orders flattens these). */
const ORDER_CREATE_INCLUDE = {
  customer: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
  outlet: { select: { id: true, name: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  orderItems: {
    select: {
      id: true,
      quantity: true,
      unitPrice: true,
      totalPrice: true,
      deposit: true,
      productId: true,
      notes: true,
      rentalDays: true,
      pricingType: true,
      pricingOptionId: true,
      pricingSnapshot: true,
      productName: true,
      productBarcode: true,
      productImages: true,
      product: { select: { id: true, name: true, barcode: true, images: true } }
    }
  },
  payments: true
} as const;

type CreatedOrder = Prisma.OrderGetPayload<{ include: typeof ORDER_CREATE_INCLUDE }>;

/**
 * #1200: a Payment with notes 'INSTALLMENT' is a deposit stage. Only clients that declare the `installments`
 * capability get it counted; old clients would show it twice. `notes: { not: ... }` alone drops NULL notes in SQL,
 * so NULL is listed explicitly.
 */
export function paymentCountFilter(includeInstallments?: boolean): Record<string, unknown> {
  return includeInstallments ? {} : { OR: [{ notes: null }, { notes: { not: 'INSTALLMENT' } }] };
}

export const simplifiedOrders = {
  /**
   * Find order by ID (simplified API) - OPTIMIZED for performance
   */
  findById: async (id: number) => {
    return await prisma.order.findFirst({
      where: { 
        id,
        deletedAt: null // Exclude soft-deleted orders
      },
      include: {
        customer: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
        outlet: { select: { id: true, name: true } },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
        orderItems: {
          select: {
            id: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
            deposit: true,
            productId: true,
            notes: true,
            rentalDays: true,
            pricingType: true,
            pricingOptionId: true,
            pricingSnapshot: true,
            product: { select: { id: true, name: true, barcode: true } }
          }
        },
        payments: true
      }
    });
  },

  /**
   * Find order by order number (simplified API)
   */
  findByNumber: async (orderNumber: string) => {
    return await prisma.order.findUnique({
      where: { 
        orderNumber,
        deletedAt: null // Exclude soft-deleted orders
      },
      include: {
        customer: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
        outlet: { 
          select: { 
            id: true, 
            name: true,
            merchantId: true,
            printNote: true, // RENT receipt footer (#347)
            printBankQr: true, // bank block + VietQR on the bill (#628)
            merchant: { select: { id: true, name: true } }
          } 
        },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
        orderItems: {
          select: {
            id: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
            deposit: true,
            productId: true,
            notes: true,
            rentalDays: true,
            pricingType: true,
            pricingOptionId: true,
            pricingSnapshot: true,
            productImages: true, // Snapshot images saved when order was created
            product: { select: { id: true, name: true, barcode: true, images: true } } // Include product images for fallback
          }
        },
        payments: true
      }
    });
  },

  /**
   * Create new order (simplified API)
   */
  create: async (data: any) => {
    return await prisma.order.create({ data, include: ORDER_CREATE_INCLUDE });
  },

  /**
   * Create an order unless this create already made one (#341): a second in-flight or retried
   * POST /api/orders returns the existing order with `replay: true`. See order-create-guard.ts.
   */
  createOnce: async (
    guard: OrderCreateGuard,
    data: any,
    options?: CreateOrderOnceOptions
  ): Promise<{ order: CreatedOrder; replay: boolean; blocked?: unknown }> => {
    // #518: `blocked` is set only when options.beforeInsert refused; `order` is then null
    return await createOrderOnce(guard, data, ORDER_CREATE_INCLUDE, undefined, options);
  },

  /**
   * Update order (simplified API) - Now uses proper updateOrder function
   */
  update: async (id: number, data: any) => {
    return await updateOrder(id, data);
  },

  /**
   * Soft delete order (simplified API)
   * Sets deletedAt timestamp instead of actually deleting the record
   */
  softDelete: async (id: number) => {
    return await prisma.order.update({
      where: { id },
      data: { deletedAt: new Date() }
    });
  },

  /**
   * Restore soft-deleted order (clear deletedAt)
   */
  restore: async (id: number) => {
    const order = await prisma.order.findUnique({
      where: { id },
      select: { id: true, deletedAt: true }
    });
    if (!order) throw new Error(`Order with id ${id} not found`);
    if (!order.deletedAt) throw new Error(`Order with id ${id} is not deleted`);
    return await prisma.order.update({
      where: { id },
      data: { deletedAt: null }
    });
  },

  /**
   * Delete order (simplified API) - DEPRECATED, use softDelete instead
   */
  delete: async (id: number) => {
    return await prisma.order.delete({
      where: { id }
    });
  },

  /**
   * Search orders with simple filters (simplified API)
   */
  search: async (filters: any) => {
    const { 
      page = 1, 
      limit = 20, 
      sortBy = 'createdAt', 
      sortOrder = 'desc',
      where: whereClause, 
      // Opt-in: product names per order (dashboard lists). Off by default to keep the list query light (#349)
      includeItemNames = false,
      // #1199: `_count.payments` leaves out deposit-stage rows (notes INSTALLMENT) unless the caller declared `installments`
      includeInstallments = false,
      // #1199: revenue callers add the deposit plan and its payments so staged deposits are counted by day
      includeRevenuePlan = false,
      ...whereFilters 
    } = filters;
    const skip = (page - 1) * limit;

    // Build where clause - start with provided where clause if any
    const where: any = whereClause || {};
    
    // Always exclude soft-deleted orders
    where.deletedAt = null;
    
    // Handle merchant-level filtering (orders belong to outlets, outlets belong to merchants)
    if (whereFilters.merchantId) {
      where.outlet = {
        merchantId: whereFilters.merchantId
      };
    }
    
    // Handle outlet-level filtering (overrides merchant filter if both are present)                                                                            
    if (whereFilters.outletId) {
      // Support both simple values and complex objects like { in: [...] }
      where.outletId = whereFilters.outletId;
      // Remove outlet relation filter if outletId is specified (outletId is more specific)
      delete where.outlet;
    }
    
    // Also check if whereClause already has outletId - remove outlet relation filter in that case too
    if (where.outletId && where.outlet) {
      console.log('🔍 Removing where.outlet filter because where.outletId is already set');
      delete where.outlet;
    }
    
    if (whereFilters.customerId) where.customerId = whereFilters.customerId;
    if (whereFilters.status) where.status = whereFilters.status;
    if (whereFilters.orderType) where.orderType = whereFilters.orderType;
    
    // Filter by product (through order items)
    if (whereFilters.productId) {
      where.orderItems = {
        some: {
          productId: whereFilters.productId
        }
      };
    }
    
    // Date range
    if (whereFilters.startDate || whereFilters.endDate) {
      where.createdAt = {};
      const normalizedStart = whereFilters.startDate ? normalizeStartDate(whereFilters.startDate) : null;
      const normalizedEnd = whereFilters.endDate ? normalizeEndDate(whereFilters.endDate) : null;
      if (normalizedStart) where.createdAt.gte = normalizedStart;
      if (normalizedEnd) where.createdAt.lte = normalizedEnd;
    }

    // Text search (case-insensitive and diacritics-insensitive for customer names)
    const trimmedSearch = whereFilters.search?.trim();
    if (trimmedSearch) {
      where.OR = await buildOrderSearchConditions(trimmedSearch, whereFilters.merchantId);
    }

    // ✅ Build dynamic orderBy clause
    const orderBy: any = {};
    if (sortBy === 'orderNumber') {
      orderBy.orderNumber = sortOrder;
    } else if (sortBy === 'totalAmount') {
      orderBy.totalAmount = sortOrder;
    } else if (sortBy === 'customer') {
      orderBy.customer = { firstName: sortOrder };
    } else {
      // Default: createdAt
      orderBy.createdAt = sortOrder;
    }

    const [orders, total] = await Promise.all([
      // OPTIMIZED: Use select instead of include for better performance
      prisma.order.findMany({
        where,
        select: {
          id: true,
          orderNumber: true,
          orderType: true,
          status: true,
          totalAmount: true,
          pickupTotalAmount: true,
          depositAmount: true,
          securityDeposit: true,
          damageFee: true,
          pickupPlanAt: true,
          returnPlanAt: true,
          pickedUpAt: true,
          returnedAt: true,
          createdAt: true,
          updatedAt: true,
          ...(includeRevenuePlan ? REVENUE_PLAN_SELECT : {}),
          customer: { 
            select: { 
              id: true, 
              firstName: true, 
              lastName: true, 
              phone: true, 
              email: true 
            } 
          },
          outlet: { 
            select: { 
              id: true, 
              name: true,
              merchant: { select: { id: true, name: true } }
            } 
          },
          createdBy: { 
            select: { 
              id: true, 
              firstName: true, 
              lastName: true 
            } 
          },
          // OPTIMIZED: Count instead of loading all items
          _count: {
            select: {
              orderItems: true,
              payments: { where: paymentCountFilter(includeInstallments) }
            }
          },
          ...(includeItemNames
            ? { orderItems: { select: { quantity: true, product: { select: { name: true } } } } }
            : {})
        },
        orderBy, // ✅ Dynamic sorting
        skip,
        take: limit
      }),
      prisma.order.count({ where })
    ]);

    console.log(`📊 db.orders.search: page=${page}, skip=${skip}, limit=${limit}, total=${total}, orders=${orders.length}`);

    return {
      data: orders,
      total,
      page,
      limit,
      hasMore: skip + limit < total,
      totalPages: Math.ceil(total / limit)
    };
  },

  /**
   * Find first order matching criteria (simplified API)
   */
  findFirst: async (whereClause: any) => {
    // Handle both direct where clause and object with where property
    const where = whereClause?.where || whereClause || {};
    return await prisma.order.findFirst({
      where,
      include: {
        customer: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            email: true
          }
        },
        outlet: {
          select: {
            id: true,
            name: true
          }
        },
        orderItems: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                barcode: true
              }
            }
          }
        }
      }
    });
  },

  /**
   * Get order statistics (simplified API)
   */
  getStats: async (whereClause?: any) => {
    // Handle both direct where clause and object with where property
    const where = whereClause?.where || whereClause || {};
    return await prisma.order.count({ where });
  },

  /**
   * Group orders by field (simplified API)
   */
  groupBy: async (args: any) => {
    return await prisma.order.groupBy(args);
  },

  /**
   * Aggregate orders (simplified API)
   */
  aggregate: async (args: any) => {
    return await prisma.order.aggregate(args);
  },

  // ============================================================================
  // PERFORMANCE OPTIMIZED METHODS FOR LARGE DATASETS
  // ============================================================================

  /**
   * Get orders list with minimal data for performance (for large datasets)
   * Only essential fields for list view - no nested objects
   */
  /**
   * Search orders with orderItems included (for calendar API)
   */
  searchWithItems: async (filters: {
    merchantId?: number;
    outletId?: number;
    status?: string;
    orderType?: string;
    productId?: number;
    startDate?: Date;
    endDate?: Date;
    search?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    where?: any;
  } = {}) => {
    const {
      merchantId,
      outletId,
      status,
      orderType,
      productId,
      startDate,
      endDate,
      search,
      page = 1,
      limit = 1000,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      where: whereClause
    } = filters;

    // Build where clause
    const where: any = whereClause || {};
    
    // Always exclude soft-deleted orders
    where.deletedAt = null;
    
    console.log('🔍 searchWithItems - Original whereClause:', JSON.stringify(whereClause, null, 2));

    // Handle merchant-level filtering from whereClause first
    if (where.merchantId) {
      console.log('🔍 Found merchantId in whereClause, converting to outlet.merchantId');
      where.outlet = {
        merchantId: where.merchantId
      };
      delete where.merchantId; // Remove direct merchantId
      console.log('🔍 After conversion:', JSON.stringify(where, null, 2));
    }

    // Handle merchant-level filtering from parameters
    if (merchantId) {
      where.outlet = {
        merchantId: merchantId
      };
    }

    // Handle outlet-level filtering (overrides merchant filter if both are present)
    if (outletId) {
      where.outletId = outletId;
      // Remove outlet filter if outletId is specified
      delete where.outlet;
    }

    if (status) where.status = status;
    if (orderType) where.orderType = orderType;

    // Filter by product (through order items)
    if (productId) {
      where.orderItems = {
        some: {
          productId: productId
        }
      };
    }

    // Date range
    if (startDate || endDate) {
      where.createdAt = {};
      const normalizedStart = startDate ? normalizeStartDate(startDate) : null;
      const normalizedEnd = endDate ? normalizeEndDate(endDate) : null;
      if (normalizedStart) where.createdAt.gte = normalizedStart;
      if (normalizedEnd) where.createdAt.lte = normalizedEnd;
    }

    // Text search
    if (search) {
      where.OR = [
        { orderNumber: { contains: search } },
        { customer: { firstName: { contains: search } } },
        { customer: { lastName: { contains: search } } },
        { customer: { phone: { contains: search } } }
      ];
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          customer: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              phone: true,
              email: true,
            }
          },
          outlet: {
            select: {
              id: true,
              name: true,
              merchantId: true
            }
          },
          orderItems: {
            select: {
              id: true,
              quantity: true,
              unitPrice: true,
              totalPrice: true,
              deposit: true,
              productId: true,
              notes: true,
              rentalDays: true,
              pricingType: true,
              pricingOptionId: true,
              pricingSnapshot: true,
              productImages: true, // Snapshot images saved when order was created
              product: {
                select: {
                  id: true,
                  name: true,
                  barcode: true,
                  images: true, // Current images for fallback
                  rentPrice: true,
                  deposit: true
                }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.order.count({ where })
    ]);

    return {
      data: orders,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  },

  findManyMinimal: async (filters: {
    merchantId?: number;
    outletId?: number;
    status?: string;
    orderType?: string;
    startDate?: Date;
    endDate?: Date;
    search?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    /** client declared the `installments` capability (#1200) */
    includeInstallments?: boolean;
  } = {}) => {
    const {
      includeInstallments,
      merchantId,
      outletId,
      status,
      orderType,
      startDate,
      endDate,
      search,
      page = 1,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = filters;

    // Build where clause
    const where: any = {};
    if (merchantId) where.merchantId = merchantId;
    if (outletId) where.outletId = outletId;
    if (status) where.status = status;
    if (orderType) where.orderType = orderType;
    if (startDate || endDate) {
      where.createdAt = {};
      const normalizedStart = startDate ? normalizeStartDate(startDate) : null;
      const normalizedEnd = endDate ? normalizeEndDate(endDate) : null;
      if (normalizedStart) where.createdAt.gte = normalizedStart;
      if (normalizedEnd) where.createdAt.lte = normalizedEnd;
    }
    const trimmedSearch = search?.trim();
    if (trimmedSearch) {
      where.OR = await buildOrderSearchConditions(trimmedSearch, merchantId);
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        select: {
          id: true,
          orderNumber: true,
          orderType: true,
          status: true,
          totalAmount: true,
          pickupTotalAmount: true,
          depositAmount: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
          outletId: true,
          customerId: true,
          createdById: true,
          // Minimal customer data
          customer: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              phone: true,
              email: true
            }
          },
          // Minimal outlet data
          outlet: {
            select: {
              id: true,
              name: true,
              address: true,
              merchant: {
                select: {
                  id: true,
                  name: true
                }
              }
            }
          },
          // Minimal createdBy data
          createdBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true
            }
          }
        },
        orderBy: { [sortBy]: sortOrder },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.order.count({ where })
    ]);

    // Get item counts for each order
    const orderIds = orders.map((order: { id: number }): number => order.id);
    const itemCounts = await prisma.orderItem.groupBy({
      by: ['orderId'],
      where: { orderId: { in: orderIds } },
      _count: { id: true }
    });
    const itemCountMap = new Map(itemCounts.map((item: { orderId: number; _count: { id: number } }): [number, number] => [item.orderId, item._count.id]));

    // Get payment counts and totals
    const paymentCounts = await prisma.payment.groupBy({
      by: ['orderId'],
      where: { orderId: { in: orderIds }, ...paymentCountFilter(includeInstallments) },
      _count: { id: true },
      _sum: { amount: true }
    });
    const paymentCountMap = new Map(paymentCounts.map((payment: { orderId: number | null; _count: { id: number } }): [number, number] => [payment.orderId || 0, payment._count.id]).filter(([orderId]: [number, number]): boolean => orderId > 0));
    const totalPaidMap = new Map(paymentCounts.map((payment: { orderId: number | null; _sum: { amount: number | null } }): [number, number] => [payment.orderId || 0, payment._sum.amount || 0]).filter(([orderId]: [number, number]): boolean => orderId > 0));

    // Enhance orders with calculated fields and flattened structure
    const enhancedOrders = orders.map((order: any): any => ({
      id: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      status: order.status,
      totalAmount: order.totalAmount,
      pickupTotalAmount: order.pickupTotalAmount ?? null,
      depositAmount: order.depositAmount,
      notes: order.notes,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      
      // Flatten customer data
      customerId: order.customerId,
      customerName: order.customer ? formatFullName(order.customer.firstName, order.customer.lastName) : null,
      customerPhone: order.customer?.phone || null,
      customerEmail: order.customer?.email || null,
      
      // Flatten outlet data
      outletId: order.outletId,
      outletName: order.outlet?.name || null,
      outletAddress: order.outlet?.address || null,
      merchantId: order.outlet?.merchant?.id || null,
      merchantName: order.outlet?.merchant?.name || null,
      
      // Flatten createdBy data
      createdById: order.createdById,
      createdByName: order.createdBy ? formatFullName(order.createdBy.firstName, order.createdBy.lastName) : null,
      createdByEmail: order.createdBy?.email || null,
      
      // Calculated fields
      itemCount: itemCountMap.get(order.id) || 0,
      paymentCount: paymentCountMap.get(order.id) || 0,
      totalPaid: totalPaidMap.get(order.id) || 0
    }));

    return {
      data: enhancedOrders,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  },

  /**
   * Get orders list with complete order information for performance (for large datasets)
   * Includes all order fields, customer, outlet, createdBy, and products
   */
  findManyLightweight: async (filters: {
    merchantId?: number;
    outletId?: number;
    customerId?: number;
    status?: string;
    orderType?: string;
    productId?: number;
    startDate?: Date;
    endDate?: Date;
    dateField?: string;
    /** startDate/endDate are exact bounds (Vietnam civil days computed by the route) */
    exactDateRange?: boolean;
    search?: string;
    q?: string; // Support 'q' parameter (alias for 'search')
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    /** client declared the `installments` capability (#1200) */
    includeInstallments?: boolean;
    /** revenue callers: add the deposit plan and its payments (#1199) */
    includeRevenuePlan?: boolean;
    /** GET /api/orders for a client with `installments`: select the plan column only (#1222) */
    includeDepositPlan?: boolean;
    /** #1744: true = items received (money not settled), false = not received */
    itemsReceived?: boolean;
    /** #1751: true = marked prepared ("Đã soạn đồ" sends it with status RESERVED), false = not prepared */
    isReadyToDeliver?: boolean;
  }) => {
    const {
      itemsReceived,
      isReadyToDeliver,
      includeInstallments,
      includeRevenuePlan,
      includeDepositPlan,
      merchantId,
      outletId,
      customerId,
      status,
      orderType,
      productId,
      startDate,
      endDate,
      dateField,
      exactDateRange,
      search,
      q, // Add 'q' parameter support
      page = 1,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = filters;

    const where: any = {};
    
    // Always exclude soft-deleted orders
    where.deletedAt = null;
    
    // Build base filters
    if (outletId) {
      where.outletId = outletId;
    }
    if (customerId) {
      where.customerId = customerId;
    }
    if (status) {
      where.status = status;
    }
    if (orderType) {
      where.orderType = orderType;
    }
    // #1744 "Đã nhận đồ" chip
    if (itemsReceived !== undefined) {
      where.itemsReceivedAt = itemsReceived ? { not: null } : null;
    }
    // #1751 "Đã soạn đồ" tag (absent = no key, the list as before)
    if (isReadyToDeliver !== undefined) {
      where.isReadyToDeliver = isReadyToDeliver;
    }
    
    // Filter by product (through order items)
    if (productId) {
      where.orderItems = {
        some: {
          productId: productId
        }
      };
    }
    
    applyOrderDateRange(where, startDate, endDate, dateField, exactDateRange);

    // Handle merchant filter (through outlet relation)
    // merchantId is Int in schema, so we can use it directly (no conversion needed)
    // This must be combined with search if both are present
    const outletFilter = merchantId ? { outlet: { merchantId } } : null;

    // Search functionality: search in order number, customer name, and customer phone (diacritics-insensitive)
    // Use 'q' parameter first, fallback to 'search' for backward compatibility
    const searchQuery = (q || search)?.trim();
    if (searchQuery) {
      const searchConditions = await buildOrderSearchConditions(searchQuery, merchantId);
      
      // Combine outlet filter with search conditions using AND
      if (outletFilter) {
        // keep what the date filter put in AND (#1472)
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : []),
          outletFilter,
          { OR: searchConditions }
        ];
      } else {
      where.OR = searchConditions;
      }
    } else if (outletFilter) {
      // If no search but we have outlet filter, apply it directly
      where.outlet = outletFilter.outlet;
    }

    const listSelect: Prisma.OrderSelect = {
      id: true,
      orderNumber: true,
      orderType: true,
      status: true,
      totalAmount: true,
      pickupTotalAmount: true,
      depositAmount: true,
      cancelKeptAmount: true, // #1491: a cancelled order's row shows what the shop kept
      securityDeposit: true,
      damageFee: true,
      lateFee: true,
      discountType: true,
      discountValue: true,
      discountAmount: true,
      pickupPlanAt: true,
      returnPlanAt: true,
      pickedUpAt: true,
      returnedAt: true,
      rentalDuration: true,
      isReadyToDeliver: true,
      itemsReceivedAt: true, // #1744
      itemsReceivedByName: true,
      itemsComplete: true,
      collateralType: true,
      collateralDetails: true,
      notes: true,
      notesImages: true,
      pickupNotes: true,
      pickupNotesImages: true,
      returnNotes: true,
      returnNotesImages: true,
      damageNotes: true,
      damageNotesImages: true,
      createdAt: true,
      updatedAt: true,
      deletedAt: true, // Include deletedAt in response
      outletId: true,
      customerId: true,
      createdById: true,
      ...(includeRevenuePlan ? REVENUE_PLAN_SELECT : {}),
      // #1222: the list tells a capable client which orders have a deposit plan
      ...(includeDepositPlan && !includeRevenuePlan ? { depositPlan: true } : {}),
      // Customer data
      customer: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          email: true,
          address: true,
          city: true,
          state: true,
          zipCode: true,
          country: true
        }
      },
      // Outlet data
      outlet: {
        select: {
          id: true,
          name: true,
          address: true,
          phone: true,
          city: true,
          state: true,
          zipCode: true,
          country: true,
          merchant: {
            select: {
              id: true,
              name: true
            }
          }
        }
      },
      // CreatedBy data
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true
        }
      },
      // Include products for list view
      orderItems: {
        select: {
          id: true,
          quantity: true,
          unitPrice: true,
          totalPrice: true,
          notes: true,
          productId: true,
          rentalDays: true,
          pricingType: true,
          pricingOptionId: true,
          pricingSnapshot: true,
          product: {
            select: {
              id: true,
              name: true,
              barcode: true,
              images: true,
              rentPrice: true,
              deposit: true
            }
          }
        }
      }
    };

    let orders: any[];
    let total: number;
    if (sortBy === 'nearestTask') {
      // #389: late tasks first, then the nearest planned pickup / return, then closed orders (see ./order-nearest-task)
      const [pageIds, count] = await Promise.all([
        findNearestTaskPageIds(prisma, where, page, limit),
        prisma.order.count({ where }),
      ]);
      const rows = pageIds.length > 0
        ? await prisma.order.findMany({ where: { id: { in: pageIds } }, select: listSelect })
        : [];
      const rowById = new Map(rows.map((row: any) => [row.id, row]));
      orders = pageIds.map((id) => rowById.get(id)).filter(Boolean);
      total = count;
    } else {
      [orders, total] = await Promise.all([
        prisma.order.findMany({
          where,
          select: listSelect,
          orderBy: orderListOrderBy(sortBy, sortOrder),
          skip: (page - 1) * limit,
          take: limit
        }),
        prisma.order.count({ where })
      ]);
    }

    // Get summary counts for order items and payments (separate queries for performance)
    const orderIds = orders.map((o: { id: number }): number => o.id);
    const [itemCounts, paymentCounts] = await Promise.all([
      prisma.orderItem.groupBy({
        by: ['orderId'],
        where: { orderId: { in: orderIds } },
        _count: { id: true }
      }),
      prisma.payment.groupBy({
        by: ['orderId'],
        where: { 
          orderId: { in: orderIds },
          status: 'COMPLETED',
          ...paymentCountFilter(includeInstallments)
        },
        _sum: { amount: true },
        _count: { id: true }
      })
    ]);

    // Create lookup maps for performance
    const itemCountMap = new Map(itemCounts.map((item: { orderId: number; _count: { id: number } }): [number, number] => [item.orderId, item._count.id]));
    const paymentCountMap = new Map(paymentCounts.map((payment: { orderId: number | null; _count: { id: number } }): [number, number] => [payment.orderId || 0, payment._count.id]).filter(([orderId]: [number, number]): boolean => orderId > 0));
    const totalPaidMap = new Map(paymentCounts.map((payment: { orderId: number | null; _sum: { amount: number | null } }): [number, number] => [payment.orderId || 0, payment._sum.amount || 0]).filter(([orderId]: [number, number]): boolean => orderId > 0));

    // Enhance orders with calculated fields and flattened structure
    const enhancedOrders = orders.map((order: any): any => ({
      id: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      status: order.status,
      totalAmount: order.totalAmount,
      pickupTotalAmount: order.pickupTotalAmount ?? null,
      depositAmount: order.depositAmount,
      cancelKeptAmount: order.cancelKeptAmount ?? null, // #1491
      securityDeposit: order.securityDeposit,
      damageFee: order.damageFee,
      lateFee: order.lateFee,
      discountType: order.discountType,
      discountValue: order.discountValue,
      discountAmount: order.discountAmount,
      pickupPlanAt: order.pickupPlanAt,
      returnPlanAt: order.returnPlanAt,
      pickedUpAt: order.pickedUpAt,
      returnedAt: order.returnedAt,
      rentalDuration: order.rentalDuration,
      isReadyToDeliver: order.isReadyToDeliver,
      itemsReceivedAt: order.itemsReceivedAt ?? null, // #1744 (additive)
      itemsReceivedByName: order.itemsReceivedByName ?? null,
      itemsComplete: order.itemsComplete ?? null,
      collateralType: order.collateralType,
      collateralDetails: order.collateralDetails,
      notes: order.notes,
      notesImages: Array.isArray(order.notesImages) ? order.notesImages : undefined,
      pickupNotes: order.pickupNotes,
      pickupNotesImages: Array.isArray(order.pickupNotesImages) ? order.pickupNotesImages : undefined,
      returnNotes: order.returnNotes,
      returnNotesImages: Array.isArray(order.returnNotesImages) ? order.returnNotesImages : undefined,
      damageNotes: order.damageNotes,
      damageNotesImages: Array.isArray(order.damageNotesImages) ? order.damageNotesImages : undefined,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      // #1222: only when the caller asked (the route turns it into `hasDepositPlan`, the column never leaves the API)
      ...(includeDepositPlan && !includeRevenuePlan ? { depositPlan: order.depositPlan ?? null } : {}),
      
      // Flatten customer data (simplified)
      customerId: order.customerId,
      customerFirstName: order.customer?.firstName || null,
      customerLastName: order.customer?.lastName || null,
      customerName: order.customer ? formatFullName(order.customer.firstName, order.customer.lastName) : null,
      customerPhone: order.customer?.phone || null,
      
      // Flatten outlet data (simplified)
      outletId: order.outletId,
      outletName: order.outlet?.name || null,
      merchantName: order.outlet?.merchant?.name || null,
      
      // Flatten createdBy data
      createdById: order.createdById,
      createdByName: order.createdBy ? formatFullName(order.createdBy.firstName, order.createdBy.lastName) : null,
      
      // Order items with flattened product data
      orderItems: order.orderItems?.map((item: any): any => {
        // Priority 1: Use productImages (snapshot field saved when order was created)
        // Priority 2: Fallback to product.images (from product relation - current images)
        const snapshotImages = parseProductImages((item as any).productImages);
        const productImages = snapshotImages.length > 0 
          ? snapshotImages 
          : parseProductImages(item.product?.images);

        return {
          id: item.id,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          notes: item.notes,
          rentalDays: item.rentalDays,
          pricingType: item.pricingType,
          pricingOptionId: item.pricingOptionId,
          ...(item.pricingSnapshot ? { pricingSnapshot: item.pricingSnapshot } : {}), // #1189 (additive)
          // Flatten product data
          productId: item.productId ?? item.product?.id,
          productName: item.product?.name,
          productBarcode: item.product?.barcode,
          productImages: productImages,
          productRentPrice: item.product?.rentPrice,
          productDeposit: item.product?.deposit
        };
      }) || [],
      
      // Calculated fields
      itemCount: itemCountMap.get(order.id) || 0,
      paymentCount: paymentCountMap.get(order.id) || 0,
      totalPaid: totalPaidMap.get(order.id) || 0
    }));

    return {
      data: enhancedOrders,
      total,
      page,
      limit,
      hasMore: page * limit < total,
      totalPages: Math.ceil(total / limit)
    };
  },

  /**
   * Get order by ID with full detail data
   * Includes all order fields, customer, outlet, products, payments, and timeline
   */
  findByIdDetail: async (id: number) => {
    const order = await prisma.order.findUnique({
      where: { id, deletedAt: null }, // #739: soft-deleted orders are 404 like by number
      select: {
        id: true,
        orderNumber: true,
        depositPlan: true, // #1199 (the API strips it for clients without the `installments` capability)
        cancelKeptAmount: true,
        cancelledAt: true,
        orderType: true,
        status: true,
        totalAmount: true,
        pickupTotalAmount: true,
        depositAmount: true,
        securityDeposit: true,
        damageFee: true,
        lateFee: true,
        discountType: true,
        discountValue: true,
        discountAmount: true,
        pickupPlanAt: true,
        returnPlanAt: true,
        pickedUpAt: true,
        returnedAt: true,
        rentalDuration: true,
        isReadyToDeliver: true,
        itemsReceivedAt: true, // #1744
        itemsReceivedByName: true,
        itemsComplete: true,
        collateralType: true,
        collateralDetails: true,
        notes: true,
        notesImages: true, // Array of image URLs for notes
        pickupNotes: true,
        pickupNotesImages: true, // Array of image URLs for pickup notes
        returnNotes: true,
        returnNotesImages: true, // Array of image URLs for return notes
        damageNotes: true,
        damageNotesImages: true, // Array of image URLs for damage notes
        createdAt: true,
        updatedAt: true,
        outletId: true,
        customerId: true,
        createdById: true,
        
        // Full customer data
        customer: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            email: true,
            address: true,
            city: true,
            state: true,
            zipCode: true,
            country: true,
            dateOfBirth: true,
            notes: true,
            createdAt: true,
            updatedAt: true
          }
        },
        
        // Full outlet data
        outlet: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            city: true,
            state: true,
            zipCode: true,
            country: true,
            isActive: true,
            printNote: true, // RENT receipt footer (#347)
            printBankQr: true, // bank block + VietQR on the bill (#628)
            merchant: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                address: true,
                city: true,
                state: true,
                zipCode: true,
                country: true,
                businessType: true,
                pricingType: true,
                taxId: true,
                currency: true
              }
            }
          }
        },
        
        // Full createdBy data
        createdBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            role: true,
            isActive: true,
            createdAt: true
          }
        },
        
        // Full order items with products
        orderItems: {
          select: {
            id: true,
            orderId: true,
            productId: true,
            productName: true,
            productBarcode: true,
            productImages: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
            deposit: true,
            notes: true,
            rentalDays: true,
            pricingType: true,
            pricingOptionId: true,
            pricingSnapshot: true,
            product: {
              select: {
                id: true,
                name: true,
                barcode: true,
                images: true,
                rentPrice: true,
                deposit: true,
                description: true,
                isActive: true,
                category: {
                  select: {
                    id: true,
                    name: true,
                    description: true
                  }
                }
              }
            }
          }
        },
        
        // Full payments data
        payments: {
          select: {
            id: true,
            amount: true,
            method: true,
            status: true,
            reference: true,
            notes: true,
            installmentKey: true, // #1199 which deposit stage the row collects
            metadata: true, // #1219 the stage amount at collection (plannedAmount) keeps a collected stage PAID after a total change
            processedAt: true,
            createdAt: true,
            updatedAt: true
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    if (!order) return null;

    // Get order timeline/audit log (if exists)
    let timeline: any[] = [];
    try {
      timeline = await (prisma as any).orderAuditLog?.findMany({
        where: { orderId: id },
        select: {
          id: true,
          action: true,
          description: true,
          oldValues: true,
          newValues: true,
          createdAt: true,
          createdBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      }) || [];
    } catch (error) {
      // OrderAuditLog table might not exist
      console.log('OrderAuditLog table not found, skipping timeline');
    }

    // Calculate additional fields
    const itemCount = (order as any).orderItems?.length || 0;
    const paymentCount = (order as any).payments?.length || 0;
    const totalPaid = (order as any).payments
      ?.filter((p: any) => p.status === PAYMENT_STATUS.COMPLETED)
      .reduce((sum: number, p: any) => sum + p.amount, 0) || 0;

    return {
      ...order,
      // Calculated fields
      itemCount,
      paymentCount,
      totalPaid,
      // Timeline
      timeline
    };
  },

  /**
   * Get order detail with optimized loading
   * Loads related data only when needed
   */
  findByIdOptimized: async (id: number, options: {
    includeItems?: boolean;
    includePayments?: boolean;
    includeCustomer?: boolean;
    includeOutlet?: boolean;
  } = {}) => {
    const {
      includeItems = true,
      includePayments = true,
      includeCustomer = true,
      includeOutlet = true
    } = options;

    const select: any = {
      id: true,
      orderNumber: true,
      orderType: true,
      status: true,
      totalAmount: true,
      pickupTotalAmount: true,
      depositAmount: true,
      securityDeposit: true,
      damageFee: true,
      lateFee: true,
      discountType: true,
      discountValue: true,
      discountAmount: true,
      pickupPlanAt: true,
      returnPlanAt: true,
      pickedUpAt: true,
      returnedAt: true,
      rentalDuration: true,
      isReadyToDeliver: true,
      itemsReceivedAt: true, // #1744
      itemsReceivedByName: true,
      itemsComplete: true,
      collateralType: true,
      collateralDetails: true,
      notes: true,
      pickupNotes: true,
      returnNotes: true,
      damageNotes: true,
      createdAt: true,
      updatedAt: true,
      outletId: true,
      customerId: true,
      createdById: true
    };

    // Conditionally include relations based on options
    if (includeCustomer) {
      select.customer = {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          email: true,
          address: true,
          city: true,
          state: true,
          zipCode: true,
          country: true,
          dateOfBirth: true,
          idNumber: true,
          idType: true
        }
      };
    }

    if (includeOutlet) {
      select.outlet = {
        select: {
          id: true,
          name: true,
          address: true,
          phone: true,
          city: true,
          state: true,
          zipCode: true,
          country: true,
          merchant: {
            select: {
              id: true,
              name: true
            }
          }
        }
      };
    }

    select.createdBy = {
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true
      }
    };

    if (includeItems) {
      select.orderItems = {
        select: {
          id: true,
          quantity: true,
          unitPrice: true,
          totalPrice: true,
          deposit: true,
          productId: true,
          notes: true,
          rentalDays: true,
          pricingType: true,
          pricingOptionId: true,
          pricingSnapshot: true,
          product: {
            select: {
              id: true,
              name: true,
              barcode: true,
              description: true,
              images: true,
              category: {
                select: {
                  id: true,
                  name: true
                }
              }
            }
          }
        }
      };
    }

    if (includePayments) {
      select.payments = {
        select: {
          id: true,
          amount: true,
          currency: true,
          method: true,
          type: true,
          status: true,
          reference: true,
          transactionId: true,
          invoiceNumber: true,
          description: true,
          notes: true,
          failureReason: true,
          processedAt: true,
          processedBy: true,
          createdAt: true
        }
      };
    }

    return await prisma.order.findUnique({
      where: { id, deletedAt: null },
      select
    });
  },

  /**
   * Search orders with cursor-based pagination for large datasets
   * More efficient than offset-based pagination for large datasets
   * Includes complete order information and products
   */
  searchWithCursor: async (filters: {
    merchantId?: number;
    outletId?: number;
    status?: string;
    orderType?: string;
    startDate?: Date;
    endDate?: Date;
    cursor?: string;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) => {
    const {
      merchantId,
      outletId,
      status,
      orderType,
      startDate,
      endDate,
      cursor,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = filters;

    const where: any = {
      deletedAt: null // Exclude soft-deleted orders
    };
    
    if (merchantId) {
      where.outlet = { merchantId };
    }
    if (outletId) {
      where.outletId = outletId;
    }
    if (status) {
      where.status = status;
    }
    if (orderType) {
      where.orderType = orderType;
    }
    if (startDate || endDate) {
      where.createdAt = {};
      const normalizedStart = startDate ? normalizeStartDate(startDate) : null;
      const normalizedEnd = endDate ? normalizeEndDate(endDate) : null;
      if (normalizedStart) where.createdAt.gte = normalizedStart;
      if (normalizedEnd) where.createdAt.lte = normalizedEnd;
    }

    // Add cursor condition for pagination
    if (cursor) {
      const cursorCondition = sortOrder === 'desc' 
        ? { [sortBy]: { lt: new Date(cursor) } }
        : { [sortBy]: { gt: new Date(cursor) } };
      where.AND = [cursorCondition];
    }

    const orders = await prisma.order.findMany({
      where,
      select: {
        id: true,
        orderNumber: true,
        orderType: true,
        status: true,
        totalAmount: true,
        pickupTotalAmount: true,
        depositAmount: true,
        securityDeposit: true,
        damageFee: true,
        lateFee: true,
        discountType: true,
        discountValue: true,
        discountAmount: true,
        pickupPlanAt: true,
        returnPlanAt: true,
        pickedUpAt: true,
        returnedAt: true,
        rentalDuration: true,
        isReadyToDeliver: true,
        itemsReceivedAt: true, // #1744
        itemsReceivedByName: true,
        itemsComplete: true,
        collateralType: true,
        collateralDetails: true,
        notes: true,
        notesImages: true, // Array of image URLs for notes
        pickupNotes: true,
        pickupNotesImages: true, // Array of image URLs for pickup notes
        returnNotes: true,
        returnNotesImages: true, // Array of image URLs for return notes
        damageNotes: true,
        damageNotesImages: true, // Array of image URLs for damage notes
        createdAt: true,
        updatedAt: true,
        outletId: true,
        customerId: true,
        createdById: true,
        customer: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            email: true,
            address: true,
            city: true,
            state: true,
            zipCode: true,
            country: true
          }
        },
        outlet: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            city: true,
            state: true,
            zipCode: true,
            country: true,
            merchant: {
              select: {
                id: true,
                name: true
              }
            }
          }
        },
        createdBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        // Include products for list view
        orderItems: {
          select: {
            id: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
            notes: true,
            productId: true,
            rentalDays: true,
            pricingType: true,
            pricingOptionId: true,
            pricingSnapshot: true,
            product: {
              select: {
                id: true,
                name: true,
                barcode: true,
                images: true,
                rentPrice: true,
                deposit: true
              }
            }
          }
        }
      },
      orderBy: { [sortBy]: sortOrder },
      take: limit + 1 // Take one extra to check if there are more
    });

    const hasMore = orders.length > limit;
    if (hasMore) {
      orders.pop(); // Remove the extra item
    }

    const nextCursor = hasMore && orders.length > 0 
      ? orders[orders.length - 1][sortBy as keyof typeof orders[0]]?.toString()
      : null;

    return {
      data: orders,
      hasMore,
      nextCursor
    };
  },

  /**
   * Get order statistics for dashboard (optimized aggregation)
   */
  getStatistics: async (filters: {
    merchantId?: number;
    outletId?: number;
    startDate?: Date;
    endDate?: Date;
    /** startDate/endDate are exact bounds already (civil days computed by the route) */
    exactDateRange?: boolean;
  }) => {
    const { merchantId, outletId, startDate, endDate, exactDateRange } = filters;

    const where: any = {
      deletedAt: null // Exclude soft-deleted orders
    };

    if (merchantId) {
      where.outlet = { merchantId };
    }
    if (outletId) {
      where.outletId = outletId;
    }
    if (startDate || endDate) {
      // Vietnam civil days (#594); `exactDateRange` keeps a route's own bounds (other `timeZone`)
      where.createdAt = {};
      const normalizedStart = startDate ? (exactDateRange ? startDate : normalizeStartDate(startDate)) : null;
      const normalizedEnd = endDate ? (exactDateRange ? endDate : normalizeEndDate(endDate)) : null;
      if (normalizedStart) where.createdAt.gte = normalizedStart;
      if (normalizedEnd) where.createdAt.lte = normalizedEnd;
    }
    // Money excludes CANCELLED orders (revenue rule); counts and breakdowns keep every status
    const revenueWhere = { ...where, status: { not: ORDER_STATUS.CANCELLED } };

    const [
      totalOrders,
      totalRevenue,
      statusBreakdown,
      typeBreakdown,
      recentOrders
    ] = await Promise.all([
      // Total orders count
      prisma.order.count({ where }),
      
      // Total revenue
      prisma.order.aggregate({
        where: revenueWhere,
        _sum: { totalAmount: true }
      }),

      // Status breakdown. `_count._all`: `_count: { id }` with the merchant (outlet relation) filter
      // made Postgres fail with `column reference "id" is ambiguous`, so the whole call failed for shops.
      prisma.order.groupBy({
        by: ['status'],
        where,
        _count: { _all: true }
      }),

      // Type breakdown
      prisma.order.groupBy({
        by: ['orderType'],
        where,
        _count: { _all: true }
      }),
      
      // Recent orders (last 10)
      prisma.order.findMany({
        where,
        select: {
          id: true,
          orderNumber: true,
          orderType: true,
          status: true,
          totalAmount: true,
          createdAt: true,
          customer: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              phone: true
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: 10
      })
    ]);

    return {
      totalOrders,
      totalRevenue: totalRevenue._sum.totalAmount || 0,
      statusBreakdown: statusBreakdown.reduce((acc: Record<string, number>, item: { status: string; _count: { _all: number } }): Record<string, number> => {
        acc[item.status] = item._count._all;
        return acc;
      }, {} as Record<string, number>),
      typeBreakdown: typeBreakdown.reduce((acc: Record<string, number>, item: { orderType: string; _count: { _all: number } }): Record<string, number> => {
        acc[item.orderType] = item._count._all;
        return acc;
      }, {} as Record<string, number>),
      recentOrders
    };
  }
};
