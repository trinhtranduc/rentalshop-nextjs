import { db } from '@rentalshop/database';

/**
 * Validate and verify outlet stock entries
 */
export async function validateOutletStock(
  outletStock: any[],
  merchantId: number
): Promise<Array<{ outletId: number; stock: number; isListed?: boolean }>> {
  if (!outletStock || !Array.isArray(outletStock) || outletStock.length === 0) {
    throw new Error('OUTLET_STOCK_REQUIRED');
  }

  const merchant = await db.merchants.findById(merchantId);
  if (!merchant) {
    throw new Error('MERCHANT_NOT_FOUND');
  }

  const validOutletStock: Array<{ outletId: number; stock: number; isListed?: boolean }> = [];

  for (const stock of outletStock) {
    if (!stock.outletId || typeof stock.stock !== 'number') {
      throw new Error('INVALID_OUTLET_STOCK');
    }

    const outlet = await db.outlets.findById(stock.outletId);
    if (!outlet) {
      throw new Error('OUTLET_NOT_FOUND');
    }

    const outletMerchantId = outlet.merchant?.id || (outlet as any).merchantId;
    if (outletMerchantId !== merchant.id) {
      throw new Error('FORBIDDEN');
    }

    validOutletStock.push({
      outletId: outlet.id,
      stock: stock.stock || 0,
      // #1341 "Hiện ở chi nhánh" (only an explicit boolean; absent = listed)
      ...(typeof stock.isListed === 'boolean' ? { isListed: stock.isListed } : {}),
    });
  }

  return validOutletStock;
}
