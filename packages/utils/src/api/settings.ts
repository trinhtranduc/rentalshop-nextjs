import { authenticatedFetch, parseApiResponse } from '../core';
import { apiUrls } from '../config/api';
import type { ApiResponse } from '../core';
import type { CurrencyCode } from '@rentalshop/types';

// ============================================================================
// TYPES
// ============================================================================

export interface MerchantSettings {
  name: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
  businessType?: string;
  taxId?: string;
  website?: string;
  description?: string;
  /** #1539 shop language for emails (owner only) */
  language?: 'vi' | 'en' | 'ja';
}

export interface MerchantCurrencyUpdate {
  currency: CurrencyCode;
}

/** #1698 GET / PUT /api/settings/orders: "Cho chọn ngày quá khứ khi tạo đơn" (PUT: owner only). */
export interface ShopOrderSettings {
  allowPastDates: boolean;
}

export interface UserProfile {
  firstName: string;
  lastName: string;
  phone?: string;
}

export interface OutletSettings {
  name: string;
  phone?: string;
  address?: string;
  description?: string;
}

export interface BillingInterval {
  id: string;
  name: string;
  duration: number;
  unit: 'days' | 'weeks' | 'months' | 'years';
  isActive: boolean;
}

export interface BillingSettings {
  intervals: BillingInterval[];
  defaultInterval?: string;
  autoRenewal: boolean;
  gracePeriod: number; // in days
}

// ============================================================================
// SETTINGS API CLIENT
// ============================================================================

/**
 * Settings API client for user and merchant settings
 */
export const settingsApi = {
  /**
   * Update merchant settings
   */
  async updateMerchantSettings(data: MerchantSettings): Promise<ApiResponse<any>> {
    const response = await authenticatedFetch(apiUrls.settings.merchant, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    
    const result = await parseApiResponse<any>(response);
    return result;
  },

  /**
   * Update merchant information (alias for updateMerchantSettings)
   */
  async updateMerchantInfo(data: MerchantSettings): Promise<ApiResponse<any>> {
    return this.updateMerchantSettings(data);
  },

  /**
   * Get user profile
   */
  async getUserProfile(): Promise<ApiResponse<UserProfile>> {
    const response = await authenticatedFetch(apiUrls.settings.user);
    const result = await parseApiResponse<UserProfile>(response);
    return result;
  },

  /**
   * Update user profile
   */
  async updateUserProfile(data: UserProfile): Promise<ApiResponse<UserProfile>> {
    const response = await authenticatedFetch(apiUrls.settings.user, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    const result = await parseApiResponse<UserProfile>(response);
    return result;
  },

  /**
   * Update outlet information
   */
  async updateOutletInfo(data: OutletSettings): Promise<ApiResponse<any>> {
    const response = await authenticatedFetch(apiUrls.settings.outlet, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    const result = await parseApiResponse<any>(response);
    return result;
  },

  /**
   * Get billing settings
   */
  async getBillingSettings(): Promise<ApiResponse<BillingSettings>> {
    const response = await authenticatedFetch(apiUrls.settings.billing);
    return await parseApiResponse<BillingSettings>(response);
  },

  /**
   * Update billing settings
   */
  async updateBillingSettings(data: BillingSettings): Promise<ApiResponse<BillingSettings>> {
    const response = await authenticatedFetch(apiUrls.settings.billing, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    return await parseApiResponse<BillingSettings>(response);
  },

  /**
   * Get billing intervals
   */
  async getBillingIntervals(): Promise<ApiResponse<BillingInterval[]>> {
    const response = await authenticatedFetch(`${apiUrls.settings.billing}/intervals`);
    return await parseApiResponse<BillingInterval[]>(response);
  },

  /**
   * Update billing intervals
   */
  async updateBillingIntervals(intervals: BillingInterval[]): Promise<ApiResponse<BillingInterval[]>> {
    const response = await authenticatedFetch(`${apiUrls.settings.billing}/intervals`, {
      method: 'POST',
      body: JSON.stringify({ intervals }),
    });
    return await parseApiResponse<BillingInterval[]>(response);
  },

  /** #1698 order rules of the shop; any signed-in role reads. */
  async getOrderSettings(): Promise<ApiResponse<ShopOrderSettings>> {
    const response = await authenticatedFetch(apiUrls.settings.orders);
    return parseApiResponse<ShopOrderSettings>(response);
  },

  /** #1698 owner only (403 for every other role). */
  async updateOrderSettings(data: ShopOrderSettings): Promise<ApiResponse<ShopOrderSettings>> {
    const response = await authenticatedFetch(apiUrls.settings.orders, { method: 'PUT', body: JSON.stringify(data) });
    return parseApiResponse<ShopOrderSettings>(response);
  },

  /**
   * Update merchant currency
   */
  async updateMerchantCurrency(data: MerchantCurrencyUpdate): Promise<ApiResponse<any>> {
    const response = await authenticatedFetch(apiUrls.settings.currency, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    const result = await parseApiResponse<any>(response);
    return result;
  },

  /**
   * Get merchant currency
   */
  async getMerchantCurrency(): Promise<ApiResponse<{ currency: string }>> {
    const response = await authenticatedFetch(apiUrls.settings.currency);
    const result = await parseApiResponse<{ currency: string }>(response);
    return result;
  }
};