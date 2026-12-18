import { getApiMessage, getApiSuccessMessage, type ApiMessageValues } from '../api-messages';

/**
 * API Response Builder
 * Chuẩn hóa response format với error codes để client có thể translate
 */

export interface ApiResponse<T = any> {
  success: boolean;
  code?: string;           // Error/Success code for translation
  message?: string;        // Fallback message (English)
  data?: T;
  error?: any;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    hasMore?: boolean;
  };
}

/**
 * Error code to default English message mapping
 * Sử dụng khi client không support translation hoặc cần fallback
 */
const ERROR_MESSAGES: Record<string, string> = {
  // Authentication & Authorization
  'INVALID_CREDENTIALS': 'Invalid email or password',
  'ACCOUNT_DEACTIVATED': 'Account is deactivated. Please contact support.',
  'EMAIL_NOT_VERIFIED': 'Email has not been verified. Please check your email and verify your account before logging in.',
  'CURRENT_PASSWORD_REQUIRED': 'Current password is required',
  'CURRENT_PASSWORD_INCORRECT': 'Current password is incorrect',
  'PASSWORD_MIN_LENGTH': 'New password must be at least 6 characters',
  'PASSWORD_MISMATCH': 'Passwords do not match',
  'CROSS_MERCHANT_ACCESS_DENIED': 'Cannot access data from other merchants',
  'UNAUTHORIZED': 'Unauthorized',
  'SESSION_EXPIRED': 'Your session has expired. Please login again.',
  'SESSION_REPLACED': 'Your account was signed in on another device. Please login again.',
  'REFRESH_TOKEN_INVALID': 'Refresh token is invalid, expired, or revoked. Please login again.',
  'REFRESH_TOKEN_REQUIRED': 'Refresh token is required',
  'USER_NOT_FOUND_OR_INACTIVE': 'User account is inactive or not found',
  'TOKEN_INVALIDATED_PASSWORD_CHANGED': 'Your password was changed. Please login again.',
  'TOKEN_INVALIDATED_PERMISSIONS_CHANGED': 'Your permissions were changed. Please login again.',
  'USER_NOT_ASSIGNED': 'User not assigned to merchant/outlet',
  'MERCHANT_ASSOCIATION_REQUIRED': 'User must be associated with a merchant',
  'NO_MERCHANT_ACCESS': 'User does not have merchant access',
  'NO_OUTLET_ACCESS': 'User does not have outlet access',
  'MERCHANT_ACCESS_REQUIRED': 'Merchant access required',
  'DELETE_USER_OUT_OF_SCOPE': 'Cannot delete user outside your scope',
  'UPDATE_USER_OUT_OF_SCOPE': 'Cannot update user outside your scope',
  'MERCHANT_TRANSFER_ADMIN_ONLY': 'Only a system administrator can move an account to another merchant',
  'MERCHANT_OWNER_TRANSFER_NOT_SUPPORTED': 'A merchant owner account cannot be moved to another merchant',
  'OUTLET_ASSIGNMENT_REQUIRED': 'Choose an outlet that belongs to the selected merchant',
  'OUTLET_MERCHANT_MISMATCH': 'The selected outlet does not belong to the selected merchant',
  'CANNOT_TRANSFER_LAST_MERCHANT_OWNER': 'Assign another active merchant owner before changing this account',
  'DELETE_OWN_ACCOUNT_ONLY': 'You can only delete your own account',
  
  // Validation Errors
  'INVALID_QUERY': 'Invalid query parameters',
  'INVALID_PAYLOAD': 'Invalid request payload',
  'INVALID_USER_DATA': 'Invalid user data',
  'INVALID_UPDATE_DATA': 'Invalid update data',
  'BUSINESS_NAME_REQUIRED': 'Business name is required',

  // Attendance module (#907)
  'MODULE_NOT_ENABLED': 'This feature is not turned on for your shop.',
  'QR_EXPIRED': 'This QR code is no longer valid. Scan the code shown at the counter today.',
  'QR_WRONG_OUTLET': 'This QR code belongs to another branch.',
  'OUT_OF_RANGE': 'You are too far from the branch. Move closer and try again.',
  'GPS_INACCURATE': 'Your location is not accurate enough. Move near a door or window and try again.',
  'MOCK_LOCATION': 'A fake location was detected. Turn off the location spoofing app and try again.',
  'ATTENDANCE_NOT_CONFIGURED': 'Attendance is not set up for this branch yet (location or QR code missing).',
  'ATTENDANCE_LOCATION_NOT_SET': 'This branch has no attendance location yet, so the distance cannot be checked. Ask the shop owner to set it in Attendance › QR & location.',
  'SHIFT_OVERLAP': 'This shift overlaps another shift of the same employee.',
  'SHIFT_LOCKED': 'Past days and days already worked cannot be changed.',
  'SHIFT_TEMPLATE_IN_USE': 'This shift is in use. Hide it instead of deleting it.',
  'MONTH_LOCKED': 'This month is locked. Ask the shop owner to unlock it.',
  'ATTENDANCE_NOT_REQUIRED': 'This person is not set to clock in at this shop. Turn it on in Branches › Attendance first.',
  'CATEGORY_NAME_REQUIRED': 'Category name is required',
  'ROLE_NOT_AVAILABLE': 'This role cannot be assigned yet',
  'OUTLET_NAME_ADDRESS_REQUIRED': 'Outlet name and address are required',
  'USER_ID_REQUIRED': 'User ID is required',
  'CUSTOMER_ID_REQUIRED': 'Customer ID is required',
  'ORDER_ID_REQUIRED': 'Order ID is required',
  'PRODUCT_ID_REQUIRED': 'Product ID is required',
  'MERCHANT_ID_REQUIRED': 'Merchant ID is required',
  'OUTLET_ID_REQUIRED': 'Outlet ID is required',
  'OUTLET_REQUIRED': 'Choose an outlet, or set a default outlet for your shop.',
  'PLAN_ID_REQUIRED': 'Plan ID is required',
  'INVALID_AMOUNT': 'Amount must be greater than 0',
  'INVALID_CUSTOMER_ID_FORMAT': 'Invalid customer ID format',
  'INVALID_PRODUCT_ID_FORMAT': 'Invalid product ID format',
  'INVALID_ORDER_ID_FORMAT': 'Invalid order ID format',
  'INVALID_MERCHANT_ID_FORMAT': 'Invalid merchant ID format',
  'INVALID_USER_ID_FORMAT': 'Invalid user ID format',
  'INVALID_PLAN_ID_FORMAT': 'Invalid plan ID format',
  'INVALID_AUDIT_LOG_ID_FORMAT': 'Invalid audit log ID format',
  'INVALID_DATE_FORMAT': 'Invalid date format',
  'INVALID_BUSINESS_TYPE': 'Invalid business type',
  'INVALID_PRICING_TYPE': 'Invalid pricing type',
  'INVALID_PLATFORM': 'Invalid platform. Must be "ios" or "android"',
  'INVALID_END_DATE': 'End date must be in the future',
  'INVALID_INTERVAL_CONFIG': 'Invalid interval configuration',
  'INVALID_BILLING_CONFIG': 'Invalid billing configuration',
  'ADMIN_OUTLET_ID_REQUIRED': 'Admin users need to specify outlet ID for outlet updates',
  'INVALID_CATEGORY_ID': 'Invalid category ID',
  'INVALID_SUBSCRIPTION_ID': 'Invalid subscription ID',
  'SUBSCRIPTION_CANNOT_RESUME': 'Cannot resume subscription. Only cancelled or paused subscriptions can be resumed.',
  'INVALID_TENANT_KEY': 'Invalid tenant key format. Only alphanumeric characters and hyphens are allowed.',
  'TENANT_KEY_ALREADY_EXISTS': 'This tenant key is already taken. Please choose a different one.',
  'INVALID_TIMEZONE': 'Unknown time zone. Pick a zone from the list (for example Asia/Ho_Chi_Minh).',
  
  // Not Found Errors
  'USER_NOT_FOUND': 'User not found',
  'MERCHANT_NOT_FOUND': 'Merchant not found',
  'OUTLET_NOT_FOUND': 'Outlet not found',
  'PRODUCT_NOT_FOUND': 'Product not found',
  'PRODUCT_HAS_OPEN_ORDERS': 'This product is on an order that is reserved or being rented. Finish or cancel those orders before deleting it.',
  'PRODUCT_HAS_NO_IMAGES': 'Add at least one product photo before syncing image search',
  'ORDER_NOT_FOUND': 'Order not found',
  'INVALID_ORDER_STATUS': 'This status change is not allowed for this order.',
  'ORDER_SCHEDULE_CONFLICT': 'This shop does not allow overlapping rentals. Change the dates, lower the quantity, or remove items that are fully booked.',
  'CUSTOMER_NOT_FOUND': 'Customer not found',
  'CATEGORY_NOT_FOUND': 'Category not found',
  'PLAN_NOT_FOUND': 'Plan not found',
  'SUBSCRIPTION_NOT_FOUND': 'Subscription not found',
  'PAYMENT_NOT_FOUND': 'Payment not found',
  'AUDIT_LOG_NOT_FOUND': 'Audit log not found',
  'NO_OUTLETS_FOUND': 'No outlets found for merchant',
  'NO_SUBSCRIPTION_FOUND': 'No subscription found for this merchant',
  'NO_DATA_AVAILABLE': 'No data available - user not assigned to merchant/outlet',
  
  // Conflict Errors
  'EMAIL_EXISTS': 'Email address is already registered',
  'PHONE_EXISTS': 'Phone number is already registered',
  'BUSINESS_NAME_EXISTS': 'Business name already exists',
  'CUSTOMER_DUPLICATE': 'A customer with this email or phone already exists',
  'MERCHANT_DUPLICATE': 'A merchant with this email or phone already exists. Please use a different email or phone number.',
  'OUTLET_NAME_EXISTS': 'An outlet with this name already exists for this merchant',
  'CATEGORY_NAME_EXISTS': 'Category with this name already exists',
  'PRODUCT_NAME_EXISTS': 'A product with this name already exists. Please choose a different name.',
  'STOCK_BELOW_RENTED': 'Stock cannot be lower than the number of units currently rented out.',
  // #1305 child products (loại)
  'PRODUCT_VARIANT_NAME_REQUIRED': 'Enter a name for the variant (40 characters at most).',
  'PRODUCT_VARIANT_NAME_DUPLICATE': 'This variant name is already used in the product.',
  'PRODUCT_VARIANT_LIMIT': 'A product has 50 variants at most.',
  // #1603 every product is shown at one open branch at least
  'PRODUCT_NEEDS_ONE_BRANCH': 'A product must be shown at one branch at least. To move it to another branch, tick the new branch and save first, then untick the old one.',
  
  // Business Rules
  'PRODUCT_NO_STOCK_ENTRY': 'Product must have at least one outlet stock entry',
  'ACCOUNT_ALREADY_DELETED': 'Account is already deleted',
  'NOTIFICATION_NOT_FOUND': 'Notification not found',
  'ORDER_PAYMENT_REQUIRED': 'Order ID, amount, and method are required',
  'SUBSCRIPTION_END_DATE_REQUIRED': 'Subscription ID, end date, and amount are required',
  'DEVICE_INFO_REQUIRED': 'Missing required fields: deviceId, pushToken, platform',
  'DEVICE_REGISTRATION_FAILED': 'Device registration failed',
  'API_KEY_NAME_REQUIRED': 'API key name is required',
  'VALID_USER_ID_REQUIRED': 'Valid user ID is required',
  
  // Plan Limits
  'PLAN_LIMIT_EXCEEDED': 'Plan limit exceeded',
  'CANNOT_DELETE_ADDON_LIMIT_EXCEEDED': 'Cannot delete addon: Current usage exceeds limits after deletion',
  'CANNOT_CREATE_ORDER_FOR_OTHER_OUTLET': 'Cannot create order for other outlet. You can only create orders for your assigned outlet.',
  'CANNOT_CREATE_ORDER_FOR_OTHER_MERCHANT': 'Cannot create order for outlet from different merchant.',
  'CANNOT_UPDATE_ORDER_FROM_OTHER_OUTLET': 'Cannot update order from other outlet. You can only update orders from your assigned outlet.',
  'CANNOT_UPDATE_ORDER_FROM_OTHER_MERCHANT': 'Cannot update order from outlet of different merchant.',
  'CANNOT_DELETE_NON_CANCELLED_ORDER': 'Only cancelled orders can be deleted. Please cancel the order first before deleting.',
  
  // Password Reset Errors
  'PASSWORD_RESET_TOKEN_INVALID': 'Password reset token is invalid',
  'PASSWORD_RESET_TOKEN_EXPIRED': 'Password reset token has expired',
  'PASSWORD_RESET_TOKEN_USED': 'Password reset token has already been used',
  
  // Email Verification Errors
  'EMAIL_VERIFICATION_FAILED': 'Email verification failed',
  'EMAIL_ALREADY_VERIFIED': 'Email has already been verified',
  'EMAIL_SEND_FAILED': 'Failed to send email',
  'TOKEN_REQUIRED': 'Token is required',
  'RATE_LIMIT_EXCEEDED': 'Too many requests. Please wait a few minutes and try again.',
  
  // System Errors
  'INTERNAL_SERVER_ERROR': 'Internal server error',
  'SERVICE_UNAVAILABLE': 'Service temporarily unavailable. Please try again later.',
  'AI_SUMMARY_UNAVAILABLE': 'AI summary is not turned on.',
  'AI_SUMMARY_FAILED': 'Could not write the summary. Please try again.',
  'AI_WEEKLY_SUMMARY_SUCCESS': 'Weekly summary retrieved successfully',
  'GATEWAY_ERROR': 'Gateway error. The server is temporarily unavailable.',
  'TIMEOUT_ERROR': 'Request timeout. Please try again.',
  'FETCH_MERCHANTS_FAILED': 'Failed to fetch merchants',
  'FETCH_OUTLETS_FAILED': 'Failed to fetch outlets',
  'FETCH_PRODUCTS_FAILED': 'Failed to fetch products',
  'FETCH_ORDERS_FAILED': 'Failed to fetch orders',
  'CREATE_CUSTOMER_FAILED': 'Failed to create customer',
  'UPDATE_USER_FAILED': 'Failed to update user',
  'DELETE_USER_FAILED': 'Failed to delete user',
  'FEATURE_NOT_IMPLEMENTED': 'This feature is not yet implemented',

  // Image search
  'NO_IMAGE_FILE': 'No image file provided',
  'IMAGE_VALIDATION_FAILED': 'Invalid or unsupported image file',
  'IMAGE_TOO_LARGE': 'Image is too large. Please choose a smaller photo.',
  'IMAGE_UPLOAD_FAILED': 'Image upload failed',
  'UPLOAD_IMAGE_FAILED': 'Image upload failed',
  'NOTES_IMAGES_UPLOAD_FAILED': 'Notes images upload failed',
  'VALIDATION_ERROR': 'Validation failed',
  'INVALID_LIMIT': 'Invalid limit parameter',
  'INVALID_MIN_SIMILARITY': 'Invalid minimum similarity parameter',
  'SEARCH_FAILED':
    "We couldn't search by image right now. Please try again in a moment, or use text search.",
  'SEARCH_TIMEOUT':
    'The image search took too long. Try a smaller photo, or try again in a few minutes.',
  

  // #1124 online booking requests
  'BOOKING_DISABLED': "This shop does not take online booking requests.",
  'BOOKING_OUTLET_UNAVAILABLE': "This branch does not take online booking requests.",
  'BOOKING_NOT_AVAILABLE': "This item is not free on one of the chosen days. Pick other days or a smaller quantity.",
  'BOOKING_RATE_LIMITED': "Too many booking requests. Please wait a while and try again, or call the shop.",
  'BOOKING_REQUEST_NOT_FOUND': "Booking request not found.",
  'BOOKING_REQUEST_CLOSED': "This booking request was already confirmed, rejected or has expired.",
  'INVALID_PHONE': "Please enter a valid phone number.",
  // #1189 day-block pricing
  'BLOCK_PRICE_MISMATCH': "The price of a day-block item does not match the price list. Reload the product and try again.",
  'PRICING_TYPE_REQUIRES_UPDATE': "This product uses day-block pricing. Please update the app to place this rental.",
  'PICKUP_DATE_IN_PAST': "Pick up a day from today onward. Orders for past days cannot be created.",
  // #1744 "Nhận đồ, trả sau" with an item missing and no note
  'RETURN_NOTE_REQUIRED': "Write what is missing to take the items back before settling.",
  'BLOCK_TABLE_INVALID': "The day-block price list is not valid. Use 1 to 31 days, prices of 0 or more, and one block price list per product.",

  // #1199 staged deposits
  'INSTALLMENT_EXCEEDS_TOTAL': "The deposit stages add up to more than the order total.",
  'INSTALLMENT_OVERPAID': "This amount is more than the stage allows, or the new total is lower than what was already collected.",
  'INSTALLMENT_ALREADY_PAID': "This deposit stage was already collected.",
  'INSTALLMENT_FORBIDDEN_ROLE': "Your role cannot do this with deposit stages.",
  'INSTALLMENT_UNPAID_AT_PICKUP': "This order still has a deposit stage that was not collected. Collect it on the web or update the app.",
  'CANCEL_AMOUNTS_MISMATCH': "The amount kept is more than what was collected, or is not a valid amount.",
  'CANCELLED_ORDER_KEEPS_AMOUNT': "A cancelled order that kept money stays in the history and cannot be deleted.",
  'INSTALLMENT_NOT_FOUND': "Deposit stage not found.",
  'INSTALLMENT_NO_PLAN': "This order has no deposit plan.",
  'INSTALLMENT_LOYALTY_UNSUPPORTED': "Loyalty points cannot be used on an order with staged deposits.",
  'DEPOSIT_SETTINGS_INVALID': "The deposit settings are not valid. Use 1 to 3 stages per template, percentages that add up to 100 or less, and at most 10 templates.",

  // Default
  'UNKNOWN_ERROR': 'An unknown error occurred',
};

/**
 * Success code to default English message mapping
 */
const SUCCESS_MESSAGES: Record<string, string> = {
  // #1124 online booking requests
  'BOOKING_AVAILABILITY': "Availability loaded.",
  'BOOKING_REQUEST_CREATED': "Booking request sent. The shop will confirm it soon.",
  'BOOKING_REQUEST_FOUND': "Booking request loaded.",
  'BOOKING_REQUESTS_FOUND': "Booking requests loaded.",
  'BOOKING_REQUEST_PREPARED': "Booking request ready to create the order.",
  'BOOKING_REQUEST_REJECTED': "Booking request rejected.",
  // Authentication
  'LOGIN_SUCCESS': 'Login successful',
  'LOGOUT_SUCCESS': 'Logged out successfully',
  'PASSWORD_CHANGED_SUCCESS': 'Password changed successfully',
  'PASSWORD_RESET_SUCCESS': 'Password has been reset successfully',
  'PASSWORD_RESET_LINK_SENT': 'If an account with that email exists, a password reset link has been sent',
  
  // Email Verification Success
  'EMAIL_VERIFIED_SUCCESS': 'Email verified successfully',
  'VERIFICATION_EMAIL_SENT': 'Verification email has been sent',
  
  // Create Operations
  'USER_CREATED_SUCCESS': 'User created successfully',
  'CUSTOMER_CREATED_SUCCESS': 'Customer created successfully',
  'PRODUCT_CREATED_SUCCESS': 'Product created successfully',
  'ORDER_CREATED_SUCCESS': 'Order created successfully',
  'CATEGORY_CREATED_SUCCESS': 'Category created successfully',
  'OUTLET_CREATED_SUCCESS': 'Outlet created successfully',
  'PLAN_CREATED_SUCCESS': 'Plan created successfully',
  'MERCHANT_CREATED_SUCCESS': 'Merchant created successfully with default outlet',
  'BUSINESS_TAGS_RETRIEVED': 'Business tags retrieved successfully',
  'DEVICE_REGISTERED_SUCCESS': 'Device registered successfully',
  'DEVICE_UNREGISTERED_SUCCESS': 'Device unregistered successfully',
  'NOTIFICATIONS_FOUND': 'Notifications retrieved successfully',
  'NOTIFICATION_FOUND': 'Notification retrieved successfully',
  'NOTIFICATION_MARKED_READ': 'Notification marked as read',
  'NOTIFICATION_MARKED_UNREAD': 'Notification marked as unread',
  'NOTIFICATIONS_MARKED_ALL_READ': 'All notifications marked as read',
  'NOTIFICATION_DELETED': 'Notification deleted',
  'NOTIFICATIONS_READ_DELETED': 'Read notifications deleted',
  'NOTIFICATION_UNREAD_COUNT': 'Unread notification count retrieved',
  
  // Update Operations
  'USER_UPDATED_SUCCESS': 'User updated successfully',
  'CUSTOMER_UPDATED_SUCCESS': 'Customer updated successfully',
  'PRODUCT_UPDATED_SUCCESS': 'Product updated successfully',
  'ORDER_UPDATED_SUCCESS': 'Order updated successfully',
  'CATEGORY_UPDATED_SUCCESS': 'Category updated successfully',
  'OUTLET_UPDATED_SUCCESS': 'Outlet updated successfully',
  'MERCHANT_UPDATED_SUCCESS': 'Merchant updated successfully',
  'PROFILE_UPDATED_SUCCESS': 'Profile updated successfully',
  'MERCHANT_INFO_UPDATED_SUCCESS': 'Merchant information updated successfully',
  'OUTLET_INFO_UPDATED_SUCCESS': 'Outlet information updated successfully',
  'CURRENCY_UPDATED_SUCCESS': 'Currency updated successfully',
  'DEPOSIT_SETTINGS_SUCCESS': "Deposit settings loaded",
  'DEPOSIT_SETTINGS_UPDATED': "Deposit settings updated",
  'ORDER_SETTINGS_SUCCESS': "Order settings loaded",
  'ORDER_SETTINGS_UPDATED': "Order settings updated",
  'INSTALLMENT_COLLECTED': "Deposit stage collected",
  'INSTALLMENT_VOIDED': "Deposit stage voided",
  'DEPOSIT_PLAN_UPDATED': "Deposit plan updated",
  
  // Delete Operations
  'USER_DELETED_SUCCESS': 'User deleted successfully',
  'CUSTOMER_DELETED_SUCCESS': 'Customer deleted successfully',
  'PRODUCT_DELETED_SUCCESS': 'Product deleted successfully',
  'CATEGORY_DELETED_SUCCESS': 'Category deleted successfully',
  'OUTLET_DELETED_SUCCESS': 'Outlet deleted successfully',
  'MERCHANT_DELETED_SUCCESS': 'Merchant deleted successfully',
  'USER_DEACTIVATED_SUCCESS': 'User deactivated successfully',
  
  // Retrieve Operations
  'USER_RETRIEVED_SUCCESS': 'User retrieved successfully',
  'CUSTOMER_RETRIEVED_SUCCESS': 'Customer retrieved successfully',
  'PRODUCT_RETRIEVED_SUCCESS': 'Product retrieved successfully',
  'ORDER_RETRIEVED_SUCCESS': 'Order retrieved successfully',
  'CATEGORY_RETRIEVED_SUCCESS': 'Category retrieved successfully',
  'MERCHANT_RETRIEVED_SUCCESS': 'Merchant retrieved successfully',
  
  // Special Operations
  'DASHBOARD_DATA_SUCCESS': 'Enhanced dashboard data retrieved successfully',
  'GROWTH_METRICS_SUCCESS': 'Growth metrics retrieved successfully',
  'TODAY_METRICS_SUCCESS': 'Today metrics retrieved successfully',
  'OUTLET_OPERATIONS_SUCCESS': 'Outlet operations retrieved successfully',
  'MERCHANT_REGISTERED_TRIAL_SUCCESS': 'Merchant registered successfully with 14-day free trial',
  'MERCHANT_ACCOUNT_CREATED_SUCCESS': 'Merchant account created successfully with default outlet and trial subscription',
  'USER_ACCOUNT_CREATED_SUCCESS': 'User account created successfully',
  'SUBSCRIPTION_EXPIRY_REMINDERS_COMPLETED': 'Subscription expiry reminders processed successfully',
  'PRODUCTS_FOUND': 'Products found',
  'NO_PRODUCTS_FOUND': 'No similar products found',
  'EMBEDDING_JOBS_PROCESSED': 'Embedding jobs processed',
  'EMBEDDING_JOBS_CRON_HEALTHY': 'Embedding jobs cron is healthy',
  'EMBEDDING_SYNC_QUEUED': 'Product queued for image-search indexing',
  'EMBEDDING_SYNC_COMPLETED': 'Product image search is ready',
  'EMBEDDING_BACKFILL_STATUS': 'Image search status retrieved',
  'EMBEDDING_BACKFILL_DRY_RUN': 'Image search check finished; nothing was queued',
  'EMBEDDING_BACKFILL_QUEUED': 'Products queued for image-search indexing',
  'TOP_OUTLETS_SUCCESS': 'Top shops retrieved successfully',
  'TOP_PRODUCTS_SUCCESS': 'Top products retrieved successfully',
  'STOCK_VALUE_SUCCESS': 'Stock value retrieved successfully',
  'OUTLET_FOUND': 'Outlet retrieved successfully',
  'APP_CONFIG_SUCCESS': 'App config retrieved successfully',
};

/**
 * Get default message for error/success code
 */
function getDefaultMessage(code: string, values?: ApiMessageValues): string {
  return getApiMessage(code, values ?? {}, undefined, { ...ERROR_MESSAGES, ...SUCCESS_MESSAGES });
}

/** #1013: message of a success response; a code without a sentence never gets the error fallback */
function getSuccessMessage(code: string): string {
  return getApiSuccessMessage(code, {}, undefined, { ...ERROR_MESSAGES, ...SUCCESS_MESSAGES });
}

/**
 * Maps raw upstream errors (Python, Railway, Qdrant) to a single safe user-facing string.
 * Use in native clients or anywhere the API still returns a noisy `message`.
 */
export function getFriendlyImageSearchUserMessage(input: {
  code?: string;
  message?: string;
}): string {
  const code = input.code || '';
  if (code === 'SEARCH_TIMEOUT') return getDefaultMessage('SEARCH_TIMEOUT');
  if (code === 'SERVICE_UNAVAILABLE') return getDefaultMessage('SERVICE_UNAVAILABLE');
  if (code === 'SEARCH_FAILED') return getDefaultMessage('SEARCH_FAILED');

  const raw = (input.message || '').toLowerCase();
  if (
    raw.includes('application not found') ||
    raw.includes('python search api') ||
    raw.includes('unexpected response') ||
    raw.includes('qdrant') ||
    raw.includes('404 page not found')
  ) {
    return getDefaultMessage('SEARCH_FAILED');
  }

  if (code && ERROR_MESSAGES[code]) return getDefaultMessage(code);
  return getDefaultMessage('SEARCH_FAILED');
}

/**
 * Response Builder Class
 * Cung cấp các static methods để tạo standardized API responses
 */
export class ResponseBuilder {
  /**
   * Build success response
   * @param code - Success code (e.g., 'USER_CREATED_SUCCESS')
   * @param data - Response data
   * @param meta - Optional metadata (pagination, etc.)
   */
  static success<T>(code: string, data?: T, meta?: any): ApiResponse<T> {
    return {
      success: true,
      code,
      message: getSuccessMessage(code),
      data,
      meta
    };
  }

  /**
   * Build error response
   * @param code - Error code (e.g., 'INVALID_CREDENTIALS')
   * Note: Only accepts error code to ensure translation system works properly
   * Message is automatically fetched from ERROR_MESSAGES or translation files
   */
  static error(code: string): ApiResponse {
    // Automatically get message from ERROR_MESSAGES or translation system
    const errorString = getDefaultMessage(code);
    
    return {
      success: false,
      code,
      message: errorString,
      error: errorString
    };
  }

  /**
   * Build paginated success response
   * @param code - Success code
   * @param data - Array of items
   * @param pagination - Pagination info
   */
  static paginated<T>(
    code: string,
    data: T[],
    pagination: {
      page: number;
      limit: number;
      total: number;
    }
  ): ApiResponse<T[]> {
    return {
      success: true,
      code,
      message: getSuccessMessage(code),
      data,
      meta: {
        page: pagination.page,
        limit: pagination.limit,
        total: pagination.total,
        hasMore: pagination.page * pagination.limit < pagination.total
      }
    };
  }

  /**
   * Build validation error response from Zod flattened error
   * @param flattenedError - Flattened Zod error object from error.flatten()
   * DRY: Reuses ResponseBuilder.error() for consistency
   */
  static validationError(flattenedError: {
    fieldErrors?: Record<string, string[] | undefined> | { [key: string | number | symbol]: string[] | undefined };
    formErrors?: string[];
  }): ApiResponse {
    const errorMessages: string[] = [];
    
    // Collect field errors
    if (flattenedError.fieldErrors) {
      Object.entries(flattenedError.fieldErrors).forEach(([field, errors]) => {
        if (Array.isArray(errors)) {
          errors.forEach((errorMsg: string) => {
            errorMessages.push(`${field}: ${errorMsg}`);
          });
        }
      });
    }
    
    // Collect form errors
    if (flattenedError.formErrors && Array.isArray(flattenedError.formErrors)) {
      flattenedError.formErrors.forEach((errorMsg: string) => {
        errorMessages.push(errorMsg);
      });
    }
    
    // Field paths stay in the server log. The client sees the catalog sentence only.
    if (errorMessages.length > 0) {
      console.error('Validation error (not sent to client):', errorMessages.join('; '));
    }
    const sentence = getDefaultMessage('VALIDATION_ERROR');

    return {
      success: false,
      code: 'VALIDATION_ERROR',
      message: sentence,
      error: sentence,
    };
  }

}

/**
 * Helper: Extract error code from error object
 * Hữu ích khi catch errors và cần extract code
 */
export function getErrorCode(error: any): string {
  if (typeof error === 'string') return error;
  if (error?.code) return error.code;
  if (error?.name === 'ZodError') return 'VALIDATION_ERROR';
  if (error?.message?.includes('not found')) return 'NOT_FOUND';
  if (error?.message?.includes('already exists')) return 'DUPLICATE_ENTRY';
  return 'UNKNOWN_ERROR';
}

/**
 * Helper: Build error response from caught error
 * Tự động detect error type và tạo appropriate response
 * Returns ApiResponse object (not NextResponse)
 * 
 * DRY: Reuses ResponseBuilder.validationError() for Zod errors
 */
export function buildErrorResponseFromError(error: any): ApiResponse {
  // Zod validation error - reuse ResponseBuilder.validationError() to avoid duplication
  if (error?.name === 'ZodError') {
    return ResponseBuilder.validationError(error.flatten());
  }

  // Custom error with code
  if (error?.code) {
    return ResponseBuilder.error(error.code);
  }

  // Standard errors
  const code = getErrorCode(error);
  return ResponseBuilder.error(code);
}

/**
 * Get HTTP status code based on error type/code
 * Helps determine appropriate status code for error responses
 */
export function getErrorStatusCode(error: any, defaultCode: number = 500): number {
  const code = getErrorCode(error);
  
  // Validation errors (400)
  if (error?.name === 'ZodError') return 400;
  if (code === 'VALIDATION_ERROR') return 400;
  if (code === 'INVALID_INPUT') return 400;
  if (code === 'INVALID_PAYLOAD') return 400;
  if (code === 'INVALID_QUERY') return 400;
  if (code?.includes('_REQUIRED')) return 400;
  if (code?.includes('INVALID_')) return 400;
  
  // Authentication errors (401)
  if (code === 'UNAUTHORIZED') return 401;
  if (code === 'INVALID_TOKEN') return 401;
  if (code === 'TOKEN_EXPIRED') return 401;
  if (code === 'INVALID_CREDENTIALS') return 401;
  
  // Authorization/Permission errors (403)
  if (code === 'FORBIDDEN') return 403;
  if (code === 'ACCOUNT_DEACTIVATED') return 403;
  if (code === 'INSUFFICIENT_PERMISSIONS') return 403;
  if (code?.includes('ACCESS_DENIED')) return 403;
  if (code?.includes('_OUT_OF_SCOPE')) return 403;
  
  // Not found errors (404)
  if (code?.includes('_NOT_FOUND')) return 404;
  if (code === 'NOT_FOUND') return 404;
  
  // Conflict/Duplicate errors (409)
  if (code?.includes('_EXISTS')) return 409;
  if (code?.includes('_DUPLICATE')) return 409;
  if (code === 'DUPLICATE_ENTRY') return 409;
  if (code === 'ORDER_SCHEDULE_CONFLICT') return 409;
  
  // Business rule violations (422)
  if (code === 'BUSINESS_RULE_VIOLATION') return 422;
  if (code?.includes('PRODUCT_NO_STOCK')) return 422;
  if (code === 'PLAN_LIMIT_EXCEEDED') return 422;
  if (code === 'CANNOT_DELETE_ADDON_LIMIT_EXCEEDED') return 422;
  
  // Authorization errors for order creation/update (403)
  if (code === 'CANNOT_CREATE_ORDER_FOR_OTHER_OUTLET') return 403;
  if (code === 'CANNOT_CREATE_ORDER_FOR_OTHER_MERCHANT') return 403;
  if (code === 'CANNOT_UPDATE_ORDER_FROM_OTHER_OUTLET') return 403;
  if (code === 'CANNOT_UPDATE_ORDER_FROM_OTHER_MERCHANT') return 403;
  
  // Service unavailable (503)
  if (code === 'SERVICE_UNAVAILABLE') return 503;
  
  return defaultCode;
}

