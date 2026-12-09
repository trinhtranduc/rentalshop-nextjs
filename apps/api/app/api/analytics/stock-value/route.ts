import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withPermissions } from '@rentalshop/auth/server';
import { db, prisma } from '@rentalshop/database';
import { handleApiError, ResponseBuilder } from '@rentalshop/utils';
import { resolveAnalyticsOutletFilter } from '@rentalshop/utils/server';
import { API, USER_ROLE } from '@rentalshop/constants';
import { narrowAnalyticsOutletFilter } from '../../../../lib/analytics-outlets';
import { buildStockValue, loadStockValue } from '../../../../lib/stock-value';

/**
 * GET /api/analytics/stock-value (#1745 Vốn hàng)
 * Products, units, cost total (costPrice × stock) and money earned from rentals that were handed over, from the shop's
 * start. Rules: apps/api/lib/stock-value.ts.
 *
 * Roles: MERCHANT (every outlet of the shop, or `outletIds=1,3` of its own) and OUTLET_ADMIN (own outlet, `outletIds`
 * ignored). Others: 403 (staff never see cost prices).
 * Query: outletIds?, productId? (one product, for the product detail box), page (1), limit (50, max 200).
 * `summary` covers every row, `items` the page.
 */
const querySchema = z.object({
  productId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const GET = withPermissions(['analytics.view.products'])(async (request, { user, userScope }) => {
  try {
    if (user.role !== USER_ROLE.MERCHANT && user.role !== USER_ROLE.OUTLET_ADMIN) {
      return NextResponse.json(ResponseBuilder.error('FORBIDDEN'), { status: API.STATUS.FORBIDDEN });
    }

    const { searchParams } = new URL(request.url);
    const parsed = querySchema.safeParse({
      productId: searchParams.get('productId') || undefined,
      page: searchParams.get('page') || undefined,
      limit: searchParams.get('limit') || undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(ResponseBuilder.error('INVALID_QUERY'), { status: API.STATUS.BAD_REQUEST });
    }
    const { productId, page, limit } = parsed.data;

    const scoped = narrowAnalyticsOutletFilter(
      await resolveAnalyticsOutletFilter(db, user, userScope),
      user.role,
      searchParams.get('outletIds')
    );
    if (!scoped.ok) {
      return NextResponse.json(ResponseBuilder.error(scoped.code), { status: scoped.status });
    }

    // Only a filter that names outlets: `{}` (scope not found) would read every shop
    const filter = scoped.filter;
    const result = filter && filter.outletId != null ? await loadStockValue(prisma, filter, productId) : buildStockValue([], [], []);

    const total = result.items.length;
    const start = (page - 1) * limit;
    return NextResponse.json(
      ResponseBuilder.success('STOCK_VALUE_SUCCESS', {
        summary: result.summary,
        items: result.items.slice(start, start + limit),
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      })
    );
  } catch (error) {
    console.error('Error fetching stock value:', error);
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});
