import { z } from 'zod';
import type { PlanLimits } from '@rentalshop/constants';
import { normalizeOutletLinks, OUTLET_LINK_TYPES } from './outlet-links';
import { 
  ORDER_STATUS,
  ORDER_TYPE,
  USER_ROLE,
  PAYMENT_STATUS,
  PAYMENT_METHOD,
  SUBSCRIPTION_STATUS
} from '@rentalshop/constants';

// ============================================================================
// VALIDATION SCHEMAS (CLIENT-SAFE)
// ============================================================================
// These schemas are safe for client-side use (no server-only dependencies)
// They only use Zod for validation, no NextResponse, prisma, or Node.js modules

// Auth validation schemas
export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const registerSchema = z.object({
  // Required fields: email, password, name (or firstName+lastName), businessName (for merchant)
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  
  // Name: Support both formats - either 'name' or 'firstName' (lastName is optional)
  name: z.string().min(1, 'Name is required').optional(),
  firstName: z.string().min(1, 'First name is required').optional(),
  lastName: z.string().optional(), // Allow empty string or undefined
  
  // For merchant registration - businessName is required if registering as merchant
  businessName: z.string().optional(),
  
  // Store info: phone required for merchant/outlet registration
  phone: z.string().min(1, 'Phone number is required'),
  role: z.enum([
    USER_ROLE.ADMIN,
    USER_ROLE.MERCHANT,
    USER_ROLE.OUTLET_ADMIN,
    USER_ROLE.OUTLET_STAFF,
    // Legacy roles for backward compatibility
    'CLIENT',
    'SHOP_OWNER'
  ] as [string, ...string[]]).optional(),
  // Optional tenant key (domain-like identifier) for future multi-tenant routing
  tenantKey: z.string().min(1).max(50).regex(/^[a-z0-9\-]+$/i, 'Tenant key must be alphanumeric').optional(),
  // Optional referral code (tenantKey of referring merchant)
  referralCode: z.string().min(1).optional(),
  // Business configuration (optional - defaults will be used)
  businessType: z.enum(['CLOTHING', 'VEHICLE', 'EQUIPMENT', 'GENERAL']).optional(),
  // Niche tags (multi-select). Prefer these over businessType when present.
  businessTags: z
    .array(
      z.enum([
        'AO_DAI',
        'COSTUME',
        'WEDDING_DRESS',
        'EQUIPMENT',
        'VEHICLE',
        'FILM_EQUIPMENT',
        'OTHER',
      ])
    )
    .max(10)
    .optional(),
  pricingType: z.enum(['FIXED', 'HOURLY', 'DAILY']).optional(),
  // Store address: optional — merchant/outlet can update later
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().min(2, 'Please select a valid country').optional(),
  // Sign-up UI language (en, vi, ja, zh-TW…): onboarding seed copy (en* → en, else vi) and shop currency (#1143)
  locale: z.string().trim().max(20).optional(),
  // #1539 shop language picked on the form (emails, seed copy); wins over `locale`
  language: z.enum(['vi', 'en', 'ja']).optional(),
  // #1539 shop currency picked on the form; unset → from `language`, else #1143
  currency: z.enum(['VND', 'USD']).optional(),
  // For outlet staff registration
  merchantCode: z.string().optional(),
  outletCode: z.string().optional(),
}).refine((data) => {
  // Either 'name' or 'firstName' must be provided (lastName is optional)
  // lastName can be empty string or undefined
  const hasName = data.name && data.name.trim().length > 0;
  const hasFirstName = data.firstName && data.firstName.trim().length > 0;
  return hasName || hasFirstName;
}, {
  message: "Either 'name' or 'firstName' must be provided"
}).refine((data) => {
  // For MERCHANT registration, businessName is required
  if (data.role === 'MERCHANT' || data.businessName) {
    return !!data.businessName && data.businessName.trim().length > 0;
  }
  return true;
}, {
  message: "Business name is required for merchant registration"
});

/** Merchant đăng ký bằng Google ID token (email đã được Google xác minh) */
export const merchantGoogleRegisterSchema = z.object({
  idToken: z.string().min(20, 'Invalid Google credential'),
  businessName: z.string().min(2, 'Business name is required'),
  phone: z.string().min(8, 'Phone is required'),
  businessType: z.enum(['CLOTHING', 'VEHICLE', 'EQUIPMENT', 'GENERAL']).optional(),
  businessTags: z
    .array(
      z.enum([
        'AO_DAI',
        'COSTUME',
        'WEDDING_DRESS',
        'EQUIPMENT',
        'VEHICLE',
        'FILM_EQUIPMENT',
        'OTHER',
      ])
    )
    .max(10)
    .optional(),
  pricingType: z.enum(['FIXED', 'HOURLY', 'DAILY']).optional(),
  address: z.string().optional(),
  tenantKey: z
    .string()
    .min(1)
    .max(50)
    .regex(/^[a-z0-9\-]+$/i, 'Tenant key must be alphanumeric')
    .optional(),
  referralCode: z.string().min(1).optional(),
  country: z.string().min(2, 'Please select a valid country').optional(),
  // Sign-up UI language, as in registerSchema (#1143)
  locale: z.string().trim().max(20).optional(),
  // #1539 as in registerSchema
  language: z.enum(['vi', 'en', 'ja']).optional(),
  currency: z.enum(['VND', 'USD']).optional(),
});

export const loginGoogleSchema = z.object({
  idToken: z.string().min(20, 'Invalid Google credential'),
});

/** Public catalog of niche business tags for signup UIs */
export const businessTagCatalogQuerySchema = z.object({}).optional();

// Product validation schemas (aligned with API routes and DB types)
const outletStockItemSchema = z.object({
  outletId: z.coerce.number().int().positive('Outlet is required'),
  stock: z.number().int().min(0, 'Stock must be non-negative'),
  // #1341 "Hiện ở chi nhánh" on create; absent = listed. PUT ignores it (PUT /api/products/listing ticks).
  isListed: z.boolean().optional(),
});

// #1305 one variant (loại) of a new main product, or of "add variants". Stock is per branch like a product.
export const productVariantInputSchema = z.object({
  variantName: z.string(), // checked by checkVariantNames (not blank, <= 40, no duplicate): its own error codes
  barcode: z.string().optional(),
  ownPrice: z.boolean().optional(),
  rentPrice: z.number().nonnegative().optional(),
  salePrice: z.number().nonnegative().optional(),
  outletStock: z.array(outletStockItemSchema).optional(),
});

// Base product schema (without refine) - used for both create and update
const productBaseSchema = z.object({
  name: z.string().min(1, 'Product name is required'),
  description: z.string().optional(),
  barcode: z.string().optional(),
  rentPrice: z.number().nonnegative('Rent price must be non-negative'),
  salePrice: z.number().nonnegative('Sale price must be non-negative').optional(),
  costPrice: z.number().nonnegative('Cost price must be non-negative').optional(),
  deposit: z.number().nonnegative('Deposit must be non-negative').default(0),
  categoryId: z.coerce.number().int().positive().optional(), // Optional - will use default category if not provided
  totalStock: z.coerce.number().int().min(0, 'Total stock must be non-negative').optional(), // Optional - will be calculated from outletStock if not provided
  images: z.array(z.string().url('Invalid image URL')).optional(),
  // Support both outletStock (mobile app) and outletStocks (web app) for backward compatibility
  outletStock: z.array(outletStockItemSchema).optional(), // Mobile app uses this field name
  outletStocks: z.array(outletStockItemSchema).optional(), // Web app uses this field name (legacy)
  // Optional pricing configuration (default FIXED if null or undefined)
  pricingType: z.enum(['FIXED', 'HOURLY', 'DAILY', 'BLOCK']).nullable().default('FIXED'), // Default to FIXED
  durationConfig: z.string().nullable().optional(), // JSON string: { minDuration, maxDuration, defaultDuration } - required for HOURLY/DAILY
  // Multiple pricing options (Phase 1: FIXED + DAILY only; BLOCK/HOURLY blocked here)
  pricingOptions: z.array(z.object({
    id: z.coerce.number().int().positive().optional(),
    type: z.enum(['FIXED', 'DAILY', 'BLOCK']),
    price: z.number().nonnegative('Option price must be non-negative'), // #951: 0đ is a price; BLOCK: day-1 price
    unit: z.enum(['DAY', 'HOUR']).nullable().optional(),
    blockSize: z.number().int().positive().nullable().optional(),
    // #1189 day-block table. Shape only here; a client with pricingSchemaVersion 2 is checked by `blockOptionsIssue`
    blockTiers: z.array(z.number().nonnegative()).max(31).nullable().optional(),
    blockStartDay: z.number().int().min(1).max(31).nullable().optional(),
    blockExtraMode: z.enum(['EXTRA_PER_DAY', 'HOLD_LAST']).nullable().optional(),
    blockExtraPrice: z.number().nonnegative().nullable().optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  })).optional(),
  // #1189: 2 = the client knows BLOCK options and may save them; absent = an old client (BLOCK is kept, not edited)
  // multipart forms send the number as text
  pricingSchemaVersion: z.preprocess((v) => (v === '2' ? 2 : v), z.literal(2)).optional(),
  durationLimits: z.object({
    min: z.number().int().min(1).optional(),
    max: z.number().int().min(1).optional(),
    unit: z.enum(['hour', 'day', 'week', 'month']).optional(),
  }).optional(),
  isActive: z.boolean().default(true),
  merchantId: z.coerce.number().int().positive().optional(), // Optional - required for ADMIN users, auto-assigned for others
  // #1305 present on create = a main product with these variants (the name is the main name). Old apps never send it.
  variants: z.array(productVariantInputSchema).max(50).optional(),
  // #1305 "Giá riêng" of one variant (PUT on a variant); ignored on a plain product
  ownPrice: z.boolean().optional(),
});

// Product create schema with refine validation
export const productCreateSchema = productBaseSchema.refine((data) => {
  // If pricingType is HOURLY or DAILY, durationConfig is required
  if (data.pricingType === 'HOURLY' || data.pricingType === 'DAILY') {
    if (!data.durationConfig) {
      return false;
    }
    // Validate durationConfig JSON structure
    try {
      const config = JSON.parse(data.durationConfig);
      if (!config.minDuration || !config.maxDuration || !config.defaultDuration) {
        return false;
      }
      if (config.minDuration > config.maxDuration) {
        return false;
      }
      if (config.defaultDuration < config.minDuration || config.defaultDuration > config.maxDuration) {
        return false;
      }
    } catch (e) {
      return false;
    }
  }
  return true;
}, {
  message: 'Duration configuration is required and must be valid JSON for HOURLY and DAILY pricing types',
  path: ['durationConfig']
});

// Product update schema (uses base schema without refine, so .partial() works)
export const productUpdateSchema = productBaseSchema.partial().extend({
  id: z.coerce.number().int().positive('Product ID is required'),
});

export const productsQuerySchema = z.object({
  outletId: z.coerce.number().int().positive().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  // #1536 several categories, ids separated by commas ("3,7"); read with parseIdList, junk ids are dropped
  categoryIds: z.string().optional(),
  search: z.string().optional(),
  q: z.string().optional(), // Support 'q' parameter for search (alias for 'search')
  merchantId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).optional(), // Support page-based pagination
  isActive: z.coerce.boolean().optional(),
  available: z.coerce.boolean().optional(),
  // #1341 only the products listed at one branch; read with parseListedParam ("false" must not turn it on)
  listed: z.string().optional(),
  // #1305 "1" / "true": one row per main product (its first loại) with `group.variants`; absent = every loại is a product
  grouped: z.string().optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sortBy: z.enum(['name', 'createdAt', 'rentPrice']).default('name'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

export const rentalSchema = z.object({
  startDate: z.string().datetime('Invalid start date'),
  endDate: z.string().datetime('Invalid end date'),
  productId: z.coerce.number().int().positive('Product is required'),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;
export type ProductsQuery = z.infer<typeof productsQuerySchema>;
export type RentalInput = z.infer<typeof rentalSchema>;

// Customer validation schemas
export const customerCreateSchema = z.object({
  firstName: z.string().min(1, 'First name is required'),
  lastName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email('Invalid email address').optional().or(z.literal('')),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().optional(),
  dateOfBirth: z.string().optional(),
  idNumber: z.string().optional(),
  idType: z.enum(['passport', 'drivers_license', 'national_id', 'other']).optional(),
  notes: z.string().optional(),
  isActive: z.boolean().default(true),
});

export const customerUpdateSchema = customerCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
  idType: z.enum(['passport', 'drivers_license', 'national_id', 'other']).optional(),
});
// ✅ NO id field - id comes from URL params, not body

export const customersQuerySchema = z.object({
  search: z.string().optional(),
  q: z.string().optional(), // Support 'q' parameter for search (alias for 'search')
  phone: z.string().optional(),
  email: z.string().optional(),
  merchantId: z.coerce.number().int().positive().optional(),
  outletId: z.coerce.number().int().positive().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).optional(), // Support page-based pagination
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sortBy: z.enum(['firstName', 'lastName', 'phone', 'email', 'createdAt']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

// Order validation schemas
const orderStatusEnum = z.enum([
  ORDER_STATUS.RESERVED,
  ORDER_STATUS.PICKUPED,
  ORDER_STATUS.RETURNED,
  ORDER_STATUS.COMPLETED,
  ORDER_STATUS.CANCELLED,
] as [string, ...string[]]);

const orderTypeEnum = z.enum([
  ORDER_TYPE.RENT,
  ORDER_TYPE.SALE,
] as [string, ...string[]]);

export const ordersQuerySchema = z.object({
  outletId: z.coerce.number().int().positive().optional(),
  customerId: z.coerce.number().int().positive().optional(),
  status: orderStatusEnum.optional(),
  orderType: orderTypeEnum.optional(),
  startDate: z.string().refine((val) => !isNaN(Date.parse(val)), { message: 'Invalid date' }).optional(),
  endDate: z.string().refine((val) => !isNaN(Date.parse(val)), { message: 'Invalid date' }).optional(),
  // Snapshot drill-down: new = createdAt, pickup = pickedUpAt, return = returnedAt, cancelled = updatedAt.
  // Planned ranges (#389): pickupPlanAt / returnPlanAt, startDate/endDate as Vietnam day keys.
  // pickupDay (#1472): planned OR actual pickup day (the web "Ngày giao").
  dateField: z.enum(['createdAt', 'pickedUpAt', 'returnedAt', 'updatedAt', 'pickupPlanAt', 'returnPlanAt', 'pickupDay']).optional(),
  search: z.string().optional(),
  q: z.string().optional(), // Support 'q' parameter for search (alias for 'search')
  merchantId: z.coerce.number().int().positive().optional(),
  productId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).optional(), // Support page-based pagination
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  // nearestTask (#389): late tasks first, then the nearest planned pickup/return, closed orders last; ignores sortOrder
  sortBy: z.enum(['createdAt', 'orderNumber', 'status', 'totalAmount', 'pickupPlanAt', 'returnPlanAt', 'nearestTask']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  // #1744 chip "Đã nhận đồ": true = items received, money not settled yet; false = not received
  itemsReceived: z.enum(['true', 'false']).optional(),
  // #1751 tag "Đã soạn đồ": true = marked prepared (clients add status=RESERVED: the flag stays after the hand-over)
  isReadyToDeliver: z.enum(['true', 'false']).optional(),
});

const orderItemSchema = z.object({
  productId: z.coerce.number().int().positive('Product is required'),
  quantity: z.number().int().min(1, 'Quantity must be at least 1'),
  unitPrice: z.number().nonnegative('Unit price must be non-negative'),
  totalPrice: z.number().nonnegative('Total price must be non-negative').optional(), // Optional, can be calculated
  deposit: z.number().nonnegative('Deposit must be non-negative').optional(), // Optional, deposit per unit
  notes: z.string().optional(), // Optional notes for this item
  rentDays: z.number().int().min(1).optional(), // For rental orders
  pricingType: z.enum(['FIXED', 'HOURLY', 'DAILY', 'BLOCK']).nullable().optional(),
  // #1189: true = the staff typed this line price by hand; the server keeps it for a client that knows BLOCK
  priceOverridden: z.boolean().optional(),
  // nullish: Swift JSONEncoder sends null for Optional.none (not omitted keys)
  pricingOptionId: z.coerce.number().int().positive().nullish(), // Selected pricing option (multi-option products)
});

const baseOrderSchema = z.object({
  orderType: orderTypeEnum,
  outletId: z.coerce.number().int().positive('Outlet is required'),
  customerId: z.coerce.number().int().positive().optional(),
  orderItems: z.array(orderItemSchema).min(1, 'At least one order item is required'),
  pickupPlanAt: z.string().datetime().optional(),
  returnPlanAt: z.string().datetime().optional(),
  totalAmount: z.number().nonnegative('Total amount must be non-negative'),
  depositAmount: z.number().nonnegative('Deposit amount must be non-negative').default(0),
  securityDeposit: z.number().nonnegative('Security deposit must be non-negative').optional(),
  damageFee: z.number().nonnegative('Damage fee must be non-negative').optional(),
  lateFee: z.number().nonnegative('Late fee must be non-negative').optional(),
  discountType: z.string().optional(),
  discountValue: z.number().nonnegative('Discount value must be non-negative').optional(),
  discountAmount: z.number().nonnegative('Discount amount must be non-negative').optional(),
  isReadyToDeliver: z.boolean().optional(),
  collateralType: z.string().optional(),
  collateralDetails: z.string().optional(),
  notes: z.string().optional(),
  notesImages: z.array(z.string().url()).optional().nullable(), // Array of image URLs for notes
  pickupNotes: z.string().optional(),
  pickupNotesImages: z.array(z.string().url()).optional().nullable(), // Array of image URLs for pickup notes
  returnNotes: z.string().optional(),
  returnNotesImages: z.array(z.string().url()).optional().nullable(), // Array of image URLs for return notes
  damageNotes: z.string().optional(),
  damageNotesImages: z.array(z.string().url()).optional().nullable(), // Array of image URLs for damage notes
  loyaltyRedeem: z.object({
    points: z.number().int().positive('Redeem points must be positive'),
  }).optional(),
  // Rental duration fields (sent by mobile for DAILY/HOURLY products)
  rentalDuration: z.number().int().min(1).optional(),
  rentalDurationUnit: z.enum(['day', 'hour']).optional(),
});

export const orderCreateSchema = baseOrderSchema.extend({
  // #1124 confirming an online booking request: the request becomes CONFIRMED in the create transaction.
  // Create only (installed apps never send it); not part of orderUpdateSchema.
  bookingRequestId: z.coerce.number().int().positive().optional(),
});
export const orderUpdateSchema = baseOrderSchema.partial();
// ✅ NO id field - id comes from query params, not body

export type OrdersQuery = z.infer<typeof ordersQuerySchema>;
export type OrderCreateInput = z.infer<typeof orderCreateSchema>;
export type OrderUpdatePayload = z.infer<typeof orderUpdateSchema>;

// User validation schemas
const userRoleEnum = z.enum([
  USER_ROLE.ADMIN,
  USER_ROLE.OPS,
  USER_ROLE.ARTICLE,
  USER_ROLE.MERCHANT,
  USER_ROLE.OUTLET_ADMIN,
  USER_ROLE.OUTLET_STAFF,
  USER_ROLE.OUTLET_INVENTORY,
] as [string, ...string[]]);

const usersIsActiveFilterSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === '' || value === 'all') {
    return undefined;
  }
  if (value === true || value === 'true' || value === 'active' || value === 1 || value === '1') {
    return true;
  }
  if (value === false || value === 'false' || value === 'inactive' || value === 0 || value === '0') {
    return false;
  }
  return value;
}, z.boolean().optional());

const usersRolesFilterSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const raw = Array.isArray(value) ? value.join(',') : String(value);
  const roles = raw
    .split(',')
    .map((role) => role.trim())
    .filter(Boolean);
  return roles.length > 0 ? roles : undefined;
}, z.array(userRoleEnum).optional());

export const usersQuerySchema = z.object({
  merchantId: z.coerce.number().int().positive().optional(),
  outletId: z.coerce.number().int().positive().optional(),
  role: userRoleEnum.optional(),
  /** Comma-separated roles, e.g. `OPS,ARTICLE` — takes priority over single `role` when set */
  roles: usersRolesFilterSchema,
  search: z.string().optional(),
  q: z.string().optional(), // Support 'q' parameter for search (alias for 'search')
  status: z.enum(['active', 'inactive', 'all']).optional(),
  isActive: usersIsActiveFilterSchema,
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  page: z.coerce.number().int().min(1).optional(), // Support page-based pagination
  sortBy: z.enum(['email', 'name', 'role', 'createdAt']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

/** When undefined, user list includes both active and disabled (non-deleted) accounts. */
export function resolveUsersIsActiveFilter(query: {
  isActive?: boolean;
  status?: string;
}): boolean | undefined {
  if (typeof query.isActive === 'boolean') {
    return query.isActive;
  }
  const status = query.status?.toLowerCase();
  if (status === 'active') return true;
  if (status === 'inactive') return false;
  return undefined;
}

export const userCreateSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  // Name: Support both formats - either 'name' or 'firstName' (lastName is optional)
  name: z.string().min(1, 'Name is required').optional(),
  firstName: z.string().min(1, 'First name is required').optional(),
  lastName: z.string().optional(), // Allow empty string or undefined
  phone: z.string().optional(),
  role: userRoleEnum,
  merchantId: z.coerce.number().int().positive().optional(),
  outletId: z.coerce.number().int().positive().optional(),
}).refine((data) => {
  // Either 'name' or 'firstName' must be provided (lastName is optional)
  // lastName can be empty string or undefined
  const hasName = data.name && data.name.trim().length > 0;
  const hasFirstName = data.firstName && data.firstName.trim().length > 0;
  return hasName || hasFirstName;
}, {
  message: "Either 'name' or 'firstName' must be provided"
});

export const userUpdateSchema = z.object({
  // ✅ NO id field - id comes from URL params, not body
  email: z.string().email('Invalid email address').optional(),
  password: z.string().min(6, 'Password must be at least 6 characters').optional(),
  // Name: Support both formats - either 'name' or 'firstName' (lastName is optional)
  name: z.string().min(1, 'Name is required').optional(),
  firstName: z.string().min(1, 'First name is required').optional(),
  lastName: z.string().optional(), // Allow empty string or undefined
  phone: z.string().optional(),
  role: userRoleEnum.optional(),
  isActive: z.boolean().optional(),
  emailVerified: z.boolean().optional(),
  merchantId: z.coerce.number().int().positive().optional(),
  outletId: z.coerce.number().int().positive().optional(),
}).refine((data) => {
  // Either 'name' or 'firstName' must be provided if name fields are present
  // If neither is provided, that's okay (update is partial)
  if (data.name || data.firstName) {
    const hasName = data.name && data.name.trim().length > 0;
    const hasFirstName = data.firstName && data.firstName.trim().length > 0;
    return hasName || hasFirstName;
  }
  return true; // No name fields provided, which is fine for partial updates
}, {
  message: "Either 'name' or 'firstName' must be provided if updating name"
});

export type UsersQuery = z.infer<typeof usersQuerySchema>;
export type UserCreateInput = z.infer<typeof userCreateSchema>;
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

// Outlet validation schemas
export const outletsQuerySchema = z.object({
  merchantId: z.coerce.number().int().positive().optional(),
  isActive: z.union([z.string(), z.boolean()]).transform((v) => {
    if (typeof v === 'boolean') return v;
    if (v === undefined) return undefined;
    if (v === 'all') return 'all';
    return v === 'true';
  }).optional(),
  q: z.string().optional(), // Search by outlet name (primary)
  search: z.string().optional(), // Alias for q (backward compatibility)
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).optional(),
});

export const categoriesQuerySchema = z.object({
  merchantId: z.coerce.number().int().positive().optional(),
  search: z.string().optional(),
  isActive: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// Printed at the bottom of RENT receipts (#347). Blank clears it (stored as null).
const outletPrintNoteSchema = z
  .string()
  .max(500, 'Print note must be at most 500 characters')
  .transform((value) => (value.trim() === '' ? null : value))
  .optional();

// #1643: links of a branch. Present = replaces the whole list (normalised, repeats dropped, at most 6); `[]` clears;
// absent = unchanged, which is what installed apps send.
const outletLinksSchema = z
  .array(z.object({ type: z.enum(OUTLET_LINK_TYPES), url: z.string(), label: z.string().optional() }))
  .optional()
  .transform((list, ctx) => {
    if (list === undefined) return undefined;
    const result = normalizeOutletLinks(list);
    if (!result.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: result.error === 'tooMany' ? 'OUTLET_LINKS_TOO_MANY' : `OUTLET_LINK_${(result.reason ?? 'invalid').toUpperCase()}`,
        path: result.index === undefined ? [] : [result.index, 'url'],
      });
      return z.NEVER;
    }
    return result.links;
  });

export const outletCreateSchema = z.object({
  name: z.string().min(1, 'Outlet name is required'),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().optional(),
  phone: z.string().optional(),
  description: z.string().optional(),
  printNote: outletPrintNoteSchema,
  links: outletLinksSchema,
  // Print the default bank account + VietQR on this outlet's bills (#628). Omitted = unchanged.
  printBankQr: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'CLOSED', 'SUSPENDED']).default('ACTIVE'),
  // merchantId is optional - will be set from userScope or request body for ADMIN
  merchantId: z.coerce.number().int().positive().optional(),
});

export const outletUpdateSchema = z.object({
  // ✅ NO id field - id comes from query params, not body
  name: z.string().min(1, 'Outlet name is required').optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().optional(),
  description: z.string().optional(),
  printNote: outletPrintNoteSchema,
  links: outletLinksSchema,
  // Print the default bank account + VietQR on this outlet's bills (#628). Omitted = unchanged.
  printBankQr: z.boolean().optional(),
  // #1124 this outlet takes online booking requests (when the shop turned booking on). Omitted = unchanged.
  acceptsOnlineBooking: z.boolean().optional(),
  isActive: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'CLOSED', 'SUSPENDED']).optional(),
});

export type OutletsQuery = z.infer<typeof outletsQuerySchema>;
export type OutletCreateInput = z.infer<typeof outletCreateSchema>;
export type OutletUpdateInput = z.infer<typeof outletUpdateSchema>;

// Plan validation schemas
export const planCreateSchema = z.object({
  name: z.string().min(1, 'Plan name is required'),
  description: z.string().optional(),
  price: z.number().nonnegative('Price must be non-negative'),
  billingCycle: z.enum(['monthly', 'yearly']),
  limits: z.record(z.any()).optional(),
  features: z.array(z.string()).optional(),
  isActive: z.boolean().default(true),
});

export const planUpdateSchema = planCreateSchema.partial();

export const plansQuerySchema = z.object({
  search: z.string().optional(),
  isActive: z.coerce.boolean().optional(),
  billingCycle: z.enum(['monthly', 'yearly']).optional(),
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sortBy: z.enum(['name', 'price', 'createdAt']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type PlanCreateInput = z.infer<typeof planCreateSchema>;
export type PlanUpdateInput = z.infer<typeof planUpdateSchema>;
export type PlansQuery = z.infer<typeof plansQuerySchema>;

// Plan limit addon schemas
export const planLimitAddonCreateSchema = z.object({
  merchantId: z.coerce.number().int().positive('Merchant ID is required'),
  outlets: z.coerce.number().int().min(0).default(0),
  users: z.coerce.number().int().min(0).default(0),
  products: z.coerce.number().int().min(0).default(0),
  customers: z.coerce.number().int().min(0).default(0),
  orders: z.coerce.number().int().min(0).default(0),
  notes: z.string().optional().nullable(),
  isActive: z.boolean().default(true),
});

export const planLimitAddonUpdateSchema = z.object({
  id: z.coerce.number().int().positive('Addon ID is required'),
  outlets: z.coerce.number().int().min(0).optional(),
  users: z.coerce.number().int().min(0).optional(),
  products: z.coerce.number().int().min(0).optional(),
  customers: z.coerce.number().int().min(0).optional(),
  orders: z.coerce.number().int().min(0).optional(),
  notes: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
});

export const planLimitAddonsQuerySchema = z.object({
  merchantId: z.coerce.number().int().positive().optional(),
  search: z.string().optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sortBy: z.enum(['id', 'createdAt', 'updatedAt']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

// Plan variant schemas
export const planVariantCreateSchema = z.object({
  planId: z.string().min(1, 'Plan ID is required'),
  name: z.string().min(1, 'Variant name is required'),
  description: z.string().optional(),
  price: z.number().nonnegative('Price must be non-negative'),
  billingCycle: z.enum(['monthly', 'yearly']),
  limits: z.record(z.any()).optional(),
  features: z.array(z.string()).optional(),
  isActive: z.boolean().default(true),
});

export const planVariantUpdateSchema = planVariantCreateSchema.partial().extend({
  id: z.coerce.number().int().positive('Variant ID is required'),
});

export const planVariantsQuerySchema = z.object({
  planId: z.string().optional(),
  search: z.string().optional(),
  isActive: z.coerce.boolean().optional(),
  billingCycle: z.enum(['monthly', 'yearly']).optional(),
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sortBy: z.enum(['name', 'price', 'createdAt']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type PlanVariantCreateInput = z.infer<typeof planVariantCreateSchema>;
export type PlanVariantUpdateInput = z.infer<typeof planVariantUpdateSchema>;
export type PlanVariantsQuery = z.infer<typeof planVariantsQuerySchema>;
export type PlanLimitAddonCreateInput = z.infer<typeof planLimitAddonCreateSchema>;
export type PlanLimitAddonUpdateInput = z.infer<typeof planLimitAddonUpdateSchema>;
export type PlanLimitAddonsQuery = z.infer<typeof planLimitAddonsQuerySchema>;

// Subscription schemas
export const subscriptionCreateSchema = z.object({
  merchantId: z.coerce.number().int().positive('Merchant is required'),
  planId: z.string().min(1, 'Plan is required'),
  planVariantId: z.string().optional(),
  billingCycle: z.enum(['monthly', 'yearly']),
  status: z.enum([
    SUBSCRIPTION_STATUS.TRIAL,
    SUBSCRIPTION_STATUS.ACTIVE,
    SUBSCRIPTION_STATUS.CANCELLED,
    SUBSCRIPTION_STATUS.EXPIRED,
    SUBSCRIPTION_STATUS.PAST_DUE,
    SUBSCRIPTION_STATUS.PAUSED,
  ] as [string, ...string[]]).optional(),
});

export const subscriptionUpdateSchema = subscriptionCreateSchema.partial().extend({
  id: z.coerce.number().int().positive('Subscription ID is required'),
});

export const subscriptionsQuerySchema = z.object({
  merchantId: z.coerce.number().int().positive().optional(),
  status: z.enum(['trial', 'active', 'cancelled', 'expired', 'past_due', 'paused']).optional(),
  planId: z.string().optional(),
  planVariantId: z.string().optional(),
  search: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(3000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sortBy: z.enum(['createdAt', 'currentPeriodEnd', 'amount', 'status']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type SubscriptionCreateInput = z.infer<typeof subscriptionCreateSchema>;
export type SubscriptionUpdateInput = z.infer<typeof subscriptionUpdateSchema>;
export type SubscriptionsQuery = z.infer<typeof subscriptionsQuerySchema>;

// ============================================================================
// PLAN LIMITS TYPES (CLIENT-SAFE)
// ============================================================================
// These types are safe for client-side use (no server-only dependencies)
// They are used by both client and server code

export interface PlanLimitsValidationResult {
  isValid: boolean;
  error?: string;
  currentCount: number;
  limit: number;
  entityType: 'outlets' | 'users' | 'products' | 'customers' | 'orders';
}

export interface PlanLimitsInfo {
  planLimits: PlanLimits; // Total limits (plan + addon)
  basePlanLimits?: PlanLimits; // Original plan limits (for reference)
  addonLimits?: PlanLimits; // Addon limits (for transparency)
  platform: 'mobile' | 'mobile+web';
  currentCounts: {
    outlets: number;
    users: number;
    products: number;
    customers: number;
    orders: number;
  };
  isUnlimited: {
    outlets: boolean;
    users: boolean;
    products: boolean;
    customers: boolean;
    orders: boolean;
  };
  platformAccess: {
    mobile: boolean;
    web: boolean;
    productPublicCheck: boolean;
  };
}

// ============================================================================
// LOYALTY VALIDATION SCHEMAS
// ============================================================================

export const loyaltyProgramSchema = z.object({
  name: z.string().min(1),
  isActive: z.boolean().optional(),
  rentEarnEnabled: z.boolean().optional(),
  rentEarnRate: z.number().int().positive().optional(),
  rentEarnPerAmount: z.number().positive().optional(),
  saleEarnEnabled: z.boolean().optional(),
  saleEarnRate: z.number().int().positive().optional(),
  saleEarnPerAmount: z.number().positive().optional(),
  pointValue: z.number().positive().optional(),
  minRedeemPoints: z.number().int().min(1).optional(),
  maxRedeemPercent: z.number().min(1).max(100).optional(),
  redeemOnRent: z.boolean().optional(),
  redeemOnSale: z.boolean().optional(),
  tierMetric: z.enum(['total_spend', 'total_orders']).optional(),
  tierPeriod: z.enum(['lifetime', 'yearly']).optional(),
  tierDowngrade: z.enum(['never', 'immediate', 'grace_30d']).optional(),
  pointsExpiryMode: z.enum(['never', 'per_transaction', 'yearly_reset']).optional(),
  pointsExpiryDays: z.number().int().positive().nullable().optional(),
  yearlyResetMonth: z.number().int().min(1).max(12).nullable().optional(),
  yearlyResetDay: z.number().int().min(1).max(28).nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.pointsExpiryMode === 'per_transaction' && (!data.pointsExpiryDays || data.pointsExpiryDays <= 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'pointsExpiryDays required for per_transaction mode', path: ['pointsExpiryDays'] });
  }
  if (data.pointsExpiryMode === 'yearly_reset') {
    if (!data.yearlyResetMonth) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'yearlyResetMonth required for yearly_reset mode', path: ['yearlyResetMonth'] });
    }
    if (!data.yearlyResetDay) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'yearlyResetDay required for yearly_reset mode', path: ['yearlyResetDay'] });
    }
  }
});

export const loyaltyTierCreateSchema = z.object({
  name: z.string().min(1),
  threshold: z.number().nonnegative(),
  multiplier: z.number().min(1),
  benefits: z.string().optional(),
  color: z.string().optional().nullable(),
  icon: z.string().optional().nullable(),
  sortOrder: z.number().int().nonnegative().optional(),
});

export const loyaltyTierUpdateSchema = loyaltyTierCreateSchema.partial();

export const loyaltyValidateRedeemSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  points: z.number().int().positive(),
  orderTotalAmount: z.number().nonnegative(),
  orderType: orderTypeEnum,
});

export const loyaltyCalculateEarnSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  orderType: orderTypeEnum,
  orderTotalAmount: z.number().nonnegative(),
  loyaltyDiscount: z.number().nonnegative().optional().default(0),
});

export const loyaltyAdjustSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  points: z.number().int().refine((val) => val !== 0, 'Points adjustment cannot be zero'),
  reason: z.string().min(1),
});

export const loyaltyTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.enum(['earn', 'redeem', 'adjust', 'refund', 'expire', 'tier_upgrade']).optional(),
});
