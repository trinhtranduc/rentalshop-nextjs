// ============================================================================
// SIMPLIFIED DATABASE PACKAGE EXPORTS - NEW VERSION
// ============================================================================
// This is the new, simplified version that replaces the complex dual ID system
// Goal: Reduce from 139 exports to ~10 simple functions

import { prisma } from './client';
import { simplifiedUsers } from './user';
import { simplifiedCustomers } from './customer';
import { simplifiedProducts } from './product';
import { simplifiedOrders } from './order';
import { simplifiedPayments } from './payment';
import { simplifiedOutlets } from './outlet';
import { simplifiedPlans } from './plan';
import { simplifiedSubscriptions } from './subscription';
import { simplifiedSubscriptionActivities } from './subscription-activity';
import { simplifiedSubscriptionExpiryReminders } from './subscription-expiry-reminder';
import { simplifiedMerchants } from './merchant';
import { simplifiedPlanLimitAddons } from './plan-limit-addon';
import { simplifiedAddonPrices, simplifiedMerchantAddons } from './addon-price';
import { simplifiedOrderNumbers } from './order-number-generator';
import { simplifiedCategories } from './category';
import { simplifiedAuditLogs } from './audit-logs';
import { simplifiedOrderItems } from './order-items';
import { sessions } from './sessions';
import { outletOperations } from './outlet-operations';
import { refreshTokens } from './refresh-tokens';
import { deviceTokens } from './device-tokens';
import { notifications } from './notifications';
import { merchantModules } from './merchant-module';
import { attendance } from './attendance';
import { simplifiedSync } from './sync';
import { simplifiedPosts } from './post';
import { simplifiedPostCategories } from './post-category';
import { simplifiedPostTags } from './post-tag';
import { simplifiedEmbeddingJobs } from './embedding-job';
import { userOutletGrants } from './user-outlet-grant';

// Optimized order functions (temporarily disabled due to type issues)
// export { 
//   searchOrdersOptimized, 
//   searchOrdersWithCursor, 
//   getOrderDetailsOptimized, 
//   getOrderSummary 
// } from './order-optimized';

// Database client
export { prisma };

// ============================================================================
// TYPES FOR SIMPLIFIED API
// ============================================================================

export interface SimpleFilters {
  merchantId?: number;
  outletId?: number;
  isActive?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}

export interface SimpleResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

// ============================================================================
// SIMPLIFIED DATABASE API
// ============================================================================

/**
 * Simplified database operations
 * Replaces the complex dual ID system with simple, consistent operations
 */
const db = {
  // ============================================================================
  // PRISMA CLIENT (for transactions)
  // ============================================================================
  prisma,

  // ============================================================================
  // USER OPERATIONS
  // ============================================================================
  users: simplifiedUsers,
  /** #1763 an OUTLET_ADMIN's extra outlets (users only) */
  userOutletGrants,

  // ============================================================================
  // CUSTOMER OPERATIONS
  // ============================================================================
  customers: simplifiedCustomers,

  // ============================================================================
  // PRODUCT OPERATIONS
  // ============================================================================
  products: simplifiedProducts,

  // ============================================================================
  // ORDER OPERATIONS
  // ============================================================================
  orders: simplifiedOrders,

  // ============================================================================
  // PAYMENT OPERATIONS
  // ============================================================================
  payments: simplifiedPayments,

  // ============================================================================
  // OUTLET OPERATIONS
  // ============================================================================
  outlets: simplifiedOutlets,

  // ============================================================================
  // MERCHANT OPERATIONS
  // ============================================================================
  merchants: simplifiedMerchants,

  // ============================================================================
  // PLAN OPERATIONS
  // ============================================================================
  plans: simplifiedPlans,

  // ============================================================================
  // CATEGORY OPERATIONS
  // ============================================================================
  categories: simplifiedCategories,

  // ============================================================================
  // AUDIT LOG OPERATIONS
  // ============================================================================
  auditLogs: simplifiedAuditLogs,

  // ============================================================================
  // ORDER ITEM OPERATIONS
  // ============================================================================
  orderItems: simplifiedOrderItems,

  // ============================================================================
  // SUBSCRIPTION OPERATIONS
  // ============================================================================
  subscriptions: simplifiedSubscriptions,

  // ============================================================================
  // ORDER NUMBER OPERATIONS
  // ============================================================================
  orderNumbers: simplifiedOrderNumbers,

  // ============================================================================
  // OUTLET STOCK OPERATIONS
  // ============================================================================
  outletStock: {
    /**
     * Aggregate outlet stock statistics
     */
    aggregate: async (options: any) => {
      return await prisma.outletStock.aggregate(options);
    }
  },

  // ============================================================================
  // SUBSCRIPTION ACTIVITY OPERATIONS
  // ============================================================================
  subscriptionActivities: simplifiedSubscriptionActivities,

  // ============================================================================
  // SUBSCRIPTION EXPIRY REMINDER OPERATIONS
  // ============================================================================
  subscriptionExpiryReminders: simplifiedSubscriptionExpiryReminders,

  // ============================================================================
  // PLAN LIMIT ADDON OPERATIONS
  // ============================================================================
  planLimitAddons: simplifiedPlanLimitAddons,

  // ADD-ON PRICES (#850): admin price list and priced add-ons of a shop
  addonPrices: simplifiedAddonPrices,
  merchantAddons: simplifiedMerchantAddons,

  // ============================================================================
  // SESSION OPERATIONS (Single Session Enforcement)
  // ============================================================================
  sessions,

  // OUTLET OPERATIONS PANEL (#350)
  outletOperations,

  // ============================================================================
  // REFRESH TOKEN OPERATIONS
  // ============================================================================
  refreshTokens,

  // ============================================================================
  // DEVICE TOKEN (PUSH NOTIFICATIONS)
  // ============================================================================
  deviceTokens,

  // ============================================================================
  // IN-APP NOTIFICATION INBOX
  // ============================================================================
  notifications,

  // ============================================================================
  // FEATURE MODULES + ATTENDANCE (#907)
  // ============================================================================
  merchantModules,
  attendance,

  // ============================================================================
  // SYNC OPERATIONS (Temporary - for sync-standalone endpoint)
  // ============================================================================
  sync: simplifiedSync,

  // ============================================================================
  // POST OPERATIONS
  // ============================================================================
  posts: simplifiedPosts,

  // ============================================================================
  // POST CATEGORY OPERATIONS
  // ============================================================================
  postCategories: simplifiedPostCategories,

  // ============================================================================
  // POST TAG OPERATIONS
  // ============================================================================
  postTags: simplifiedPostTags,

  // ============================================================================
  // EMBEDDING JOB QUEUE OPERATIONS
  // ============================================================================
  embeddingJobs: simplifiedEmbeddingJobs,
};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Check database connection health
 * Enhanced with detailed error information for diagnostics
 */
const checkDatabaseConnection = async () => {
  try {
    console.log('🔍 DATABASE CONNECTION CHECK: Starting...');
    await prisma.$queryRaw`SELECT 1`;
    console.log('✅ DATABASE CONNECTION CHECK: Success');
    return { status: 'connected' };
  } catch (error: any) {
    console.error('❌ DATABASE CONNECTION CHECK: Failed', {
      errorName: error?.name,
      errorMessage: error?.message,
      errorCode: error?.code,
      isPrismaError: error?.name === 'PrismaClientInitializationError',
      hasDatabaseUrl: !!process.env.DATABASE_URL,
    });
    return { 
      status: 'disconnected', 
      error: error instanceof Error ? error.message : 'Unknown error',
      errorName: error?.name,
      errorCode: error?.code,
    };
  }
};

/**
 * Generate next order number (simplified) - Random 6 digits
 */
const generateOrderNumber = async (outletId: number): Promise<string> => {
  const outlet = await prisma.outlet.findUnique({
    where: { id: outletId },
    select: { id: true }
  });

  if (!outlet) {
    throw new Error(`Outlet with id ${outletId} not found`);
  }

  // Generate random 6-digit number (100000 to 999999)
  const generateRandom6Digits = (): string => {
    return Math.floor(100000 + Math.random() * 900000).toString();
  };

  const maxRetries = 10;
  for (let i = 0; i < maxRetries; i++) {
    const orderNumber = generateRandom6Digits();
    
    // Check if order number already exists
    const existingOrder = await prisma.order.findUnique({
      where: { orderNumber }
    });

    if (!existingOrder) {
      return orderNumber;
    }
  }

  throw new Error('Failed to generate unique 6-digit random order number after maximum retries');
};

// ============================================================================
// EXPORTS
// ============================================================================

export { db, checkDatabaseConnection, generateOrderNumber };

// Export refresh token functions
export { refreshTokens, createRefreshToken, rotateRefreshToken, revokeRefreshToken, revokeAllUserTokens } from './refresh-tokens';

// Export device token (push notification) functions
export {
  deviceTokens,
  upsertDeviceToken,
  deactivateDeviceToken,
  deactivateTokensByPushToken,
  findActivePushTokensForOutlet,
  findActivePushTokensForUsers,
} from './device-tokens';

// #907 feature modules and attendance
export { merchantModules, getActiveMerchantModuleKeys, getMerchantModuleSources, isMerchantModuleActive } from './merchant-module';
export { attendance } from './attendance';
export type { AttendanceScanInput, PunchInput, PunchPlanIn, AttendanceEditInput, ShiftRuleInput } from './attendance';
export type { DevicePlatform, UpsertDeviceTokenInput } from './device-tokens';

// Export in-app notification inbox functions
export {
  notifications,
  findActiveUserIdsForOutlet,
  findOrderNotificationRecipients,
  createNotificationsForUsers,
  listNotificationsForUser,
  getUnreadNotificationCount,
  markNotificationRead,
  markNotificationUnread,
  markAllNotificationsRead,
  deleteNotification,
  deleteAllReadNotifications,
} from './notifications';
export type { CreateNotificationInput, NotificationListFilters } from './notifications';

// Export payment functions
export { simplifiedPayments } from './payment';

// Export subscription activity functions
export { simplifiedSubscriptionActivities } from './subscription-activity';

// Export subscription expiry reminder functions
export {
  simplifiedSubscriptionExpiryReminders,
  findSubscriptionsExpiringInDays,
  findSentExpiryReminderKeys,
  recordExpiryReminderSent,
  buildExpiryReminderKey,
} from './subscription-expiry-reminder';
export type { ExpiringSubscription } from './subscription-expiry-reminder';

// Legacy exports for backward compatibility
export { getSubscriptionByMerchantId, createSubscriptionPayment, updateSubscription, getExpiredSubscriptions, getSubscriptionById, changePlan, renewSubscription, cancelSubscription, pauseSubscription, resumeSubscription } from './subscription';

// Export product functions
export {
  createGroupWithVariants, convertProductToGroup, addVariants, renameGroup, updateGroupShared, propagateGroupShared,
  checkVariantNames, variantFullName, MAX_VARIANTS, MAX_VARIANT_NAME,
} from './product-group';
export { resolveProductCategoryId } from './product';
export { syncProductTotalStock, updateOutletStockForOrder, adjustOutletStockForEditedOrderItems, adjustOutletStockForEditedSaleItems } from './product';
export { AuditLogger, getAuditLogger, extractAuditContext } from './audit';
export type { AuditContext } from './audit';
export { getOutletOrderStats, createOrderNumberWithFormat } from './order-number-generator';
export { getDefaultOutlet, getDefaultBankAccount } from './outlet';
export type { OrderNumberFormat } from './order-number-generator';
export { searchOrders } from './order'; // Legacy order search function
export type { CreateOrderOnceOptions, OrderCreateGuard, OrderCreateGuardItem } from './order-create-guard';

// Registration functions
export { registerUser, registerMerchantWithTrial } from './registration';
export type { RegistrationInput, RegistrationResult } from './registration';
export {
  provisionDefaultLoyaltyProgram,
  DEFAULT_LOYALTY_PROGRAM_NAME,
  DEFAULT_LOYALTY_TIER_NAME,
} from './loyalty-provision';
export type { LoyaltyProvisionClient } from './loyalty-provision';

// Onboarding seed localization (first registration / first login defaults)
export {
  getLocalizedRegistrationDefaults,
  getDefaultOutletName,
  getOnboardingCopy,
  ONBOARDING_SAMPLE_MARKER,
  resolveOnboardingLocale,
  resolveOnboardingLocaleFromContext,
  DEFAULT_CATEGORY_NAMES,
} from './onboarding-sample';
export type {
  OnboardingLocale,
} from './onboarding-sample';

// Email verification functions
export * from './email-verification';

// Password reset functions
export * from './password-reset';

// Query builder helpers
export * from './query-builder';
export {
  resolveMerchantListFilters,
  merchantPlanNameWhere,
} from './merchant-list-filters';

// Cleanup utilities
export { cleanupOldRequestLogs } from './cleanup-request-logs';

// ============================================================================
// MACHINE LEARNING SERVICES (Image Search) - REMOVED FROM MAIN EXPORTS
// ============================================================================
// NOTE: These exports have been moved to a separate server-only file to prevent
// client-side bundling issues with native dependencies (sharp, @xenova/transformers)
// 
// To use ML services, import from '@rentalshop/database/server' instead:
// import { getEmbeddingService } from '@rentalshop/database/server';
//
// DO NOT import these in client-side code (components, hooks, etc.)
// They will cause build errors due to native dependencies

// ============================================================================
// MIGRATION GUIDE
// ============================================================================
/*
OLD WAY (139 exports):
import { 
  findOutletByPublicId, 
  convertOutletPublicIdToDatabaseId,
  getCustomerByPublicId as getCustomerById,
  getOutletByPublicId as getOutletById,
  // ... 135 more exports
} from '@rentalshop/database';

NEW WAY (3 main exports):
import { db, prisma, checkDatabaseConnection } from '@rentalshop/database';

// Usage examples:
const user = await db.users.findById(123);
const users = await db.users.search({ merchantId: 1, page: 1, limit: 20 });
const product = await db.products.findByBarcode('123456789');
const orders = await db.orders.search({ outletId: 1, status: 'ACTIVE' });

BENEFITS:
✅ 93% reduction in exports (139 → 10)
✅ Consistent API across all entities
✅ No more dual ID complexity
✅ Better TypeScript support
✅ Easier to maintain and debug
✅ Better performance with optimized queries
*/
