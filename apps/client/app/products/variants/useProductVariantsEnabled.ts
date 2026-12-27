'use client';

/**
 * #1305 child products (loại): the web shows their screens only when `features.productVariants` of
 * GET /api/mobile/app-config is on. One answer per page load, shared by every screen (the API caches it for 5 minutes).
 * null = not known yet (screens that ask the list wait for it); a failed call or a missing key = false, so the web
 * behaves exactly as before.
 */
import { useEffect, useState } from 'react';
import { productsApi } from '@rentalshop/utils';

let answer: Promise<boolean> | null = null;

export function productVariantsEnabled(): Promise<boolean> {
  if (!answer) answer = productsApi.variantsEnabled().catch(() => false);
  return answer;
}

export function useProductVariantsEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    productVariantsEnabled().then((v) => {
      if (live) setEnabled(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return enabled;
}
