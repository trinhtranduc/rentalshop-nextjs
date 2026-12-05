import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@rentalshop/database';
import { handleApiError, ResponseBuilder } from '@rentalshop/utils';
import { buildCorsHeaders } from '@rentalshop/utils/server';
import { fewestLeft, loadBookingOutlet, loadProductsDays, loadShowPublicStock, todayVnKey, validateCalendarWindow } from '../../../../../lib/booking-requests';
import { publicJson, resolveBookingShop } from '../../../../../lib/booking-public';

const MAX_PRODUCTS = 100;
/** the lib takes a transaction client; the shared client has the same calls */
type Db = Parameters<typeof loadBookingOutlet>[0];

const querySchema = z.object({
  outletId: z.coerce.number().int().positive(),
  from: z.string(),
  to: z.string(),
  productIds: z
    .string()
    .transform((v) => v.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(z.coerce.number().int().positive()).min(1).max(MAX_PRODUCTS)),
});

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(request) });
}

/**
 * GET /api/public/[tenantKey]/stock?outletId&from=YYYY-MM-DD&to=YYYY-MM-DD&productIds=1,2,3 (#1722)
 * Public, no login (the rental cart of the shop page). For each product of the shop: the fewest units left at the outlet
 * over the Vietnam civil days from–to (past days count 0) and the first day with that count. Counts only when the shop
 * turned on "Hiện còn / hết trên lịch đặt thuê" (#1646); otherwise `showStock: false` and no products. At most 100
 * products and 62 days. Products of other shops, inactive or deleted ones are left out.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ tenantKey: string }> | { tenantKey: string } }
) {
  try {
    const { tenantKey } = await Promise.resolve(params);
    const resolved = await resolveBookingShop(request, tenantKey);
    if ('response' in resolved) return resolved.response;
    const { shop } = resolved;

    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    if (!parsed.success) return publicJson(request, ResponseBuilder.validationError(parsed.error.flatten()), 400);
    const { outletId, from, to, productIds } = parsed.data;
    if (!validateCalendarWindow(from, to)) return publicJson(request, ResponseBuilder.error('INVALID_DATE_RANGE'), 400);

    const prisma = db.prisma as unknown as Db;
    const outlet = await loadBookingOutlet(prisma, shop.id, outletId);
    if (!outlet) return publicJson(request, ResponseBuilder.error('BOOKING_OUTLET_UNAVAILABLE'), 400);

    const showStock = await loadShowPublicStock(db.prisma, shop.id);
    if (!showStock) {
      return publicJson(request, ResponseBuilder.success('BOOKING_STOCK', { outletId, from, to, showStock: false, products: [] }));
    }

    const owned = await db.prisma.product.findMany({
      where: { id: { in: [...new Set(productIds)] }, merchantId: shop.id, isActive: true, deletedAt: null },
      select: { id: true },
    });
    const ids = owned.map((p: { id: number }) => p.id);
    const byProduct = await loadProductsDays(prisma, { productIds: ids, outletId, fromYmd: from, toYmd: to });
    const today = todayVnKey();
    const products = ids
      .map((productId: number) => {
        const fewest = fewestLeft(byProduct.get(productId) ?? [], today);
        return fewest ? { productId, available: fewest.available, date: fewest.date } : null;
      })
      .filter(Boolean);
    return publicJson(request, ResponseBuilder.success('BOOKING_STOCK', { outletId, from, to, showStock: true, products }));
  } catch (error) {
    console.error('Error in GET /api/public/[tenantKey]/stock:', error);
    const { response, statusCode } = handleApiError(error);
    return publicJson(request, response, statusCode);
  }
}
