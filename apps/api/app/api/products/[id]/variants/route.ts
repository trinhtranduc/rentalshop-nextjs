import { NextRequest, NextResponse } from 'next/server';
import { withPermissions } from '@rentalshop/auth/server';
import { prisma, convertProductToGroup, addVariants, checkVariantNames } from '@rentalshop/database';
import { handleApiError, ResponseBuilder, productVariantInputSchema } from '@rentalshop/utils';
import { checkPlanLimitIfNeeded } from '@rentalshop/utils/server';
import { API, USER_ROLE, isOutletRole } from '@rentalshop/constants';
import { z } from 'zod';
import { createShowsAtABranch, listedRowsForCreate } from '../../../../../lib/product-listing';
import { validateOutletStock } from '../../../../../lib/product-outlet-stock';

/**
 * POST /api/products/{id}/variants (#1305)
 * Add variants (loại) to a product, at any time.
 * - a plain product becomes the first variant of a new main product: it keeps its id, stock, barcode and orders
 *   (`variantName` names it, spec rule 10);
 * - a variant adds more variants to its main product.
 * Body (JSON): { variantName?: string, variants: [{ variantName, barcode?, ownPrice?, rentPrice?, outletStock }] }
 * Old apps never call this route.
 */
const KNOWN_CODES = [
  'PRODUCT_VARIANT_NAME_REQUIRED', 'PRODUCT_VARIANT_NAME_DUPLICATE', 'PRODUCT_VARIANT_LIMIT', 'PRODUCT_ALREADY_VARIANT',
  'OUTLET_STOCK_REQUIRED', 'INVALID_OUTLET_STOCK', 'OUTLET_NOT_FOUND', 'MERCHANT_NOT_FOUND', 'FORBIDDEN',
  'PRODUCT_NOT_FOUND', 'PRODUCT_GROUP_NOT_FOUND',
] as const;

const bodySchema = z.object({
  variantName: z.string().optional(),
  variants: z.array(productVariantInputSchema).min(1).max(50),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  const { id } = await Promise.resolve(params);

  return withPermissions(['products.manage', 'products.create'])(async (req, { user, userScope }) => {
    try {
      if (!/^\d+$/.test(id)) {
        return NextResponse.json(ResponseBuilder.error('INVALID_PRODUCT_ID_FORMAT'), { status: 400 });
      }
      const productId = parseInt(id, 10);

      // #825: outlet staff do not add products; a branch role always works in its outlet
      if (user.role === USER_ROLE.OUTLET_STAFF) {
        return NextResponse.json(ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'), { status: API.STATUS.FORBIDDEN });
      }
      if (isOutletRole(user.role) && !userScope.outletId) {
        return NextResponse.json(ResponseBuilder.error('OUTLET_REQUIRED'), { status: API.STATUS.FORBIDDEN });
      }

      let raw: unknown;
      try {
        raw = await req.json();
      } catch {
        return NextResponse.json(ResponseBuilder.error('INVALID_JSON_DATA'), { status: 400 });
      }
      const parsed = bodySchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json(ResponseBuilder.validationError(parsed.error.flatten()), { status: 400 });
      }

      const product = await prisma.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: { id: true, merchantId: true, groupId: true, name: true },
      });
      if (!product) {
        return NextResponse.json(ResponseBuilder.error('PRODUCT_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
      }
      if (user.role !== USER_ROLE.ADMIN && product.merchantId !== userScope.merchantId) {
        return NextResponse.json(ResponseBuilder.error('PRODUCT_ACCESS_DENIED'), { status: API.STATUS.FORBIDDEN });
      }
      const merchantId = product.merchantId;

      const wasPlain = product.groupId == null;
      if (wasPlain && !(parsed.data.variantName || '').trim()) {
        return NextResponse.json(ResponseBuilder.error('PRODUCT_VARIANT_NAME_REQUIRED'), { status: 400 });
      }
      // Cheap name check first, so a bad name never costs a stock or plan query (the db layer checks again in the transaction)
      const existingNames = wasPlain
        ? [parsed.data.variantName as string]
        : (await prisma.product.findMany({ where: { groupId: product.groupId, deletedAt: null }, select: { variantName: true } }))
            .map((p: { variantName: string | null }) => p.variantName || '');
      const nameError = checkVariantNames(parsed.data.variants.map((v) => v.variantName), existingNames);
      if (nameError) {
        return NextResponse.json(ResponseBuilder.error(nameError), { status: 400 });
      }

      // Rule 30: each new variant counts as one product; the whole add is refused when they do not fit
      const planLimitError = await checkPlanLimitIfNeeded(user, merchantId, 'products', parsed.data.variants.length);
      if (planLimitError) return planLimitError;

      const activeOutlets = await prisma.outlet.findMany({ where: { merchantId, isActive: true }, select: { id: true } });
      const activeOutletIds = activeOutlets.map((o: { id: number }) => o.id);
      const variants = [];
      for (const v of parsed.data.variants) {
        const stockData = v.outletStock || [];
        if (isOutletRole(user.role) && userScope.outletId) {
          if (stockData.length === 0) {
            return NextResponse.json(ResponseBuilder.error('OUTLET_STOCK_REQUIRED'), { status: 400 });
          }
          if (stockData.some((os) => os.outletId !== userScope.outletId)) {
            return NextResponse.json(ResponseBuilder.error('CANNOT_CREATE_PRODUCT_AT_OTHER_OUTLET'), { status: API.STATUS.FORBIDDEN });
          }
        }
        const valid = await validateOutletStock(stockData, merchantId);
        const rows = listedRowsForCreate(valid, activeOutletIds, user.role);
        if (!createShowsAtABranch(rows, activeOutletIds)) {
          return NextResponse.json(ResponseBuilder.error('PRODUCT_NEEDS_ONE_BRANCH'), { status: 400 });
        }
        variants.push({ ...v, outletStock: rows });
      }

      const result = wasPlain
        ? await convertProductToGroup(productId, { variantName: parsed.data.variantName as string, newVariants: variants })
        : await addVariants(product.groupId as number, variants);

      return NextResponse.json({
        success: true,
        data: {
          group: { id: result.group.id, name: result.group.name },
          variants: result.variants.map((v: any) => ({
            id: v.id, variantName: v.variantName, name: v.name, barcode: v.barcode, ownPrice: v.ownPrice,
            rentPrice: v.rentPrice, totalStock: v.totalStock,
          })),
        },
        code: 'PRODUCT_UPDATED_SUCCESS',
        message: 'Product updated successfully',
      });
    } catch (error: any) {
      // The text of the exception never goes to the client (#1408): only a code we raised ourselves, found by comparison
      const known = KNOWN_CODES.find((code) => code === error?.message);
      if (known) {
        const status = known === 'MERCHANT_NOT_FOUND' || known === 'PRODUCT_NOT_FOUND' || known === 'PRODUCT_GROUP_NOT_FOUND'
          ? 404
          : known === 'FORBIDDEN'
            ? 403
            : 400;
        return NextResponse.json(ResponseBuilder.error(known === 'PRODUCT_GROUP_NOT_FOUND' ? 'PRODUCT_NOT_FOUND' : known), { status });
      }
      console.error('Error in POST /api/products/[id]/variants:', error);
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}
