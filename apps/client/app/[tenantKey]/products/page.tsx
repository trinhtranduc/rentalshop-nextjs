import React from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { PublicShop } from './components/PublicShop';
import { listOutletId, parseOutletParam } from './lib/outlet-picker';
import { PublicShopFooter } from './components/PublicShopFooter';
import { parseApiResponse } from '@rentalshop/utils';
import { publicPriceModeOf } from './lib/public-price';
import type { Product, Category } from '@rentalshop/types';

interface PublicProductsPageProps {
  params: Promise<{
    tenantKey: string;
  }>;
  searchParams: Promise<{
    categoryId?: string;
    search?: string;
    page?: string;
    outlet?: string;
  }>;
}

async function fetchPublicProducts(tenantKey: string, searchParams: any) {
  try {
    const queryParams = new URLSearchParams();
    if (searchParams.categoryId) {
      queryParams.append('categoryId', searchParams.categoryId);
    }
    if (searchParams.search) {
      queryParams.append('search', searchParams.search);
    }
    if (searchParams.page) {
      queryParams.append('page', searchParams.page);
    }
    // #1724 the products of one branch (the API ignores an id that is not one of the shop's active branches)
    if (searchParams.outletId) {
      queryParams.append('outletId', String(searchParams.outletId));
    }

    // Build API URL - use absolute URL for server-side rendering
    // In Next.js server components, we need to use full URL or relative path
    // Try to detect production vs development
    const isProduction = process.env.NODE_ENV === 'production' || 
                         process.env.NEXT_PUBLIC_APP_ENV === 'production' ||
                         process.env.RAILWAY_ENVIRONMENT === 'production';
    
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 
                      (isProduction ? 'https://api.anyrent.shop' : 'https://dev-api.anyrent.shop');
    const endpoint = `api/public/${tenantKey}/products${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;
    const url = `${apiBaseUrl}/${endpoint}`;
    
    console.log('🌐 Fetching URL:', url);
    console.log('🔍 Environment:', {
      NODE_ENV: process.env.NODE_ENV,
      NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
      RAILWAY_ENVIRONMENT: process.env.RAILWAY_ENVIRONMENT,
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
      isProduction,
      apiBaseUrl,
      tenantKey
    });
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      cache: 'no-store' // Ensure fresh data on each request
    });
    
    console.log('📡 Response status:', response.status, response.statusText);
    
    // Parse response (handles both success and error cases)
    const result = await parseApiResponse<any>(response);
    console.log('📦 Parsed result:', {
      success: result.success,
      code: result.code,
      message: result.message,
      hasData: !!result.data,
      productsCount: result.data?.products?.length || 0,
      merchantName: result.data?.merchant?.name
    });
    
    // If error response (MERCHANT_NOT_FOUND, etc.)
    if (!result.success) {
      console.error('❌ API Error:', {
        code: result.code,
        message: result.message,
        tenantKey,
        url,
        status: response.status,
        statusText: response.statusText
      });
      
      // Log more details for debugging
      if (result.code === 'MERCHANT_NOT_FOUND') {
        console.error('💡 Debugging tips:');
        console.error('   - Check if merchant exists in database with tenantKey:', tenantKey);
        console.error('   - Verify tenantKey is set correctly (case-insensitive)');
        console.error('   - Check if merchant is active (isActive = true)');
        console.error('   - API URL used:', url);
      }
      
      return null;
    }
    
    // Check if data exists
    if (!result.data) {
      console.error('❌ No data in response:', result);
      return null;
    }

    return result.data;
  } catch (error) {
    console.error('❌ Error fetching public products:', error);
    return null;
  }
}

export default async function PublicProductsPage({ 
  params, 
  searchParams 
}: PublicProductsPageProps) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const { tenantKey } = resolvedParams;

  // Validate tenantKey format
  if (!tenantKey || !/^[a-z0-9\-]+$/i.test(tenantKey)) {
    notFound();
  }

  // Fetch products and merchant data
  console.log('🔍 Fetching public products for tenantKey:', tenantKey);
  const wantedOutletId = parseOutletParam(resolvedSearchParams.outlet);
  let data = await fetchPublicProducts(tenantKey, { ...resolvedSearchParams, outletId: wantedOutletId ?? undefined });
  // #1724 the list follows the branch the header shows (the main branch without ?outlet=, or for an unknown id)
  const listId = data?.outlets ? listOutletId(data.outlets, wantedOutletId) : null;
  if (data && listId != null && listId !== wantedOutletId) {
    data = (await fetchPublicProducts(tenantKey, { ...resolvedSearchParams, outletId: listId })) ?? data;
  }

  if (!data || !data.merchant) {
    console.error('❌ No data or merchant found for tenantKey:', tenantKey);
    notFound();
  }
  
  console.log('✅ Found merchant:', data.merchant.name, 'with', data.products?.length || 0, 'products');

  const { merchant, products = [], categories = [], outlets = [], pagination } = data;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <PublicShop
        merchant={merchant}
        outlets={outlets}
        initialOutletId={wantedOutletId}
        grid={{
          products: products as Product[],
          categories: categories as Category[],
          currency: merchant.currency,
          pagination,
          tenantKey,
          onlineBooking: merchant.onlineBooking === true,
          imageSearchAvailable: merchant.imageSearchAvailable === true,
          showPublicPrice: merchant.showPublicPrice !== false,
          publicPriceMode: publicPriceModeOf(merchant.publicPriceMode),
          showPublicStock: merchant.showPublicStock === true,
        }}
      />
      <PublicShopFooter />
    </div>
  );
}

// Generate metadata for SEO
export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenantKey: string }>;
}): Promise<Metadata> {
  const resolvedParams = await params;
  const data = await fetchPublicProducts(resolvedParams.tenantKey, {});

  if (!data || !data.merchant) {
    return {
      title: 'Store Not Found',
      robots: { index: false, follow: false },
    };
  }

  const merchant = data.merchant as { name: string; description?: string; avatar?: string };
  const path = `/${resolvedParams.tenantKey}/products`;
  const description =
    merchant.description || `Browse rental products from ${merchant.name} on AnyRent.`;
  const avatar = merchant.avatar?.trim();
  const ogImage =
    avatar && (avatar.startsWith('http://') || avatar.startsWith('https://'))
      ? avatar
      : '/anyrent-iphone-product.jpg';

  return {
    title: `${merchant.name} - Products`,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: `${merchant.name} - Products`,
      description,
      url: path,
      type: 'website',
      images: [{ url: ogImage }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${merchant.name} - Products`,
      description,
      images: [ogImage],
    },
    robots: { index: true, follow: true },
  };
}

