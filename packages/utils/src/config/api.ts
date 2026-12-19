// ============================================================================
// COMPREHENSIVE API CONFIGURATION
// ============================================================================

import { Environment } from './environment';

export interface ApiConfig {
  // Server-side configuration
  database: {
    url: string;
    type: 'sqlite' | 'postgresql';
  };
  auth: {
    jwtSecret: string;
    expiresIn: string;
  };
  cors: {
    origins: string[];
  };
  features: {
    emailVerification: boolean;
    analytics: boolean;
    rateLimiting: boolean;
  };
  urls: {
    client: string;
    admin: string;
    api: string;
    mobile?: string;
  };
  logging: {
    level: string;
    format: string;
  };
  security: {
    rateLimitMax: number;
    rateLimitWindow: string;
  };
}

// Client-side API URL configuration
export interface ApiUrls {
  base: string;
  auth: {
    login: string;
    register: string;
    verify: string;
      verifyEmail: string;
    refresh: string;
    logout: string;
    forgotPassword: string;
    resetPassword: string;
    changePassword: string;
    resendVerification: string;
    registerMerchantGoogle: string;
    loginGoogle: string;
  };
  businessTags: {
    list: string;
  };
  categories: {
    list: string;
    create: string;
    update: (id: number) => string;
    delete: (id: number) => string;
  };
  products: {
    list: string;
    create: string;
    update: (id: number) => string;
    delete: (id: number) => string;
    updateStock: (id: number) => string;
    bulkUpdate: string;
    bulkImport: string;
    batchDelete: string;
    /** #1341 PUT: tick / untick "Hiện ở chi nhánh" */
    listing: string;
    /** #1823 POST: move stock of many products from one branch to another */
    stockTransfer: string;
    availability: (id: number) => string;
    availabilityCalendar: (id: number) => string;
    batchAvailability: string;
    /** #1347 POST: "Chi nhánh khác còn N" for products short at the order's branch */
    otherOutletsAvailability: string;
    export: string;
  };
  orders: {
    list: string;
    create: string;
    update: (id: number) => string;
    delete: (id: number) => string;
    batchDelete: string;
    getByNumber: (orderNumber: string) => string;
    updateStatus: (id: number) => string;
    stats: string;
    export: string;
  };
  customers: {
    list: string;
    create: string;
    update: (id: number) => string;
    delete: (id: number) => string;
    history: (id: number) => string;
    batchDelete: string;
    stats: string;
    export: string;
    bulkImport: string;
  };
  bookingRequests: {
    list: string;
    get: (id: number) => string;
    prepare: (id: number) => string;
    reject: (id: number) => string;
  };
  loyalty: {
    program: string;
    tiers: string;
    tier: (id: number) => string;
    customerSummary: (id: number) => string;
    customerTransactions: (id: number) => string;
    validateRedeem: string;
    calculateEarn: string;
    adjust: string;
    syncHistory: string;
  };
  outlets: {
    list: string;
    create: string;
    get: (id: number) => string;
    update: (id: number) => string;
    delete: (id: number) => string;
    stats: string;
  };
  users: {
    list: string;
    create: string;
    update: (id: number) => string;
    delete: (id: number) => string;
    updateRole: (id: number) => string;
    updateStatus: (id: number) => string;
    assignOutlet: (id: number) => string;
    deleteAccount: string;
    updateByPublicId: (id: number) => string;
    activateByPublicId: (id: number) => string;
    deactivateByPublicId: (id: number) => string;
    deleteByPublicId: (id: number) => string;
    export: string;
  };
  plans: {
    list: string;
    create: string;
    get: (id: number) => string;
    update: (id: number) => string;
    delete: (id: number) => string;
    stats: string;
    public: string;
    stripePrices: (id: number) => string;
    lemonSqueezyVariants: (id: number) => string;
  };
  planVariants: {
    list: string;
    create: string;
    get: (id: number) => string;
    update: (id: number) => string;
    delete: (id: number) => string;
    bulk: string;
    recycle: string;
    restore: (id: number) => string;
    stats: string;
  };
  billingCycles: {
    list: string;
    create: string;
    get: (id: number) => string;
    update: (id: number) => string;
    delete: (id: number) => string;
  };
  payments: {
    list: string;
    create: string;
    manual: string;
    get: (id: number) => string;
    update: (id: number) => string;
    delete: (id: number) => string;
    process: (id: number) => string;
    refund: (id: number) => string;
    stats: string;
    export: string;
  };
  subscriptions: {
    list: string;
    create: string;
    get: (id: number) => string;
    update: (id: number) => string;
    delete: (id: number) => string;
    renew: (id: number) => string;
    extend: (id: number) => string;
    calculateExtension: (id: number) => string;
    status: string;
    stats: string;
  };
  analytics: {
    dashboard: string;
    system: string;
    revenue: string;
    orders: string;
    income: string;
    period: string;
    /** #1612 AI summary of last week (GET reads, POST writes once a week) */
    weeklySummary: string;
    overview: string;
    topProducts: string;
    topOutlets: string;
    /** #1482 admin: plan revenue per month / year */
    adminRevenueMonthly: string;
    topCustomers: string;
    recentOrders: string;
    recentActivities: string;
    inventory: string;
    /** #1745 Vốn hàng: units, cost total and money earned from handed-over rentals */
    stockValue: string;
    outletPerformance: string;
    seasonalTrends: string;
    export: string;
    todayMetrics: string;
    outletOperations: string;
    growthMetrics: string;
    enhancedDashboard: string;
  };
  merchants: {
    list: string;
    create: string;
    get: (id: number) => string;
    update: (id: number) => string;
    delete: (id: number) => string;
    updatePlan: (id: number) => string;
    getPlan: (id: number) => string;
    extendPlan: (id: number) => string;
    cancelPlan: (id: number) => string;
    loyalty: (id: number) => string;
    loyaltySyncHistory: (id: number) => string;
    export: string;
    pricing: {
      get: (id: number) => string;
      update: (id: number) => string;
    };
    products: {
      list: (merchantId: number) => string;
      get: (merchantId: number, productId: number) => string;
      create: (merchantId: number) => string;
      update: (merchantId: number, productId: number) => string;
      delete: (merchantId: number, productId: number) => string;
    };
    orders: {
      list: (merchantId: number) => string;
      get: (merchantId: number, orderId: number) => string;
      create: (merchantId: number) => string;
      update: (merchantId: number, orderId: number) => string;
      delete: (merchantId: number, orderId: number) => string;
    };
    users: {
      list: (merchantId: number) => string;
      get: (merchantId: number, userId: number) => string;
      create: (merchantId: number) => string;
      update: (merchantId: number, userId: number) => string;
      delete: (merchantId: number, userId: number) => string;
    };
    outlets: {
      list: (merchantId: number) => string;
      get: (merchantId: number, outletId: number) => string;
      create: (merchantId: number) => string;
      update: (merchantId: number, outletId: number) => string;
      delete: (merchantId: number, outletId: number) => string;
      bankAccounts: {
        list: (merchantId: number, outletId: number) => string;
        create: (merchantId: number, outletId: number) => string;
        get: (merchantId: number, outletId: number, accountId: number) => string;
        update: (merchantId: number, outletId: number, accountId: number) => string;
        delete: (merchantId: number, outletId: number, accountId: number) => string;
      };
    };
    planLimitAddons: {
      list: (merchantId: number) => string;
      get: (merchantId: number, addonId: number) => string;
      create: (merchantId: number) => string;
      update: (merchantId: number, addonId: number) => string;
      delete: (merchantId: number, addonId: number) => string;
    };
  };
  /** #850 add-on price list and a shop's priced add-ons */
  addonPrices: {
    list: string;
    create: string;
    update: (id: number) => string;
    merchantList: (merchantId: number) => string;
    merchantQuote: (merchantId: number) => string;
    merchantAdd: (merchantId: number) => string;
    merchantUpdate: (merchantId: number, addonId: number) => string;
  };
  planLimitAddons: {
    list: string;
    get: (id: number) => string;
    create: string;
    update: (id: number) => string;
    delete: (id: number) => string;
    getByMerchant: (merchantId: number) => string;
    createByMerchant: (merchantId: number) => string;
  };
  settings: {
    merchant: string;
    user: string;
    outlet: string;
    billing: string;
    currency: string;
    deposit: string;
    orders: string;
    changePassword: string;
    uploadPicture: string;
    deletePicture: string;
    preferences: string;
    activityLog: string;
    profileNotifications: string;
    markNotificationRead: (id: number) => string;
    markAllNotificationsRead: string;
  };
  system: {
    backup: string;
    backupSchedule: string;
    backupVerify: string;
    stats: string;
    health: string;
    logs: string;
    deletedRecords: string;
    embeddingBackfill: string;
    /** #1095 */
    embeddingJobs: string;
  };
  notifications: {
    list: string;
    get: (id: number) => string;
    markRead: (id: number) => string;
    markUnread: (id: number) => string;
    markAllRead: string;
    delete: (id: number) => string;
    deleteAllRead: string;
    unreadCount: string;
    preferences: string;
    test: string;
  };
    auditLogs: {
      list: string;
      stats: string;
      export: string;
    };
    calendar: {
      orders: string;
      ordersCount: string;
      ordersByDate: string;
    };
    referrals: {
      list: string;
    };
    affiliate: {
      stats: string;
      referredMerchants: string;
    };
    posts: {
      list: string;
      public: string;
      create: string;
      get: (id: number) => string;
      getBySlug: (slug: string) => string; // /api/posts/slug/[slug]
      update: (id: number) => string;
      delete: (id: number) => string;
      categories: {
        list: string;
        public: string;
        create: string;
        get: (id: number) => string;
        update: (id: number) => string;
        delete: (id: number) => string;
      };
      tags: {
        list: string;
        public: string;
        create: string;
        get: (id: number) => string;
        update: (id: number) => string;
        delete: (id: number) => string;
      };
    };
  }

/**
 * Get the current environment
 */
function getEnvironment(): Environment {
  // Check for explicit environment variable first
  const explicitEnv = process.env.NEXT_PUBLIC_APP_ENV || process.env.APP_ENV;
  if (explicitEnv === 'local' || explicitEnv === 'development' || explicitEnv === 'production') {
    return explicitEnv;
  }

  // Check Railway's native environment variable
  const railwayEnv = process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME;
  if (railwayEnv === 'development') {
    return 'development';
  }
  if (railwayEnv === 'production') {
    return 'production';
  }

  // Check if we're on Railway development domain
  if (typeof window !== 'undefined' && window.location.hostname.includes('dev-client-development')) {
    return 'development';
  }

  // Fallback to NODE_ENV
  if (process.env.NODE_ENV === 'production') {
    return 'production';
  }

  // Default to local for development
  return 'local';
}

/**
 * Get API base URL for current environment
 * SOLUTION 1: Ensure consistent API URL across all calls
 */
function getApiBaseUrlInternal(): string {
  const shouldLogApiConfig =
    process.env.DEBUG_API_CONFIG === 'true' || process.env.NODE_ENV !== 'production';

  // PRIORITY 1: Always use NEXT_PUBLIC_API_URL if set (most reliable)
  if (process.env.NEXT_PUBLIC_API_URL) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL.trim();
    if (shouldLogApiConfig) {
      console.log('✅ Using NEXT_PUBLIC_API_URL:', apiUrl);
    }
    return apiUrl;
  }
  
  const env = getEnvironment();
  
  // Debug logging
  if (shouldLogApiConfig) {
    console.log('🔍 Environment Detection:', {
      NODE_ENV: process.env.NODE_ENV,
      NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
      APP_ENV: process.env.APP_ENV,
      RAILWAY_ENVIRONMENT: process.env.RAILWAY_ENVIRONMENT,
      RAILWAY_ENVIRONMENT_NAME: process.env.RAILWAY_ENVIRONMENT_NAME,
      detectedEnv: env,
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'NOT SET'
    });
  }
  
  // PRIORITY 2: Use environment-based defaults
  switch (env) {
    case 'local':
      // For local, use dev-api.anyrent.shop to avoid CORS issues
      const localUrl = 'https://dev-api.anyrent.shop';
      if (shouldLogApiConfig) {
        console.log('✅ Local environment detected, using dev API:', localUrl);
        console.log('💡 To use localhost:3002, set NEXT_PUBLIC_API_URL=http://localhost:3002 in .env');
      }
      return localUrl;
    
    case 'development':
      return 'https://dev-api.anyrent.shop';
    
    case 'production':
      return 'https://api.anyrent.shop';
    
    default:
      console.warn('⚠️ Unknown environment, defaulting to production API');
      return 'https://api.anyrent.shop';
  }
}

/**
 * Get server-side API configuration
 */
function getApiConfig(): ApiConfig {
  const environment = getEnvironment();
  
  // Base configuration
  const baseConfig: Partial<ApiConfig> = {
    cors: {
      origins: []
    },
    features: {
      emailVerification: false,
      analytics: false,
      rateLimiting: false
    },
    logging: {
      level: 'info',
      format: 'json'
    },
    security: {
      rateLimitMax: 1000,
      rateLimitWindow: '15m'
    }
  };

  // Environment-specific configurations
  switch (environment) {
    case 'local':
      return {
        ...baseConfig,
        database: {
          url: process.env.DATABASE_URL || 'file:./dev.db',
          type: 'sqlite'
        },
        auth: {
          jwtSecret: process.env.JWT_SECRET || 'local-jwt-secret-key-change-this',
          expiresIn: process.env.JWT_EXPIRES_IN || '7d'
        },
        cors: {
          origins: [
            'http://localhost:3000',  // Client App
            'http://localhost:3001',  // Admin App
            'http://localhost:3002',  // API Server
            'http://localhost:3003'   // Mobile App (Future)
          ]
        },
        features: {
          emailVerification: false,
          analytics: false,
          rateLimiting: false
        },
        urls: {
          client: process.env.CLIENT_URL || 'http://localhost:3000',
          admin: process.env.ADMIN_URL || 'http://localhost:3001',
          api: process.env.API_URL || 'https://dev-api.anyrent.shop',
          mobile: process.env.MOBILE_URL || 'http://localhost:3003'
        },
        logging: {
          level: process.env.LOG_LEVEL || 'debug',
          format: process.env.LOG_FORMAT || 'pretty'
        },
        security: {
          rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '1000'),
          rateLimitWindow: process.env.RATE_LIMIT_WINDOW || '15m'
        }
      };

    case 'development':
      return {
        ...baseConfig,
        database: {
          url: process.env.DATABASE_URL || 'postgresql://username:password@localhost:5432/rentalshop_dev',
          type: 'postgresql'
        },
        auth: {
          jwtSecret: process.env.JWT_SECRET || 'dev-jwt-secret-key-change-this',
          expiresIn: process.env.JWT_EXPIRES_IN || '7d'
        },
        cors: {
          origins: [
            'https://dev.anyrent.shop',
            'https://dev-admin.anyrent.shop',
            'https://dev-api.anyrent.shop'
          ]
        },
        features: {
          emailVerification: true,
          analytics: true,
          rateLimiting: true
        },
        urls: {
          client: process.env.CLIENT_URL || 'https://dev.anyrent.shop',
          admin: process.env.ADMIN_URL || 'https://dev-admin.anyrent.shop',
          api: process.env.API_URL || 'https://dev-api.anyrent.shop',
          mobile: process.env.MOBILE_URL || 'http://localhost:3003'
        },
        logging: {
          level: process.env.LOG_LEVEL || 'info',
          format: process.env.LOG_FORMAT || 'json'
        },
        security: {
          rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '500'),
          rateLimitWindow: process.env.RATE_LIMIT_WINDOW || '15m'
        }
      };

    case 'production':
      return {
        ...baseConfig,
        database: {
          url: process.env.DATABASE_URL || 'postgresql://username:password@your-prod-host:5432/rentalshop_prod',
          type: 'postgresql'
        },
        auth: {
          jwtSecret: process.env.JWT_SECRET || 'your-super-secure-jwt-secret-key-here',
          expiresIn: process.env.JWT_EXPIRES_IN || '1d'
        },
        cors: {
          origins: [
            'https://anyrent.shop',
            'https://admin.anyrent.shop',
            'https://api.anyrent.shop'
          ]
        },
        features: {
          emailVerification: true,
          analytics: true,
          rateLimiting: true
        },
        urls: {
          client: process.env.CLIENT_URL || 'https://anyrent.shop',
          admin: process.env.ADMIN_URL || 'https://admin.anyrent.shop',
          api: process.env.API_URL || 'https://api.anyrent.shop',
          mobile: process.env.MOBILE_URL || 'http://localhost:3003'
        },
        logging: {
          level: process.env.LOG_LEVEL || 'warn',
          format: process.env.LOG_FORMAT || 'json'
        },
        security: {
          rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '100'),
          rateLimitWindow: process.env.RATE_LIMIT_WINDOW || '15m'
        }
      };

    default:
      throw new Error(`Unknown environment: ${environment}`);
  }
}

/**
 * Create client-side API URLs configuration
 */
function createApiUrls(): ApiUrls {
  const base = getApiBaseUrlInternal();
  
  return {
    base,
    auth: {
      login: `${base}/api/auth/login`,
      register: `${base}/api/auth/register`,
      verify: `${base}/api/auth/verify`,
      verifyEmail: `${base}/api/auth/verify-email`,
      refresh: `${base}/api/auth/refresh`,
      logout: `${base}/api/auth/logout`,
      forgotPassword: `${base}/api/auth/forgot-password`,
      resetPassword: `${base}/api/auth/reset-password`,
      changePassword: `${base}/api/auth/change-password`,
      resendVerification: `${base}/api/auth/resend-verification`,
      registerMerchantGoogle: `${base}/api/auth/register/merchant-google`,
      loginGoogle: `${base}/api/auth/login/google`,
    },
    businessTags: {
      list: `${base}/api/business-tags`,
    },
    categories: {
      list: `${base}/api/categories`,
      create: `${base}/api/categories`,
      update: (id: number) => `${base}/api/categories/${id}`,
      delete: (id: number) => `${base}/api/categories/${id}`,
    },
    products: {
      list: `${base}/api/products`,
      create: `${base}/api/products`,
      update: (id: number) => `${base}/api/products/${id}`,
      delete: (id: number) => `${base}/api/products/${id}`,
      updateStock: (id: number) => `${base}/api/products/${id}/stock`,
      bulkUpdate: `${base}/api/products/bulk-update`,
      bulkImport: `${base}/api/products/bulk-import`,
      batchDelete: `${base}/api/products/batch-delete`,
      listing: `${base}/api/products/listing`,
      stockTransfer: `${base}/api/products/stock-transfer`,
      availability: (id: number) => `${base}/api/products/${id}/availability`,
      availabilityCalendar: (id: number) => `${base}/api/products/${id}/availability-calendar`,
      batchAvailability: `${base}/api/products/batch-availability`,
      otherOutletsAvailability: `${base}/api/products/other-outlets-availability`,
      export: `${base}/api/products/export`,
    },
    orders: {
      list: `${base}/api/orders`,
      create: `${base}/api/orders`,
      update: (id: number) => `${base}/api/orders/${id}`,
      delete: (id: number) => `${base}/api/orders/${id}`,
      batchDelete: `${base}/api/orders/batch-delete`,
      getByNumber: (orderNumber: string) => `${base}/api/orders/by-number/${encodeURIComponent(orderNumber)}`,
      updateStatus: (id: number) => `${base}/api/orders/${id}/status`,
      stats: `${base}/api/orders/stats`,
      export: `${base}/api/orders/export`,
    },
    customers: {
      list: `${base}/api/customers`,
      create: `${base}/api/customers`,
      update: (id: number) => `${base}/api/customers/${id}`,
      delete: (id: number) => `${base}/api/customers/${id}`,
      history: (id: number) => `${base}/api/customers/${id}/history`,
      batchDelete: `${base}/api/customers/batch-delete`,
      stats: `${base}/api/customers/stats`,
      export: `${base}/api/customers/export`,
      bulkImport: `${base}/api/customers/bulk-import`,
    },
    bookingRequests: {
      list: `${base}/api/booking-requests`,
      get: (id: number) => `${base}/api/booking-requests/${id}`,
      prepare: (id: number) => `${base}/api/booking-requests/${id}/prepare`,
      reject: (id: number) => `${base}/api/booking-requests/${id}/reject`,
    },
    loyalty: {
      program: `${base}/api/loyalty/program`,
      tiers: `${base}/api/loyalty/tiers`,
      tier: (id: number) => `${base}/api/loyalty/tiers/${id}`,
      customerSummary: (id: number) => `${base}/api/loyalty/customers/${id}/summary`,
      customerTransactions: (id: number) => `${base}/api/loyalty/customers/${id}/transactions`,
      validateRedeem: `${base}/api/loyalty/validate-redeem`,
      calculateEarn: `${base}/api/loyalty/calculate-earn`,
      adjust: `${base}/api/loyalty/adjust`,
      syncHistory: `${base}/api/loyalty/sync-history`,
    },
    outlets: {
      list: `${base}/api/outlets`,
      create: `${base}/api/outlets`,
      get: (id: number) => `${base}/api/outlets/${id}`,
      update: (id: number) => `${base}/api/outlets?outletId=${id}`,
      delete: (id: number) => `${base}/api/outlets?outletId=${id}`,
      stats: `${base}/api/outlets/stats`,
    },
    users: {
      list: `${base}/api/users`,
      create: `${base}/api/users`,
      update: (id: number) => `${base}/api/users/${id}`,
      delete: (id: number) => `${base}/api/users/${id}`,
      updateRole: (id: number) => `${base}/api/users/${id}/role`,
      updateStatus: (id: number) => `${base}/api/users/${id}/status`,
      assignOutlet: (id: number) => `${base}/api/users/${id}/assign-outlet`,
      deleteAccount: `${base}/api/users/delete-account`,
      updateByPublicId: (id: number) => `${base}/api/users/${id}`,
      activateByPublicId: (id: number) => `${base}/api/users/${id}`,
      deactivateByPublicId: (id: number) => `${base}/api/users/${id}`,
      deleteByPublicId: (id: number) => `${base}/api/users/${id}`,
      export: `${base}/api/users/export`,
    },
    plans: {
      list: `${base}/api/plans`,
      create: `${base}/api/plans`,
      get: (id: number) => `${base}/api/plans/${id}`,
      update: (id: number) => `${base}/api/plans/${id}`,
      delete: (id: number) => `${base}/api/plans/${id}`,
      stats: `${base}/api/plans/stats`,
      public: `${base}/api/plans/public`,
      stripePrices: (id: number) => `${base}/api/plans/${id}/stripe-prices`,
      lemonSqueezyVariants: (id: number) => `${base}/api/plans/${id}/lemon-squeezy-variants`,
    },
    planVariants: {
      list: `${base}/api/plan-variants`,
      create: `${base}/api/plan-variants`,
      get: (id: number) => `${base}/api/plan-variants/${id}`,
      update: (id: number) => `${base}/api/plan-variants/${id}`,
      delete: (id: number) => `${base}/api/plan-variants/${id}`,
      bulk: `${base}/api/plan-variants/bulk`,
      recycle: `${base}/api/plan-variants/recycle`,
      restore: (id: number) => `${base}/api/plan-variants/recycle/${id}`,
      stats: `${base}/api/plan-variants/stats`,
    },
    billingCycles: {
      list: `${base}/api/billing-cycles`,
      create: `${base}/api/billing-cycles`,
      get: (id: number) => `${base}/api/billing-cycles/${id}`,
      update: (id: number) => `${base}/api/billing-cycles/${id}`,
      delete: (id: number) => `${base}/api/billing-cycles/${id}`,
    },
    payments: {
      list: `${base}/api/payments`,
      create: `${base}/api/payments`,
      manual: `${base}/api/payments/manual`,
      get: (id: number) => `${base}/api/payments/${id}`,
      update: (id: number) => `${base}/api/payments/${id}`,
      delete: (id: number) => `${base}/api/payments/${id}`,
      process: (id: number) => `${base}/api/payments/${id}/process`,
      refund: (id: number) => `${base}/api/payments/${id}/refund`,
      stats: `${base}/api/payments/stats`,
      export: `${base}/api/payments/export`,
    },
    subscriptions: {
      list: `${base}/api/subscriptions`,
      create: `${base}/api/subscriptions`,
      get: (id: number) => `${base}/api/subscriptions/${id}`,
      update: (id: number) => `${base}/api/subscriptions/${id}`,
      delete: (id: number) => `${base}/api/subscriptions/${id}`,
      renew: (id: number) => `${base}/api/subscriptions/${id}/renew`,
      extend: (id: number) => `${base}/api/subscriptions/${id}/extend`,
      calculateExtension: (id: number) => `${base}/api/subscriptions/${id}/extend/calculate`,
      status: `${base}/api/subscriptions/status`,
      stats: `${base}/api/subscriptions/stats`,
    },
    analytics: {
      dashboard: `${base}/api/analytics/dashboard`,
      system: `${base}/api/analytics/system`,
      revenue: `${base}/api/analytics/revenue`,
      orders: `${base}/api/analytics/orders`,
      income: `${base}/api/analytics/income`,
      period: `${base}/api/analytics/period`,
      weeklySummary: `${base}/api/analytics/weekly-summary`,
      overview: `${base}/api/analytics/overview`,
      topProducts: `${base}/api/analytics/top-products`,
      topOutlets: `${base}/api/analytics/top-outlets`,
      adminRevenueMonthly: `${base}/api/admin/revenue/monthly`,
      topCustomers: `${base}/api/analytics/top-customers`,
      recentOrders: `${base}/api/analytics/recent-orders`,
      recentActivities: `${base}/api/analytics/recent-activities`,
      inventory: `${base}/api/analytics/inventory`,
      stockValue: `${base}/api/analytics/stock-value`,
      outletPerformance: `${base}/api/analytics/outlet-performance`,
      seasonalTrends: `${base}/api/analytics/seasonal-trends`,
      export: `${base}/api/analytics/export`,
      todayMetrics: `${base}/api/analytics/today-metrics`,
      outletOperations: `${base}/api/analytics/outlet-operations`,
      growthMetrics: `${base}/api/analytics/growth-metrics`,
      enhancedDashboard: `${base}/api/analytics/enhanced-dashboard`,
    },
    merchants: {
      list: `${base}/api/merchants`,
      create: `${base}/api/merchants`,
      get: (id: number) => `${base}/api/merchants/${id}`,
      update: (id: number) => `${base}/api/merchants/${id}`,
      delete: (id: number) => `${base}/api/merchants/${id}`,
      updatePlan: (id: number) => `${base}/api/merchants/${id}/plan`,
      getPlan: (id: number) => `${base}/api/merchants/${id}/plan`,
      extendPlan: (id: number) => `${base}/api/merchants/${id}/plan`,
      cancelPlan: (id: number) => `${base}/api/merchants/${id}/plan`,
      loyalty: (id: number) => `${base}/api/merchants/${id}/loyalty`,
      loyaltySyncHistory: (id: number) => `${base}/api/merchants/${id}/loyalty/sync-history`,
      export: `${base}/api/merchants/export`,
      pricing: {
        get: (id: number) => `${base}/api/merchants/${id}/pricing`,
        update: (id: number) => `${base}/api/merchants/${id}/pricing`,
      },
      products: {
        list: (merchantId: number) => `${base}/api/merchants/${merchantId}/products`,
        get: (merchantId: number, productId: number) => `${base}/api/merchants/${merchantId}/products/${productId}`,
        create: (merchantId: number) => `${base}/api/merchants/${merchantId}/products`,
        update: (merchantId: number, productId: number) => `${base}/api/merchants/${merchantId}/products/${productId}`,
        delete: (merchantId: number, productId: number) => `${base}/api/merchants/${merchantId}/products/${productId}`,
      },
      orders: {
        list: (merchantId: number) => `${base}/api/merchants/${merchantId}/orders`,
        get: (merchantId: number, orderId: number) => `${base}/api/merchants/${merchantId}/orders/${orderId}`,
        create: (merchantId: number) => `${base}/api/merchants/${merchantId}/orders`,
        update: (merchantId: number, orderId: number) => `${base}/api/merchants/${merchantId}/orders/${orderId}`,
        delete: (merchantId: number, orderId: number) => `${base}/api/merchants/${merchantId}/orders/${orderId}`,
      },
      users: {
        list: (merchantId: number) => `${base}/api/merchants/${merchantId}/users`,
        get: (merchantId: number, userId: number) => `${base}/api/merchants/${merchantId}/users/${userId}`,
        create: (merchantId: number) => `${base}/api/merchants/${merchantId}/users`,
        update: (merchantId: number, userId: number) => `${base}/api/merchants/${merchantId}/users/${userId}`,
        delete: (merchantId: number, userId: number) => `${base}/api/merchants/${merchantId}/users/${userId}`,
      },
      outlets: {
        list: (merchantId: number) => `${base}/api/merchants/${merchantId}/outlets`,
        get: (merchantId: number, outletId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}`,
        create: (merchantId: number) => `${base}/api/merchants/${merchantId}/outlets`,
        update: (merchantId: number, outletId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}`,
        delete: (merchantId: number, outletId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}`,
        bankAccounts: {
          list: (merchantId: number, outletId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}/bank-accounts`,
          create: (merchantId: number, outletId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}/bank-accounts`,
          get: (merchantId: number, outletId: number, accountId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}/bank-accounts/${accountId}`,
          update: (merchantId: number, outletId: number, accountId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}/bank-accounts/${accountId}`,
          delete: (merchantId: number, outletId: number, accountId: number) => `${base}/api/merchants/${merchantId}/outlets/${outletId}/bank-accounts/${accountId}`,
        },
      },
      planLimitAddons: {
        list: (merchantId: number) => `${base}/api/merchants/${merchantId}/plan-limit-addons`,
        get: (merchantId: number, addonId: number) => `${base}/api/plan-limit-addons/${addonId}`,
        create: (merchantId: number) => `${base}/api/merchants/${merchantId}/plan-limit-addons`,
        update: (merchantId: number, addonId: number) => `${base}/api/plan-limit-addons/${addonId}`,
        delete: (merchantId: number, addonId: number) => `${base}/api/plan-limit-addons/${addonId}`,
      },
    },
    addonPrices: {
      list: `${base}/api/addon-prices`,
      create: `${base}/api/addon-prices`,
      update: (id: number) => `${base}/api/addon-prices/${id}`,
      merchantList: (merchantId: number) => `${base}/api/merchants/${merchantId}/addons`,
      merchantQuote: (merchantId: number) => `${base}/api/merchants/${merchantId}/addons/quote`,
      merchantAdd: (merchantId: number) => `${base}/api/merchants/${merchantId}/addons`,
      merchantUpdate: (merchantId: number, addonId: number) => `${base}/api/merchants/${merchantId}/addons/${addonId}`,
    },
    planLimitAddons: {
      list: `${base}/api/plan-limit-addons`,
      get: (id: number) => `${base}/api/plan-limit-addons/${id}`,
      create: `${base}/api/plan-limit-addons`,
      update: (id: number) => `${base}/api/plan-limit-addons/${id}`,
      delete: (id: number) => `${base}/api/plan-limit-addons/${id}`,
      getByMerchant: (merchantId: number) => `${base}/api/merchants/${merchantId}/plan-limit-addons`,
      createByMerchant: (merchantId: number) => `${base}/api/merchants/${merchantId}/plan-limit-addons`,
    },
  settings: {
    merchant: `${base}/api/settings/merchant`,
    user: `${base}/api/users/profile`,
    outlet: `${base}/api/settings/outlet`,
    billing: `${base}/api/settings/billing`,
    currency: `${base}/api/settings/currency`,
    deposit: `${base}/api/settings/deposit`,
    orders: `${base}/api/settings/orders`,
    changePassword: `${base}/api/profile/change-password`,
    uploadPicture: `${base}/api/profile/upload-picture`,
    deletePicture: `${base}/api/profile/delete-picture`,
    preferences: `${base}/api/profile/preferences`,
    activityLog: `${base}/api/profile/activity-log`,
    profileNotifications: `${base}/api/profile/notifications`,
    markNotificationRead: (id: number) => `${base}/api/profile/notifications/${id}/read`,
    markAllNotificationsRead: `${base}/api/profile/notifications/mark-all-read`,
  },
  system: {
    backup: `${base}/api/system/backup`,
    backupSchedule: `${base}/api/system/backup/schedule`,
    backupVerify: `${base}/api/system/backup/verify`,
    stats: `${base}/api/system/stats`,
    health: `${base}/api/system/health`,
    logs: `${base}/api/system/logs`,
    deletedRecords: `${base}/api/deleted-records`,
    embeddingBackfill: `${base}/api/admin/embedding-backfill`,
    embeddingJobs: `${base}/api/admin/embedding-jobs`,
  },
    notifications: {
      list: `${base}/api/notifications`,
      get: (id: number) => `${base}/api/notifications/${id}`,
      markRead: (id: number) => `${base}/api/notifications/${id}/read`,
      markUnread: (id: number) => `${base}/api/notifications/${id}/unread`,
      markAllRead: `${base}/api/notifications/mark-all-read`,
      delete: (id: number) => `${base}/api/notifications/${id}`,
      deleteAllRead: `${base}/api/notifications/delete-read`,
      unreadCount: `${base}/api/notifications/unread-count`,
      preferences: `${base}/api/notifications/preferences`,
      test: `${base}/api/notifications/test`,
    },
    auditLogs: {
      list: `${base}/api/audit-logs`,
      stats: `${base}/api/audit-logs/stats`,
      export: `${base}/api/audit-logs/export`,
    },
    calendar: {
      orders: `${base}/api/calendar/orders`,
      ordersCount: `${base}/api/calendar/orders/count`,
      ordersByDate: `${base}/api/calendar/orders/by-date`,
    },
    referrals: {
      list: `${base}/api/referrals`,
    },
    affiliate: {
      stats: `${base}/api/affiliate/stats`,
      referredMerchants: `${base}/api/affiliate/referred-merchants`,
    },
    posts: {
      list: `${base}/api/posts`,
      public: `${base}/api/posts/public`,
      create: `${base}/api/posts`,
      get: (id: number) => `${base}/api/posts/${id}`,
      getBySlug: (slug: string) => `${base}/api/posts/slug/${slug}`,
      update: (id: number) => `${base}/api/posts/${id}`,
      delete: (id: number) => `${base}/api/posts/${id}`,
      categories: {
        list: `${base}/api/posts/categories`,
        public: `${base}/api/posts/categories/public`,
        create: `${base}/api/posts/categories`,
        get: (id: number) => `${base}/api/posts/categories/${id}`,
        update: (id: number) => `${base}/api/posts/categories/${id}`,
        delete: (id: number) => `${base}/api/posts/categories/${id}`,
      },
      tags: {
        list: `${base}/api/posts/tags`,
        public: `${base}/api/posts/tags/public`,
        create: `${base}/api/posts/tags`,
        get: (id: number) => `${base}/api/posts/tags/${id}`,
        update: (id: number) => `${base}/api/posts/tags/${id}`,
        delete: (id: number) => `${base}/api/posts/tags/${id}`,
      },
    },
  };
}

// ============================================================================
// EXPORTS
// ============================================================================

// Server-side configuration (for API server)
export const apiConfig = getApiConfig();
export const apiEnvironment = getEnvironment();

// Client-side configuration (for client apps)
// SOLUTION 1: Create apiUrls dynamically to ensure consistent base URL
// This ensures NEXT_PUBLIC_API_URL is read correctly in browser context
let _apiUrls: ApiUrls | null = null;

export const getApiUrls = (): ApiUrls => {
  // Recreate if needed to ensure we have latest env vars
  // This is important for browser context where env vars might not be available at module load time
  if (!_apiUrls || typeof window !== 'undefined') {
    _apiUrls = createApiUrls();
    console.log('🔍 API URLs created/refreshed, base URL:', _apiUrls.base);
  }
  return _apiUrls;
};

// Export apiUrls for backward compatibility (will be created on first access)
export const apiUrls = new Proxy({} as ApiUrls, {
  get(target, prop) {
    return getApiUrls()[prop as keyof ApiUrls];
  }
});

// Environment helpers
export const getCurrentEnvironment = (): Environment => getEnvironment();
export const isLocal = (): boolean => getEnvironment() === 'local';
export const isDevelopment = (): boolean => getEnvironment() === 'development';
export const isProduction = (): boolean => getEnvironment() === 'production';

// API base URL helpers
export const getApiBaseUrl = (): string => getApiBaseUrlInternal();

// Helper function to build custom API endpoints
export const buildApiUrl = (endpoint: string): string => {
  const base = getApiBaseUrl();
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint.slice(1) : endpoint;
  return `${base}/${cleanEndpoint}`;
};

// Get the current API base URL (for swagger docs)
export const getApiUrl = (): string => getApiBaseUrl();

// Export API_BASE_URL for direct use in API clients
export const API_BASE_URL = getApiBaseUrl();

// Legacy exports for backward compatibility
export const getApiDatabaseUrl = () => apiConfig.database.url;
export const getApiJwtSecret = () => apiConfig.auth.jwtSecret;
export const getApiCorsOrigins = () => apiConfig.cors.origins;

