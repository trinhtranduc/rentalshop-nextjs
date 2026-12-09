import { redirect } from 'next/navigation';

/**
 * #1756: the Vốn hàng tab (#1745) is gone; its numbers are tiles on top of Sản phẩm. Old links and bookmarks land
 * there, on the same branch (`?outlet=`).
 */
export default function OldStockValuePage({ searchParams }: { searchParams: { outlet?: string | string[] } }) {
  const outlet = Number(Array.isArray(searchParams.outlet) ? searchParams.outlet[0] : searchParams.outlet);
  redirect(Number.isInteger(outlet) && outlet > 0 ? `/products?outlet=${outlet}` : '/products');
}
