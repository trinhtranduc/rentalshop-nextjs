import { NextResponse } from 'next/server';
import { withPermissions } from '@rentalshop/auth/server';
import { prisma } from '@rentalshop/database';
import { ResponseBuilder, handleApiError } from '@rentalshop/utils';
import { API, USER_ROLE } from '@rentalshop/constants';
import { availableStock } from '../../../../lib/outlet-stock-upsert';
import { canSetBranchListing } from '../../../../lib/product-listing';
import { planStockTransfer, stockTransferSchema, transferableOf, type TransferLine } from '../../../../lib/stock-transfer';

export const runtime = 'nodejs';

/** The guarded update found less than the plan read: another request moved or rented the stock in between */
class TransferRaceError extends Error {
  constructor(readonly productId: number, readonly name: string) {
    super('STOCK_TRANSFER_INSUFFICIENT');
  }
}

/**
 * POST /api/products/stock-transfer  (#1823)
 * Move stock of one or many products from one branch to another branch of the same shop.
 * Body: { fromOutletId, toOutletId, items: [{ productId, quantity }] }, numeric public ids, 1..200 items, quantity >= 1.
 *
 * Authorization: only the owner (MERCHANT) and ADMIN, same as the branch tick (`canSetBranchListing`); branch roles get 403.
 * MERCHANT: both branches and every product must belong to the own shop (404 OUTLET_NOT_FOUND / PRODUCT_NOT_FOUND).
 * ADMIN: the shop of the branches. A closed branch is 404.
 *
 * A branch sends at most `stock - renting` of a product (units on rent stay rented, #1788); more is
 * 400 STOCK_TRANSFER_INSUFFICIENT (`data`: productId, name, transferable). The whole call is one transaction: one line
 * refused and nothing changes. The sending update re-checks `stock - renting >= quantity` in the statement itself, so
 * two calls at the same moment cannot take stock below 0. Sender: stock -= q; receiver: stock += q, row created when
 * missing, shown at the branch (`isListed`, #1341); `renting` never changes, `available = max(0, stock - renting)`;
 * Product.totalStock does not change. One AuditLog row per product (action STOCK_TRANSFER) for the change history.
 * Response: { transferred, items: [{ productId, from: { stock, available }, to: { stock, available } }] }.
 * New route, no old caller (iOS and Android never call it). Indexed: OutletStock (productId, outletId) unique.
 */
export const POST = withPermissions(['products.manage'])(async (request, { user, userScope }) => {
  try {
    if (!canSetBranchListing(user.role)) {
      return NextResponse.json(ResponseBuilder.error('INSUFFICIENT_PERMISSIONS'), { status: API.STATUS.FORBIDDEN });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = null;
    }
    const parsed = stockTransferSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(ResponseBuilder.error('STOCK_TRANSFER_INVALID'), { status: 400 });
    }
    const { fromOutletId, toOutletId } = parsed.data;
    // sorted by product so two calls take their row locks in the same order
    const items = [...parsed.data.items].sort((a, b) => a.productId - b.productId);
    if (fromOutletId === toOutletId) {
      return NextResponse.json(ResponseBuilder.error('STOCK_TRANSFER_SAME_OUTLET'), { status: 400 });
    }

    // Both branches: open, of the caller's shop (ADMIN: any shop, but the same one for both)
    const outlets = await prisma.outlet.findMany({
      where: {
        id: { in: [fromOutletId, toOutletId] },
        isActive: true,
        ...(user.role === USER_ROLE.ADMIN ? {} : { merchantId: userScope.merchantId ?? -1 }),
      },
      select: { id: true, name: true, merchantId: true },
    });
    const fromOutlet = outlets.find((o: { id: number }) => o.id === fromOutletId);
    const toOutlet = outlets.find((o: { id: number }) => o.id === toOutletId);
    if (!fromOutlet || !toOutlet || fromOutlet.merchantId !== toOutlet.merchantId) {
      return NextResponse.json(ResponseBuilder.error('OUTLET_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
    }
    const merchantId: number = fromOutlet.merchantId;
    const productIds = items.map((i) => i.productId);

    const [products, rows] = await Promise.all([
      prisma.product.findMany({ where: { id: { in: productIds }, merchantId, deletedAt: null }, select: { id: true, name: true } }),
      prisma.outletStock.findMany({
        where: { productId: { in: productIds }, outletId: { in: [fromOutletId, toOutletId] } },
        select: { productId: true, outletId: true, stock: true, renting: true },
      }),
    ]);
    type Row = { productId: number; outletId: number; stock: number; renting: number };
    const plan = planStockTransfer({
      fromOutletId,
      toOutletId,
      items,
      products,
      fromRows: (rows as Row[]).filter((r) => r.outletId === fromOutletId),
      toRows: (rows as Row[]).filter((r) => r.outletId === toOutletId),
    });
    if (!plan.ok) return refusal(plan);

    const requestContext = {
      ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || null,
      userAgent: request.headers.get('user-agent') || null,
      requestId: request.headers.get('x-request-id') || undefined,
    };

    let result: Array<{ productId: number; from: { stock: number; available: number }; to: { stock: number; available: number } }>;
    try {
      result = await prisma.$transaction(
        async (tx) => {
          const out: typeof result = [];
          const audits: Array<Record<string, unknown>> = [];
          for (const line of plan.lines as TransferLine[]) {
            const q = line.quantity;
            // The guard is in the statement: the row is updated only while stock - renting >= q (no row = refused)
            const sent = await tx.$queryRaw<Array<{ stock: number; renting: number; available: number }>>`
              UPDATE "OutletStock"
              SET "stock" = "stock" - ${q}, "available" = GREATEST(0, "stock" - ${q} - "renting"), "updatedAt" = NOW()
              WHERE "productId" = ${line.productId} AND "outletId" = ${fromOutletId} AND "stock" - "renting" >= ${q}
              RETURNING "stock", "renting", "available"`;
            if (!sent || sent.length === 0) throw new TransferRaceError(line.productId, line.name);

            const received = await tx.outletStock.upsert({
              where: { productId_outletId: { productId: line.productId, outletId: toOutletId } },
              update: { stock: { increment: q }, isListed: true },
              create: { productId: line.productId, outletId: toOutletId, stock: q, available: q, renting: 0, isListed: true },
              select: { stock: true, renting: true, available: true },
            });
            const receivedAvailable = availableStock(received.stock, received.renting);
            if (received.available !== receivedAvailable) {
              await tx.outletStock.update({
                where: { productId_outletId: { productId: line.productId, outletId: toOutletId } },
                data: { available: receivedAvailable },
              });
            }

            out.push({
              productId: line.productId,
              from: { stock: sent[0].stock, available: sent[0].available },
              to: { stock: received.stock, available: receivedAvailable },
            });
            audits.push({
              entityType: 'Product',
              entityId: String(line.productId),
              action: 'STOCK_TRANSFER',
              userId: user.id ?? null,
              merchantId,
              ipAddress: requestContext.ipAddress,
              userAgent: requestContext.userAgent,
              details: JSON.stringify({
                entityName: line.name,
                description: `Stock transfer ${fromOutlet.name} -> ${toOutlet.name}: ${line.name} x ${q}`,
                outcome: 'success',
                merchantId,
                requestId: requestContext.requestId,
                transfer: {
                  fromOutletId,
                  fromOutletName: fromOutlet.name,
                  toOutletId,
                  toOutletName: toOutlet.name,
                  quantity: q,
                  from: { before: line.from.before.stock, after: sent[0].stock },
                  to: { before: line.to.before.stock, after: received.stock },
                },
              }),
            });
          }
          await tx.auditLog.createMany({ data: audits as never });
          return out;
        },
        { maxWait: 10000, timeout: 30000 }
      );
    } catch (error) {
      if (error instanceof TransferRaceError) {
        // Someone moved or rented the stock after we read it: say what is transferable now
        const now = await prisma.outletStock.findFirst({
          where: { productId: error.productId, outletId: fromOutletId },
          select: { stock: true, renting: true },
        });
        return refusal({ ok: false, code: 'STOCK_TRANSFER_INSUFFICIENT', productId: error.productId, name: error.name, transferable: transferableOf(now) });
      }
      throw error;
    }

    return NextResponse.json(ResponseBuilder.success('PRODUCT_UPDATED_SUCCESS', { transferred: result.length, items: result }));
  } catch (error) {
    console.error('Error in POST /api/products/stock-transfer:', error);
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});

/** The error answer for a refused plan: catalog code, and for INSUFFICIENT the product and how many can go */
function refusal(plan: Exclude<ReturnType<typeof planStockTransfer>, { ok: true }>) {
  if (plan.code === 'PRODUCT_NOT_FOUND') {
    return NextResponse.json(ResponseBuilder.error('PRODUCT_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
  }
  if (plan.code === 'STOCK_TRANSFER_INSUFFICIENT') {
    return NextResponse.json(
      {
        ...ResponseBuilder.error('STOCK_TRANSFER_INSUFFICIENT'),
        data: {
          productId: plan.productId,
          name: plan.name,
          transferable: plan.transferable,
          messageParams: { name: plan.name, count: plan.transferable },
        },
      },
      { status: 400 }
    );
  }
  return NextResponse.json(ResponseBuilder.error(plan.code), { status: 400 });
}
