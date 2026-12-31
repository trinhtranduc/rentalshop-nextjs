import { NextRequest, NextResponse } from 'next/server';
import { withPermissions } from '@rentalshop/auth/server';
import { db } from '@rentalshop/database';
import { ORDER_TYPE, ORDER_STATUS, USER_ROLE, isOutletRole } from '@rentalshop/constants';
import { handleApiError, ResponseBuilder, formatFullName } from '@rentalshop/utils';
import {
  aggregateConflictingQuantities,
  buildAvailabilityMetrics,
  heldInWindowWhere,
  mapAvailabilityOrderDisplay,
  orderOverlapsAvailabilityBounds,
  peakHeldInWindow,
  resolveAvailabilityQueryWindow,
  resolveTotalAvailableStock,
  AVAILABILITY_CALENDAR_TIMEZONE,
} from '../../../../../lib/availability';
import { z } from 'zod';

// Validation schema for availability query
const availabilityQuerySchema = z.object({
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  // Support single date format (YYYY-MM-DD) for backward compatibility
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format').optional(),
  quantity: z.coerce.number().min(1).default(1),
  // Support for more granular time-based checking
  includeTimePrecision: z.coerce.boolean().optional().default(true),
  timeZone: z.string().optional().default('UTC'), // Support timezone for proper time comparison
  // Include all orders (RETURNED, CANCELLED, etc.) in response - default false (only active)
  includeAllOrders: z.coerce.boolean().optional().default(false),
  // Exclude a specific order from conflict check (used when editing an existing order)
  excludeOrderId: z.coerce.number().int().positive().optional(),
});

/**
 * GET /api/products/[id]/availability
 * Check product availability and booking conflicts with precise time-based checking
 * 
 * Authorization: All roles with 'products.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN, OUTLET_STAFF
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 * 
 * Query parameters:
 * - startDate: ISO datetime string for rental start (e.g., "2024-01-15T09:30:00Z")
 * - endDate: ISO datetime string for rental end (e.g., "2024-01-20T17:00:00Z")
 * - quantity: Number of items requested (default: 1)
 * - includeTimePrecision: Boolean to enable precise hour/minute checking (default: true)
 * - timeZone: Timezone for time calculations (default: "UTC")
 * 
 * Response includes:
 * - Real-time stock availability across all outlets
 * - Hour-by-hour conflict analysis during rental period
 * - Detailed breakdown by outlet with precise timing
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { id } = resolvedParams;
  return withPermissions(['products.view'], { requireActiveSubscription: false })(async (request, { user, userScope }) => {
    try {
      console.log('🔍 GET /api/products/[id]/availability - Product ID:', id);

      // Validate product ID format
      if (!/^\d+$/.test(id)) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_PRODUCT_ID_FORMAT'),
          { status: 400 }
        );
      }

      const productId = parseInt(id);
      const { searchParams } = new URL(request.url);
      const query = Object.fromEntries(searchParams.entries());

      // Validate query parameters
      const parsedQuery = availabilityQuerySchema.safeParse(query);
      if (!parsedQuery.success) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_QUERY_PARAMETERS'),
          { status: 400 }
        );
      }

      const { startDate, endDate, date, quantity, includeTimePrecision, timeZone, includeAllOrders, excludeOrderId } = parsedQuery.data;

      // Get user scope for merchant isolation
      const userMerchantId = userScope.merchantId;
      const userOutletId = userScope.outletId;
      
      if (!userMerchantId) {
        return NextResponse.json(
          ResponseBuilder.error('MERCHANT_ASSOCIATION_REQUIRED'),
          { status: 400 }
        );
      }

      // Determine outlet ID based on user role
      let finalOutletId: number;
      const { outletId } = query;
      
      if (isOutletRole(user.role)) {
        // Outlet users: use query outletId if provided, otherwise use their assigned outlet
        // Outlet roles read only their own outlet's stock and bookings (#732)
        if (outletId && Number(outletId) !== userOutletId) {
          return NextResponse.json(
            ResponseBuilder.error('NO_OUTLET_ACCESS'),
            { status: 403 }
          );
        }
        finalOutletId = outletId ? parseInt(outletId) : (userOutletId || 0);
      } else if (user.role === USER_ROLE.MERCHANT && !outletId) {
        // A merchant login has no outlet (#398): use the merchant's default outlet, else its only active one
        const defaultOutlet = await db.outlets.findDefaultForMerchant(userMerchantId);
        if (!defaultOutlet) {
          return NextResponse.json(
            ResponseBuilder.error('OUTLET_REQUIRED'),
            { status: 400 }
          );
        }
        finalOutletId = defaultOutlet.id;
      } else if (user.role === USER_ROLE.MERCHANT || user.role === USER_ROLE.ADMIN) {
        // Merchants sending an outletId, and admins (who must send one)
        if (!outletId) {
          return NextResponse.json(
            ResponseBuilder.error('OUTLET_REQUIRED'),
            { status: 400 }
          );
        }
        finalOutletId = parseInt(outletId);
      } else {
        // Fallback for unknown roles
        return NextResponse.json(
          ResponseBuilder.error('INVALID_USER_ROLE'),
          { status: 400 }
        );
      }

      // Validate finalOutletId
      if (!finalOutletId || finalOutletId <= 0) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_OUTLET_ID'),
          { status: 400 }
        );
      }

      // 1. Check if product exists and get basic info
      const product = await db.products.findById(productId);
      if (!product) {
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_NOT_FOUND'),
          { status: 404 }
        );
      }

      // Verify product belongs to user's merchant scope
      // Use product.merchant.id (public ID) for comparison, not product.merchantId (CUID)
      const productMerchantId = product.merchant?.id;
      if (user.role !== USER_ROLE.ADMIN && productMerchantId !== userMerchantId) {
        console.log('❌ Product does not belong to user\'s merchant:', {
          productMerchantId: productMerchantId,
          userMerchantId: userMerchantId
        });
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_ACCESS_DENIED'),
          { status: 403 }
        );
      }

      // 2. Get current stock availability from specific outlet
      const outletStock = await db.prisma.outletStock.findFirst({
        where: {
          productId: productId,
          outletId: finalOutletId,
        },
        include: {
          outlet: {
            select: {
              id: true,
              name: true,
              address: true,
            },
          },
        },
      });

      if (!outletStock) {
        return NextResponse.json(
          ResponseBuilder.error('PRODUCT_OUTLET_NOT_FOUND'),
          { status: 404 }
        );
      }

      // Get stock info for single outlet
      const totalStock = outletStock.stock;
      // NOTE: outletStock.renting reflects CURRENT state (how many are out now),
      // NOT how many will be out during the checked period.
      // We'll calculate period-specific renting below after conflict check.
      const currentRenting = outletStock.renting;

      // Prefer outletStock.available — updated by SALE (permanent) and RENT PICKUPED/RETURN flows.
      const totalAvailableStock = resolveTotalAvailableStock(outletStock);

      console.log('🔍 Stock summary:', {
        totalStock,
        totalAvailableStock,
        currentRenting,
        requestedQuantity: quantity,
        outletId: finalOutletId,
        productId: productId,
        note: 'totalAvailableStock from outletStock.available (includes SALE); effectivelyAvailable is date-specific',
      });

      // 3. Check basic stock availability
      const stockAvailable = totalAvailableStock >= quantity;
      
      // If no rental dates provided, return basic stock info
      if (!date && (!startDate || !endDate)) {
        return NextResponse.json(
          ResponseBuilder.success('AVAILABILITY_CHECKED', {
            productId,
            productName: product.name,
            totalStock,
            totalAvailableStock,
            totalRenting: currentRenting,
            requestedQuantity: quantity,
            isAvailable: stockAvailable,
            availabilityByOutlet: [{
              outletId: outletStock.outlet.id,
              outletName: outletStock.outlet.name,
              stock: outletStock.stock,
              available: outletStock.available,
              renting: outletStock.renting,
            }],
            conflicts: [],
            message: stockAvailable 
              ? `Available: ${totalAvailableStock} units` 
              : `Insufficient stock: need ${quantity}, have ${totalAvailableStock}`,
          })
        );
      }

      // 4. Parse rental dates — shop civil day (VN), same as Lịch Thuê / occupancy calendar.
      // Store app still sends UTC day windows (T00:00Z…T23:59Z); reinterpret those here
      // so App Store builds highlight the correct day without a client update.
      const resolvedWindow = resolveAvailabilityQueryWindow({ date, startDate, endDate });
      if (!resolvedWindow) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_RENTAL_DATES'),
          { status: 400 }
        );
      }
      const rentalStart = resolvedWindow.start;
      const rentalEnd = resolvedWindow.end;

      // Validate date range
      // Allow same-day rentals (rentalStart === rentalEnd is OK)
      // Only reject if return date is before pickup date
      if (rentalStart > rentalEnd) {
        return NextResponse.json(
          ResponseBuilder.error('INVALID_RENTAL_DATES'),
          { status: 400 }
        );
      }

      // Prefer shop TZ for local display strings when client left default UTC
      const effectiveTimeZone =
        timeZone && timeZone !== 'UTC' ? timeZone : AVAILABILITY_CALENDAR_TIMEZONE;

      // Calculate precise duration
      const durationMs = rentalEnd.getTime() - rentalStart.getTime();
      const durationHours = durationMs / (1000 * 60 * 60);
      const durationDays = Math.ceil(durationMs / (1000 * 60 * 60 * 24));
      
      console.log('🔍 Rental period analysis:', {
        start: rentalStart.toISOString(),
        end: rentalEnd.toISOString(),
        durationHours: Math.round(durationHours * 100) / 100,
        durationDays,
        civilDayYmd: resolvedWindow.civilDayYmd,
        timeZone: effectiveTimeZone,
        includeTimePrecision
      });

      // 5. Find existing orders that overlap with the requested rental period
      // IMPORTANT: Only check RENT orders for conflicts (SALE orders don't affect availability for rentals)
      // This checks for orders where:
      // - Order items contain this product
      // - Order is a RENT type (not SALE - SALE orders permanently reduce stock, not renting)
      // - Order status indicates it's active (RESERVED, PICKUPED)
      // - Rental period overlaps with requested period
      // - Order belongs to the SPECIFIC outlet (not all merchant outlets)
      
      console.log('🔍 Conflict query params:', {
        outletId: finalOutletId,
        rentalStart: rentalStart.toISOString(),
        rentalEnd: rentalEnd.toISOString(),
        days: `${resolvedWindow.fromYmd}..${resolvedWindow.toYmd}`,
        productId,
        queryVersion: 'v2-simplified-overlap'
      });

      const loadedOrders = await db.prisma.order.findMany({
        where: {
          orderType: ORDER_TYPE.RENT as any, // Only RENT orders affect rental availability
          status: {
            in: [ORDER_STATUS.RESERVED as any, ORDER_STATUS.PICKUPED as any] // Active rental orders
          },
          // CRITICAL FIX: Filter by specific outlet, not all merchant outlets
          outletId: finalOutletId,
          deletedAt: null,
          // Exclude a specific order from conflict check (used when editing an existing order)
          ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
          // Overlap (inclusive VN civil days of the window, #590): orderPickup < day-bounds end AND orderReturn >= start
          // Same-day rentals store pickup==return at VN midnight — `gt` would miss them.
          // #1860: the pickup is the real hand-over of a PICKUPED order; received orders hold nothing.
          ...heldInWindowWhere(resolvedWindow.bounds.start, resolvedWindow.bounds.end),
          orderItems: {
            some: {
              productId: productId,
            }
          }
        },
        include: {
          orderItems: {
            where: {
              productId: productId,
            },
            select: {
              productId: true,
              quantity: true,
              rentalDays: true,
            }
          },
          outlet: {
            select: {
              id: true,
              name: true,
            }
          },
          customer: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              phone: true,
            }
          }
        },
        orderBy: {
          pickupPlanAt: 'asc'
        }
      });

      // #1860: the query loads a superset; keep the orders that hold a day of the window
      const conflictingOrders = loadedOrders.filter((order) => orderOverlapsAvailabilityBounds(order, resolvedWindow.bounds));

      console.log('🔍 Conflicting orders found:', conflictingOrders.length, conflictingOrders.map(o => ({
        id: o.id, orderNumber: o.orderNumber, status: o.status, outletId: o.outletId,
        pickup: o.pickupPlanAt?.toISOString(), return: o.returnPlanAt?.toISOString()
      })));

      // 5b. All orders for this product (mobile history sheet).
      // Date tap only affects isConflict flags — not which rows are returned.
      // includeAllOrders=true → every order type/status; false → active RENT only.
      const ordersWhereClause: any = {
        outletId: finalOutletId,
        deletedAt: null,
        orderItems: {
          some: {
            productId: productId,
          }
        }
      };

      if (!includeAllOrders) {
        ordersWhereClause.orderType = ORDER_TYPE.RENT as any;
        ordersWhereClause.status = {
          in: [ORDER_STATUS.RESERVED as any, ORDER_STATUS.PICKUPED as any]
        };
      }
      
      const allOrdersForDisplay = await db.prisma.order.findMany({
        where: ordersWhereClause,
        include: {
          orderItems: {
            where: {
              productId: productId,
            },
            select: {
              productId: true,
              quantity: true,
              rentalDays: true,
            }
          },
          customer: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              phone: true,
            }
          }
        },
        orderBy: {
          pickupPlanAt: 'asc'
        }
      });

      // Build conflict order IDs set for marking. The sum of every touching order is not
      // how many units the period blocks: that is the busiest civil day (both ends included).
      const {
        reservedConflictQuantity,
        conflictOrderIds,
      } = aggregateConflictingQuantities(productId, finalOutletId, conflictingOrders);
      const conflictingQuantity = peakHeldInWindow({
        fromYmd: resolvedWindow.fromYmd,
        toYmd: resolvedWindow.toYmd,
        orders: conflictingOrders.map((order) => ({
          pickupPlanAt: order.pickupPlanAt,
          returnPlanAt: order.returnPlanAt,
          status: order.status,
          pickedUpAt: order.pickedUpAt,
          itemsReceivedAt: order.itemsReceivedAt,
          quantity: order.orderItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0),
        })),
      });

      // 6. Calculate conflicts for single outlet with precise time analysis
      const outletConflicts = {
        outletId: finalOutletId,
        outletName: outletStock.outlet.name,
        conflictingQuantity,
        reservedConflictQuantity,
        conflicts: [] as Array<{
          orderNumber: string;
          customerName: string;
          pickupDate: string;
          returnDate: string;
          pickupDateLocal: string;
          returnDateLocal: string;
          quantity: number;
          conflictDuration: number; // in milliseconds
          conflictHours: number;
          conflictType: 'pickup_overlap' | 'return_overlap' | 'period_overlap' | 'complete_overlap';
        }>
      };

      // CRITICAL FIX: Only count orders from the specific outlet and validate order status
      conflictingOrders.forEach(order => {
        // Double-check that order belongs to the correct outlet
        if (order.outletId !== finalOutletId) {
          console.warn(`Order ${order.orderNumber} belongs to outlet ${order.outletId}, expected ${finalOutletId}`);
          return; // Skip this order
        }
        
        // Only count active rental orders
        if (order.orderType !== ORDER_TYPE.RENT || ![ORDER_STATUS.RESERVED, ORDER_STATUS.PICKUPED].includes(order.status as any)) {
          console.warn(`Order ${order.orderNumber} is not an active rental order (type: ${order.orderType}, status: ${order.status})`);
          return; // Skip this order
        }
        
        order.orderItems.forEach((item: any) => {
          // Only count items for the specific product
          if (item.productId === productId) {
            // Calculate precise conflict analysis if time precision is enabled
            const orderPickup = order.pickupPlanAt;
            const orderReturn = order.returnPlanAt;
            
            if (orderPickup && orderReturn) {
              // Determine conflict type and duration
              let conflictType: 'pickup_overlap' | 'return_overlap' | 'period_overlap' | 'complete_overlap';
              let conflictStart: Date;
              let conflictEnd: Date;
              
              if (orderPickup <= rentalStart && orderReturn >= rentalEnd) {
                // Order completely encompasses requested period
                conflictType = 'complete_overlap';
                conflictStart = rentalStart;
                conflictEnd = rentalEnd;
              } else if (orderPickup <= rentalStart && orderReturn > rentalStart) {
                // Order starts before and ends during requested period
                conflictType = 'period_overlap';
                conflictStart = rentalStart;
                conflictEnd = orderReturn;
              } else if (orderPickup < rentalEnd && orderReturn >= rentalEnd) {
                // Order starts during and ends after requested period
                conflictType = 'period_overlap';
                conflictStart = orderPickup;
                conflictEnd = rentalEnd;
              } else {
                // Order is completely within requested period
                conflictType = 'complete_overlap';
                conflictStart = orderPickup;
                conflictEnd = orderReturn;
              }
              
              const conflictMs = conflictEnd.getTime() - conflictStart.getTime();
              const conflictHours = conflictMs / (1000 * 60 * 60);
              
              outletConflicts.conflicts.push({
                orderNumber: order.orderNumber,
                customerName: formatFullName(order.customer?.firstName, order.customer?.lastName) || '',
                pickupDate: orderPickup.toISOString(),
                returnDate: orderReturn.toISOString(),
                pickupDateLocal: includeTimePrecision 
                  ? orderPickup.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })
                  : orderPickup.toLocaleDateString('en-US'),
                returnDateLocal: includeTimePrecision 
                  ? orderReturn.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })
                  : orderReturn.toLocaleDateString('en-US'),
                quantity: item.quantity,
                conflictDuration: conflictMs,
                conflictHours: Math.round(conflictHours * 100) / 100,
                conflictType,
              });
            } else {
              // Fallback for orders without precise times
              outletConflicts.conflicts.push({
                orderNumber: order.orderNumber,
                customerName: formatFullName(order.customer?.firstName, order.customer?.lastName) || '',
                pickupDate: orderPickup?.toISOString() || '',
                returnDate: orderReturn?.toISOString() || '',
                pickupDateLocal: orderPickup ? 
                  (includeTimePrecision 
                    ? orderPickup.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })
                    : orderPickup.toLocaleDateString('en-US'))
                  : 'Unknown',
                returnDateLocal: orderReturn ? 
                  (includeTimePrecision 
                    ? orderReturn.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })
                    : orderReturn.toLocaleDateString('en-US'))
                  : 'Unknown',
                quantity: item.quantity,
                conflictDuration: 0,
                conflictHours: 0,
                conflictType: 'complete_overlap',
              });
            }
          }
        });
      });

      // 7. Determine final availability considering conflicts for single outlet
      const availabilityMetrics = buildAvailabilityMetrics({
        outletStock: {
          stock: outletStock.stock,
          available: outletStock.available,
          renting: outletStock.renting,
          outlet: outletStock.outlet,
        },
        conflictingQuantity,
        reservedConflictQuantity,
        requestedQuantity: quantity,
      });

      const {
        effectivelyAvailable,
        canFulfillRequest,
        isAvailable,
        availabilityByOutlet: availabilityResult,
      } = availabilityMetrics;

      // Enhanced logging for debugging rental calculation
      console.log('🔍 Rental calculation summary:', {
        outletId: finalOutletId,
        productId: productId,
        totalStock,
        totalRenting: conflictingQuantity,
        totalAvailableStock,
        conflictingQuantity,
        reservedConflictQuantity,
        effectivelyAvailable,
        requestedQuantity: quantity,
        canFulfillRequest,
        conflictingOrdersCount: conflictingOrders.length,
        note: 'PICKUPED-only overlap: totalAvailableStock - conflicts; RESERVED overlap: totalStock - conflicts; no overlap: totalStock',
        conflictsDetails: outletConflicts.conflicts.map(c => ({
          orderNumber: c.orderNumber,
          quantity: c.quantity,
          conflictType: c.conflictType
        }))
      });

      const availabilityResultWithConflicts = {
        ...availabilityResult,
        // Override renting to reflect period-specific value (conflictingQuantity)
        // instead of current DB state (outletStock.renting)
        renting: conflictingQuantity,
        // Override available to reflect period-specific availability
        // Mobile uses this field for "Có sẵn" display
        available: effectivelyAvailable,
        conflicts: outletConflicts.conflicts,
      };

      return NextResponse.json(
        ResponseBuilder.success('AVAILABILITY_CHECKED', {
          productId,
          productName: product.name,
          totalStock,
          // Period-specific available (accounts for conflicts during checked period)
          totalAvailableStock: effectivelyAvailable,
          totalRenting: conflictingQuantity,
          requestedQuantity: quantity,
          rentalPeriod: {
            startDate: rentalStart.toISOString(),
            endDate: rentalEnd.toISOString(),
            startDateLocal: includeTimePrecision 
              ? rentalStart.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })
              : rentalStart.toLocaleDateString('en-US'),
            endDateLocal: includeTimePrecision 
              ? rentalEnd.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })
              : rentalEnd.toLocaleDateString('en-US'),
            durationMs,
            durationHours: Math.round(durationHours * 100) / 100,
            durationDays,
            timeZone: effectiveTimeZone,
            includeTimePrecision,
          },
          // Simplified: isAvailable = canFulfillRequest (already accounts for stock and conflicts)
          isAvailable,
          // Keep stockAvailable for backward compatibility and informational purposes
          stockAvailable,
          hasNoConflicts: conflictingOrders.length === 0,
          availabilityByOutlet: [availabilityResultWithConflicts],
          bestOutlet: {
            outletId: availabilityResultWithConflicts.outletId,
            outletName: availabilityResultWithConflicts.outletName,
            effectivelyAvailable: availabilityResultWithConflicts.effectivelyAvailable,
          },
          totalConflictsFound: outletConflicts.conflicts.length,
          // All orders for this product (for mobile order list display).
          // isConflict marks overlap with the tapped day; those rows are listed first.
          orders: allOrdersForDisplay
            .map((order) =>
              mapAvailabilityOrderDisplay(
                order,
                productId,
                conflictOrderIds.has(order.id)
              )
            )
            .sort((a, b) => Number(b.isConflict) - Number(a.isConflict)),
          // Enhanced message with time precision
          message: isAvailable
            ? includeTimePrecision
              ? `Available for rental from ${rentalStart.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })} to ${rentalEnd.toLocaleString('en-US', { timeZone: effectiveTimeZone, hour12: false })} (${Math.round(durationHours * 100) / 100} hours)`
              : `Available for rental from ${rentalStart.toLocaleDateString()} to ${rentalEnd.toLocaleDateString()} (${durationDays} days)`
            : stockAvailable
            ? `Stock available but conflicts during requested period ${includeTimePrecision ? `(${Math.round(durationHours * 100) / 100} hours)` : `(${durationDays} days)`}`
            : `Insufficient stock: need ${quantity}, have ${totalAvailableStock}`,
        })
      );

    } catch (error: any) {
      console.error('Error in GET /api/products/[id]/availability:', error);
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}
