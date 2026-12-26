/**
 * The API the public shop page reads on the server (page, metadata, #1726 share picture): NEXT_PUBLIC_API_URL, else
 * production or dev by the environment.
 */
export function publicApiBase(): string {
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.env.NEXT_PUBLIC_APP_ENV === 'production' ||
    process.env.RAILWAY_ENVIRONMENT === 'production';
  return (process.env.NEXT_PUBLIC_API_URL || (isProduction ? 'https://api.anyrent.shop' : 'https://dev-api.anyrent.shop')).replace(/\/+$/, '');
}

/** Host shown in the share picture: "anyrent.shop" */
export function publicSiteHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_CLIENT_URL || 'https://anyrent.shop').host;
  } catch {
    return 'anyrent.shop';
  }
}

/** #1305 `features.productVariants` of /api/mobile/app-config; any failure = false (one tile per product, as before) */
export async function readVariantsFlag(): Promise<boolean> {
  try {
    const res = await fetch(`${publicApiBase()}/api/mobile/app-config`, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const body = (await res.json()) as { data?: { features?: Record<string, unknown> } };
    return body?.data?.features?.productVariants === true;
  } catch {
    return false;
  }
}
