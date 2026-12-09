import { authenticatedFetch, parseApiResponse } from '../core';
import { apiUrls } from '../config/api';
import type { ApiResponse } from '../core';

export interface OutletOperationsOrder {
  id: number;
  orderNumber: string;
  customerName: string | null;
  customerPhone: string | null;
  pickupPlanAt: string | null;
  returnPlanAt: string | null;
  totalAmount: number;
  depositAmount: number;
  securityDeposit: number;
  isReadyToDeliver: boolean;
  itemCount: number;
  productNames: string;
  daysOverdue?: number;
  /** To collect at the counter now (#362) */
  amountDue?: number;
  /** Collateral money to hand back at return (#362) */
  refundDue?: number;
  /** Days past the planned hand-over or return; a note, not a status (#362) */
  lateDays?: number;
  /** #1527: the order note, trimmed; null when there is none */
  notes?: string | null;
  /** Items with their order snapshot name (#362) and their note (#1527) */
  items?: { name: string | null; quantity: number; notes?: string | null }[];
  /** #1744 (capability `items-received`): the items came back, the money is settled later; absent on an older API */
  itemsReceivedAt?: string | null;
  itemsReceivedByName?: string | null;
  /** false: something is missing (`returnNotes` says what) */
  itemsComplete?: boolean | null;
  returnNotes?: string | null;
}

/** #1199, only for a client that sends `X-Client-Capabilities: installments`: one deposit stage waiting to be collected */
export interface InstallmentReminderRow {
  orderId: number;
  orderNumber: string;
  outletId: number | null;
  customerName: string | null;
  key: string;
  label: string;
  amount: number;
  remaining: number;
  dueDateKey: string;
  lateDays: number;
}

export interface InstallmentReminderGroup {
  count: number;
  orders: InstallmentReminderRow[];
}

export interface OutletOperationsList {
  count: number;
  orders: OutletOperationsOrder[];
}

export interface OutletOperations {
  /** Civil day `YYYY-MM-DD` (Vietnam, or the `timeZone` sent) */
  date: string;
  outletIds: number[];
  pickupsToday: OutletOperationsList;
  returnsToday: OutletOperationsList;
  overdueReturns: OutletOperationsList;
  noShows: OutletOperationsList;
  /** Due back in the 3 civil days after today */
  returnsSoon: OutletOperationsList;
  /** Rentals already handed over / taken back today (not cancelled) */
  doneToday: { pickups: number; returns: number };
  /** New orders per Vietnam civil day, last 7 days, oldest first (today last) */
  newOrdersByDay: { date: string; count: number }[];
  /** Tomorrow's planned hand-overs (RESERVED) and returns (PICKUPED) */
  tomorrow?: { pickups: number; returns: number } | null;
  /** Tomorrow's hand-overs and returns as lists (#362) */
  tomorrowPickups?: OutletOperationsList | null;
  tomorrowReturns?: OutletOperationsList | null;
  /** #938, with `{ collateralHeld: true }`: rentals out with collateral (the orders of `cash.collateralToReturn`); null without money */
  collateralHeld?: OutletOperationsList | null;
  /** #1199: deposit stages due today / tomorrow / late (shops with staged deposits) */
  installmentsDue?: InstallmentReminderGroup | null;
  installmentsDueTomorrow?: InstallmentReminderGroup | null;
  installmentsOverdue?: InstallmentReminderGroup | null;
  /** #1744 (capability `items-received`): rentals whose items came back, money not settled, oldest receive first; they are
   * not in returnsToday / overdueReturns / returnsSoon / tomorrowReturns then */
  itemsReceived?: OutletOperationsList | null;
  /** Managers only */
  cash: {
    depositsHeld: { depositAmount: number; securityDeposit: number; orders: number };
    /** Collateral of rent orders still RESERVED, received at pickup (#494) */
    collateralToCollect?: { securityDeposit: number; orders: number };
    /** Collateral held now on rent orders with collateral, handed back at return (#494) */
    collateralToReturn?: { securityDeposit: number; orders: number };
    depositsDueToday: { depositAmount: number; securityDeposit: number; orders: number };
    feesToday: { lateFee: number; damageFee: number; orders: number };
  } | null;
}

export interface AnalyticsFilters {
  startDate?: string;
  endDate?: string;
  outletId?: number;
  outletIds?: number[]; // Array of outlet IDs for comparison (comma-separated in query string)
  merchantId?: number;
  groupBy?: 'day' | 'week' | 'month' | 'year';
  limit?: number;
  page?: number;
  sortBy?: 'revenue' | 'quantity';
}

export interface RevenueData {
  date: string;
  revenue: number;
  orders: number;
  averageOrderValue: number;
}

export interface ProductAnalytics {
  productId: number;
  productName: string;
  totalRentals: number;
  totalRevenue: number;
  averageRentalDuration: number;
  popularity: number;
}

export interface CustomerAnalytics {
  customerId: number;
  customerName: string;
  totalOrders: number;
  totalSpent: number;
  averageOrderValue: number;
  lastOrderDate: string;
}

/**
 * Analytics API client for business intelligence and reporting
 */
export const analyticsApi = {
  /**
   * Get revenue analytics
   */
  async getRevenueAnalytics(filters: AnalyticsFilters): Promise<ApiResponse<RevenueData[]>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    if (filters.groupBy) params.append('groupBy', filters.groupBy);
    
    const response = await authenticatedFetch(`${apiUrls.analytics.revenue}?${params.toString()}`);
    return await parseApiResponse<RevenueData[]>(response);
  },

  /**
   * Get order analytics
   */
  async getOrderAnalytics(filters: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.outletIds && filters.outletIds.length > 0) params.append('outletIds', filters.outletIds.join(','));
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    if (filters.groupBy) params.append('groupBy', filters.groupBy);
    
    const response = await authenticatedFetch(`${apiUrls.analytics.orders}?${params.toString()}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get product analytics
   */
  async getProductAnalytics(filters: AnalyticsFilters): Promise<ApiResponse<ProductAnalytics[]>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    
    const response = await authenticatedFetch(`${apiUrls.analytics.topProducts}?${params.toString()}`);
    return await parseApiResponse<ProductAnalytics[]>(response);
  },

  /**
   * Get customer analytics
   */
  async getCustomerAnalytics(filters: AnalyticsFilters): Promise<ApiResponse<CustomerAnalytics[]>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    
    const response = await authenticatedFetch(`${apiUrls.analytics.topCustomers}?${params.toString()}`);
    return await parseApiResponse<CustomerAnalytics[]>(response);
  },

  /**
   * #1745 Vốn hàng: products, units, cost total (cost × units) and money earned from handed-over rentals.
   * `outletId` narrows an owner to one branch (a branch manager is scoped by the API); `productId` gives one row.
   * The answer is parsed by the caller (`apps/client/app/products/value/value-model.ts`).
   */
  async getStockValue(query: { outletId?: number | null; productId?: number | null; page?: number; limit?: number } = {}): Promise<ApiResponse<unknown>> {
    const params = new URLSearchParams();
    params.append('page', String(query.page ?? 1));
    params.append('limit', String(query.limit ?? 50));
    if (query.outletId) params.append('outletIds', String(query.outletId));
    if (query.productId) params.append('productId', String(query.productId));
    const response = await authenticatedFetch(`${apiUrls.analytics.stockValue}?${params.toString()}`);
    return await parseApiResponse<unknown>(response);
  },

  /**
   * Get inventory analytics
   */
  async getInventoryAnalytics(filters: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    
    const response = await authenticatedFetch(`${apiUrls.analytics.inventory}?${params.toString()}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get dashboard summary
   */
  async getDashboardSummary(period: 'today' | 'month' | 'year' = 'today'): Promise<ApiResponse<any>> {
    const response = await authenticatedFetch(`${apiUrls.analytics.dashboard}?period=${period}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get system analytics (admin only)
   */
  async getSystemAnalytics(filters?: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.groupBy) params.append('groupBy', filters.groupBy);
    params.append('t', Date.now().toString()); // Add timestamp to bypass cache
    
    const url = `${apiUrls.analytics.system}?${params.toString()}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get recent system activities (admin only)
   */
  async getRecentActivities(limit?: number, offset?: number): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if (limit) params.append('limit', limit.toString());
    if (offset) params.append('offset', offset.toString());
    params.append('t', Date.now().toString()); // Add timestamp to bypass cache
    
    const url = `${apiUrls.analytics.recentActivities}?${params.toString()}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get income analytics
   */
  async getIncomeAnalytics(filters: AnalyticsFilters = {}): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.outletIds && filters.outletIds.length > 0) params.append('outletIds', filters.outletIds.join(','));
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    if (filters.groupBy) params.append('groupBy', filters.groupBy);
    
    const queryString = params.toString();
    const url = queryString ? `${apiUrls.analytics.income}?${queryString}` : apiUrls.analytics.income;
    
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get order analytics summary
   */
  async getOrderAnalyticsSummary(): Promise<ApiResponse<any>> {
    const response = await authenticatedFetch(apiUrls.analytics.orders);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get top products per shop, ranked by revenue or quantity.
   * `data` is { items, page, limit, total, totalPages }.
   */
  async getTopProducts(filters?: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.limit) params.append('limit', filters.limit.toString());
    if (filters?.page) params.append('page', filters.page.toString());
    if (filters?.sortBy) params.append('sortBy', filters.sortBy);

    const url = `${apiUrls.analytics.topProducts}${params.toString() ? `?${params.toString()}` : ''}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get shops (outlets) ranked by revenue in the period.
   * `data` is { items, page, limit, total, totalPages }.
   */
  async getTopOutlets(filters?: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.limit) params.append('limit', filters.limit.toString());
    if (filters?.page) params.append('page', filters.page.toString());

    const url = `${apiUrls.analytics.topOutlets}${params.toString() ? `?${params.toString()}` : ''}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * #1482 admin: money received from plan payments, for `month` (YYYY-MM) or `year` (YYYY). ADMIN / OPS only.
   * `data` is the report built by `apps/api/lib/admin-revenue.ts`.
   */
  async getAdminMonthlyRevenue(selection: { month: string } | { year: number }): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if ('month' in selection) params.set('month', selection.month);
    else params.set('year', String(selection.year));
    const response = await authenticatedFetch(`${apiUrls.analytics.adminRevenueMonthly}?${params.toString()}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get top customers
   */
  async getTopCustomers(filters?: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    
    const url = `${apiUrls.analytics.topCustomers}${params.toString() ? `?${params.toString()}` : ''}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get recent orders
   */
  async getRecentOrders(filters?: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    
    const url = `${apiUrls.analytics.recentOrders}${params.toString() ? `?${params.toString()}` : ''}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get outlet performance comparison
   */
  async getOutletPerformance(filters: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    
    const response = await authenticatedFetch(`${apiUrls.analytics.outletPerformance}?${params.toString()}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get seasonal trends
   */
  async getSeasonalTrends(filters: AnalyticsFilters): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    
    const response = await authenticatedFetch(`${apiUrls.analytics.seasonalTrends}?${params.toString()}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * Export analytics data
   */
  async exportAnalytics(filters: AnalyticsFilters, format: 'csv' | 'excel' = 'csv'): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    if (filters.groupBy) params.append('groupBy', filters.groupBy);
    params.append('format', format);
    
    const response = await authenticatedFetch(`${apiUrls.analytics.export}?${params.toString()}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * Get today's operational metrics
   */
  async getTodayMetrics(): Promise<ApiResponse<{
    todayPickups: number;
    todayReturns: number;
    overdueItems: number;
    productUtilization: number;
  }>> {
    // Add timestamp to bypass cache
    const url = `${apiUrls.analytics.todayMetrics}?t=${Date.now()}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Today's work for an outlet team (#350): handovers, returns, overdue, no-shows,
   * and deposits/fees for managers (`cash` is null for staff).
   * @param outletIds - merchant only: narrow to these outlets
   */
  async getOutletOperations(outletIds?: number[], options?: { collateralHeld?: boolean }): Promise<ApiResponse<OutletOperations>> {
    const params = new URLSearchParams({ t: String(Date.now()) });
    if (outletIds && outletIds.length > 0) params.set('outletIds', outletIds.join(','));
    if (options?.collateralHeld) params.set('collateralHeld', '1');
    const response = await authenticatedFetch(`${apiUrls.analytics.outletOperations}?${params}`);
    return await parseApiResponse<OutletOperations>(response);
  },

  /**
   * Get growth metrics
   */
  async getGrowthMetrics(filters?: AnalyticsFilters): Promise<ApiResponse<{
    customerGrowth: number;
    revenueGrowth: number;
    customerBase: number;
  }>> {
    const params = new URLSearchParams();
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    params.append('t', Date.now().toString()); // Add timestamp to bypass cache
    
    const url = `${apiUrls.analytics.growthMetrics}?${params.toString()}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  },

  /**
   * Canonical Overview report — revenue, growth, series, operational snapshot, rankings.
   * Prefer this over separate growth/top-products/top-customers calls.
   */
  async getPeriodReport(filters: AnalyticsFilters & { limit?: number; byOutlet?: boolean } = {}): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.outletId) params.append('outletId', filters.outletId.toString());
    // #827: some of the merchant's outlets, and the per-outlet rows
    if (filters.outletIds && filters.outletIds.length > 0) params.append('outletIds', filters.outletIds.join(','));
    if (filters.byOutlet) params.append('byOutlet', '1');
    if (filters.merchantId) params.append('merchantId', filters.merchantId.toString());
    if (filters.groupBy) params.append('groupBy', filters.groupBy);
    if (filters.limit) params.append('limit', filters.limit.toString());
    params.append('t', Date.now().toString());

    const response = await authenticatedFetch(`${apiUrls.analytics.period}?${params.toString()}`);
    return await parseApiResponse<any>(response);
  },

  /**
   * #1612 AI summary of last week for Tổng quan: never calls AI (status NONE = not opened yet this week).
   * #1619 `period: 'month'` = last calendar month.
   */
  async getWeeklySummary(period: 'week' | 'month' = 'week'): Promise<ApiResponse<any>> {
    const query = period === 'month' ? 'period=month&' : '';
    const response = await authenticatedFetch(`${apiUrls.analytics.weeklySummary}?${query}t=${Date.now()}`);
    return await parseApiResponse<any>(response);
  },

  /** #1612 the stored summary of last week (#1619 or month), or write it now (one AI call per scope and period) */
  async writeWeeklySummary(period: 'week' | 'month' = 'week'): Promise<ApiResponse<any>> {
    const url = period === 'month' ? `${apiUrls.analytics.weeklySummary}?period=month` : apiUrls.analytics.weeklySummary;
    const response = await authenticatedFetch(url, { method: 'POST' });
    return await parseApiResponse<any>(response);
  },

  /**
   * Get enhanced dashboard summary with all metrics
   */
  async getEnhancedDashboardSummary(filters?: AnalyticsFilters): Promise<ApiResponse<{
    totalRevenue: number;
    todayRevenue: number;
    totalOrders: number;
    futureIncome: number;
    todayPickups: number;
    todayReturns: number;
    overdueItems: number;
    productUtilization: number;
    customerGrowth: number;
    revenueGrowth: number;
    customerBase: number;
  }>> {
    const params = new URLSearchParams();
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    params.append('t', Date.now().toString()); // Add timestamp to bypass cache
    
    const url = `${apiUrls.analytics.enhancedDashboard}?${params.toString()}`;
    const response = await authenticatedFetch(url);
    return await parseApiResponse<any>(response);
  }
};
