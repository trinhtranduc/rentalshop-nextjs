import { NextRequest, NextResponse } from 'next/server';
import { withPermissions, hasPermission } from '@rentalshop/auth/server';
import { prisma, renameGroup, updateGroupShared, resolveProductCategoryId } from '@rentalshop/database';
import { handleApiError, ResponseBuilder, parseProductImages } from '@rentalshop/utils';
import { API, USER_ROLE } from '@rentalshop/constants';
import { z } from 'zod';
import { softDeleteGroup, PRODUCT_HAS_OPEN_ORDERS } from '../../../../lib/product-soft-delete';
import { sharedFieldsLockedFor } from '../../../../lib/product-branch-rules';

/**
 * /api/product-groups/{id} (#1305): a main product (sản phẩm chính) and its variants (loại).
 * GET    the group with every variant (rule 16 shape: id, variantName, barcode, ownPrice, prices, stock per branch).
 * PUT    the main part: name (renames every variant), deposit, category, description, images, and the group price
 *        (written to the variants without "Giá riêng"). One variant's own data goes through PUT /api/products/{id}.
 * DELETE the main product with all its variants; one variant on an open order blocks all of it (rule 9).
 * Old apps never call this route.
 */
const updateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().nullable().optional(),
  deposit: z.number().nonnegative().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  images: z.array(z.string().url()).optional(),
  rentPrice: z.number().nonnegative().optional(),
  salePrice: z.number().nonnegative().nullable().optional(),
  costPrice: z.number().nonnegative().nullable().optional(),
  pricingType: z.enum(['FIXED', 'DAILY']).optional(),
  durationConfig: z.string().nullable().optional(),
  pricingOptions: z
    .array(z.object({
      type: z.enum(['FIXED', 'DAILY']),
      price: z.number().nonnegative(),
      isDefault: z.boolean().optional(),
      isActive: z.boolean().optional(),
      sortOrder: z.number().int().optional(),
    }))
    .optional(),
});

type Ctx = { params: Promise<{ id: string }> | { id: string } };

async function loadGroup(id: string, user: { role: string }, userScope: { merchantId?: number }) {
  if (!/^\d+$/.test(id)) {
    return { error: NextResponse.json(ResponseBuilder.error('INVALID_PRODUCT_ID_FORMAT'), { status: 400 }) };
  }
  const group = await prisma.productGroup.findFirst({ where: { id: parseInt(id, 10), deletedAt: null } });
  if (!group) {
    return { error: NextResponse.json(ResponseBuilder.error('PRODUCT_NOT_FOUND'), { status: API.STATUS.NOT_FOUND }) };
  }
  if (user.role !== USER_ROLE.ADMIN && group.merchantId !== userScope.merchantId) {
    return { error: NextResponse.json(ResponseBuilder.error('PRODUCT_ACCESS_DENIED'), { status: API.STATUS.FORBIDDEN }) };
  }
  return { group };
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await Promise.resolve(params);
  return withPermissions(['products.view'])(async (_req, { user, userScope }) => {
    try {
      const { group, error } = await loadGroup(id, user, userScope);
      if (error) return error;
      const variants = await prisma.product.findMany({
        where: { groupId: group!.id, deletedAt: null },
        orderBy: { variantSort: 'asc' },
        include: {
          pricingOptions: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } },
          outletStock: { select: { outletId: true, stock: true, available: true, renting: true, isListed: true } },
        },
      });
      return NextResponse.json({
        success: true,
        data: {
          id: group!.id,
          name: group!.name,
          variants: variants.map((v: any) => ({
            id: v.id,
            name: v.name,
            variantName: v.variantName,
            barcode: v.barcode,
            ownPrice: v.ownPrice,
            rentPrice: v.rentPrice,
            salePrice: v.salePrice,
            deposit: v.deposit,
            images: parseProductImages(v.images),
            pricingType: v.pricingType,
            pricingOptions: v.pricingOptions,
            totalStock: v.totalStock,
            outletStock: v.outletStock,
          })),
        },
        code: 'PRODUCT_RETRIEVED_SUCCESS',
      });
    } catch (error) {
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const { id } = await Promise.resolve(params);
  return withPermissions(['products.manage', 'products.update'])(async (req, { user, userScope }) => {
    try {
      // #825: a branch staff does not change shared product fields
      if (sharedFieldsLockedFor(user.role)) {
        return NextResponse.json(ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'), { status: API.STATUS.FORBIDDEN });
      }
      const { group, error } = await loadGroup(id, user, userScope);
      if (error) return error;

      let raw: unknown;
      try {
        raw = await req.json();
      } catch {
        return NextResponse.json(ResponseBuilder.error('INVALID_JSON_DATA'), { status: 400 });
      }
      const parsed = updateSchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json(ResponseBuilder.validationError(parsed.error.flatten()), { status: 400 });
      }
      const { name, ...shared } = parsed.data;

      // Rule 25: only a role that manages products sets prices
      const canManagePricing = await hasPermission(user, 'products.manage');
      if (!canManagePricing) {
        for (const field of ['rentPrice', 'salePrice', 'costPrice', 'pricingType', 'durationConfig', 'pricingOptions'] as const) {
          delete (shared as any)[field];
        }
      }

      // the category must be an active category of the shop, as on create
      if (shared.categoryId) await resolveProductCategoryId(group!.merchantId, shared.categoryId);
      if (Object.keys(shared).length > 0) await updateGroupShared(group!.id, shared as any);
      if (name && name !== group!.name) await renameGroup(group!.id, name);

      return NextResponse.json({
        success: true,
        data: { id: group!.id, name: name || group!.name },
        code: 'PRODUCT_UPDATED_SUCCESS',
        message: 'Product updated successfully',
      });
    } catch (error) {
      console.error('Error in PUT /api/product-groups/[id]:', error);
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await Promise.resolve(params);
  return withPermissions(['products.manage'])(async (_req, { user, userScope }) => {
    try {
      // #825: a product is shared by every branch; staff and the branch roles do not delete a whole main product
      if (sharedFieldsLockedFor(user.role) || user.role === USER_ROLE.OUTLET_ADMIN || user.role === USER_ROLE.OUTLET_INVENTORY) {
        return NextResponse.json(ResponseBuilder.error('PRODUCT_DELETE_MERCHANT_ONLY'), { status: API.STATUS.FORBIDDEN });
      }
      const { group, error } = await loadGroup(id, user, userScope);
      if (error) return error;
      const { blockedIds } = await softDeleteGroup(prisma as any, group!.id);
      if (blockedIds.length > 0) {
        return NextResponse.json(ResponseBuilder.error(PRODUCT_HAS_OPEN_ORDERS), { status: API.STATUS.CONFLICT });
      }
      return NextResponse.json({
        success: true,
        data: { id: group!.id, name: group!.name },
        code: 'PRODUCT_DELETED_SUCCESS',
        message: `Product "${group!.name}" has been deleted.`,
      });
    } catch (error) {
      console.error('Error in DELETE /api/product-groups/[id]:', error);
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}
