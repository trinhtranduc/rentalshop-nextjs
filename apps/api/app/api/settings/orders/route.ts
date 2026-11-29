import { NextRequest, NextResponse } from 'next/server';
import { db } from '@rentalshop/database';
import { withPermissions, withAnyAuth } from '@rentalshop/auth/server';
import { handleApiError, ResponseBuilder } from '@rentalshop/utils';
import { API, USER_ROLE } from '@rentalshop/constants';
import { z } from 'zod';
import { mergeOrderSettings, readOrderSettings } from '../../../../lib/order-settings';

/**
 * GET /api/settings/orders  (#1698 "Cho chọn ngày quá khứ khi tạo đơn")
 * Any signed-in role of the shop reads: { allowPastDates: boolean }. Missing settings = false (the #1684 rule stays on).
 *
 * PUT /api/settings/orders
 * Only the shop owner (role MERCHANT): 403 INSUFFICIENT_PERMISSIONS for every other role, nothing written.
 * Body { allowPastDates: boolean }; anything else → 400 VALIDATION_ERROR. Other keys of `Merchant.settings` are kept.
 */
const putSchema = z.object({ allowPastDates: z.boolean() }).strict();

async function merchantOf(userId: number) {
  const dbUser = await db.users.findById(userId);
  return dbUser?.merchant?.id ?? null;
}

export const GET = withAnyAuth(async (_request: NextRequest, { user }) => {
  try {
    const merchantId = await merchantOf(user.id);
    if (merchantId == null) {
      return NextResponse.json(ResponseBuilder.error('NO_MERCHANT_ACCESS'), { status: API.STATUS.FORBIDDEN });
    }
    const row = await (db.prisma as any).merchant.findUnique({ where: { id: merchantId }, select: { settings: true } });
    return NextResponse.json(ResponseBuilder.success('ORDER_SETTINGS_SUCCESS', readOrderSettings(row?.settings)));
  } catch (error) {
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});

export const PUT = withPermissions(['merchant.manage'])(async (request: NextRequest, { user }) => {
  try {
    if (user.role !== USER_ROLE.MERCHANT) {
      return NextResponse.json(ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'), { status: API.STATUS.FORBIDDEN });
    }
    const parsed = putSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(ResponseBuilder.error('VALIDATION_ERROR'), { status: API.STATUS.BAD_REQUEST });
    }
    const merchantId = await merchantOf(user.id);
    if (merchantId == null) {
      return NextResponse.json(ResponseBuilder.error('NO_MERCHANT_ACCESS'), { status: API.STATUS.FORBIDDEN });
    }
    const row = await (db.prisma as any).merchant.findUnique({ where: { id: merchantId }, select: { settings: true } });
    const updated = await (db.prisma as any).merchant.update({
      where: { id: merchantId },
      data: { settings: mergeOrderSettings(row?.settings, parsed.data) },
      select: { settings: true },
    });
    return NextResponse.json(ResponseBuilder.success('ORDER_SETTINGS_UPDATED', readOrderSettings(updated?.settings)));
  } catch (error) {
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});
