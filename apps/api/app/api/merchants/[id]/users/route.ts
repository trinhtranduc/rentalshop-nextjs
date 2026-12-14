import { NextRequest, NextResponse } from 'next/server';
import { db } from '@rentalshop/database';
import { withPermissions, validateMerchantAccess, hashPassword } from '@rentalshop/auth/server';
import { handleApiError, ResponseBuilder, userCreateSchema } from '@rentalshop/utils';
import { checkPlanLimitIfNeeded } from '@rentalshop/utils/server';
import { API, USER_ROLE, isOutletRole } from '@rentalshop/constants';
import { actorOutletIds, canAssignRole, isRoleAssignable } from '../../../../../lib/user-scope';
import { resolveGrantChange, scopeWithGrant, withManagedOutletIds, withManagedOutletIdsOne } from '../../../../../lib/outlet-grants';

/**
 * GET /api/merchants/[id]/users
 * Get merchant users with role-based access control
 * 
 * Authorization: All roles with 'users.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.view' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 * 
 * Security: Role-based filtering ensures users only see users within their scope:
 * - ADMIN: Can see all users (no restrictions)
 * - MERCHANT: Can only see users from their own merchant
 * - OUTLET_ADMIN: Can only see users from their outlet
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const { id } = resolvedParams;
  const merchantPublicId = parseInt(id);
  
  return withPermissions(['users.view'])(async (request, { user, userScope }) => {
    try {
      // Validate merchant access (format, exists, association, scope)
      const validation = await validateMerchantAccess(merchantPublicId, user, userScope);
      if (!validation.valid) {
        return validation.error!;
      }
      const merchant = validation.merchant!;

      // Parse query parameters for pagination and filtering
      const { searchParams } = new URL(request.url);
      const { usersQuerySchema } = await import('@rentalshop/utils');
      
      const parsed = usersQuerySchema.safeParse(Object.fromEntries(searchParams.entries()));
      if (!parsed.success) {
        return NextResponse.json(
          ResponseBuilder.validationError(parsed.error.flatten()),
          { status: 400 }
        );
      }

      const query = parsed.data;

      // Build search filters with role-based access control
      const searchFilters: any = {
        merchantId: merchantPublicId,
        page: query.page || 1,
        limit: query.limit || 50,
        sortBy: query.sortBy || 'createdAt',
        sortOrder: query.sortOrder || 'desc'
      };

      // Add optional filters
      if (query.search) {
        searchFilters.search = query.search;
      }
      if (query.role) {
        searchFilters.role = query.role;
      }
      // Only filter by isActive when explicitly provided (include disabled by default)
      const { resolveUsersIsActiveFilter } = await import('@rentalshop/utils');
      const resolvedIsActive = resolveUsersIsActiveFilter({
        isActive: query.isActive,
        status: (query as { status?: string }).status,
      });
      if (resolvedIsActive !== undefined) {
        searchFilters.isActive = resolvedIsActive;
      }

      // Role-based outlet filtering:
      // - OUTLET_ADMIN: Can only see users from their assigned outlet
      if (user.role === USER_ROLE.OUTLET_ADMIN && userScope.outletId) {
        // #1763 every outlet of its grant
        const outletIds = actorOutletIds(user, await scopeWithGrant(user, userScope, db.userOutletGrants));
        if (outletIds.length > 1) searchFilters.outletIds = outletIds;
        else searchFilters.outletId = userScope.outletId;
      }
      // ADMIN and MERCHANT: no outlet filtering (can see all users in merchant)

      console.log(`🔍 Role-based filtering for merchant users (${user.role}):`, {
        merchantPublicId,
        'userScope.merchantId': userScope.merchantId,
        'userScope.outletId': userScope.outletId,
        'final merchantId filter': searchFilters.merchantId,
        'final outletId filter': searchFilters.outletId,
        'pagination': { page: searchFilters.page, limit: searchFilters.limit }
      });

      // Get users for this merchant with role-based filtering and pagination
      const users = await db.users.search(searchFilters);
      const rows = await withManagedOutletIds(users.data || [], db.userOutletGrants);

      return NextResponse.json({
        success: true,
        data: rows,
        users: rows, // Alias for compatibility
        total: users.total || 0,
        page: users.page || 1,
        totalPages: users.totalPages || 1,
        limit: users.limit || 50,
        hasMore: users.hasMore || false,
        code: 'MERCHANT_USERS_FOUND',
        message: `Found ${users.total || 0} users for merchant`
      });

    } catch (error) {
      console.error('Error fetching merchant users:', error);
      
      // Use unified error handling system
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}

/**
 * POST /api/merchants/[id]/users
 * Create new user with role-based access control
 * 
 * Authorization: All roles with 'users.manage' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.manage' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 * 
 * Security: Validates merchant ownership and outlet restrictions before creating user
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const merchantPublicId = parseInt(resolvedParams.id);
  
  return withPermissions(['users.manage'])(async (request, { user, userScope }) => {
    try {
      // Validate merchant access (format, exists, association, scope)
      const validation = await validateMerchantAccess(merchantPublicId, user, userScope);
      if (!validation.valid) {
        return validation.error!;
      }
      const merchant = validation.merchant!;

      const body = await request.json();
      
      // Validate input using schema (same as /api/users)
      const parsed = userCreateSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          ResponseBuilder.validationError(parsed.error.flatten()),
          { status: 400 }
        );
      }

      // Extract validated data
      // Handle both 'name' and 'firstName'/'lastName' formats
      let firstName: string;
      let lastName: string;
      
      if (parsed.data.firstName) {
        // Use firstName/lastName if provided
        firstName = parsed.data.firstName;
        lastName = parsed.data.lastName || '';
      } else if (parsed.data.name) {
        // Split 'name' into firstName and lastName
        const nameParts = parsed.data.name.trim().split(/\s+/);
        firstName = nameParts[0] || '';
        lastName = nameParts.slice(1).join(' ') || '';
      } else {
        // This shouldn't happen due to schema validation, but handle it anyway
        return NextResponse.json(
          ResponseBuilder.validationError({
            fieldErrors: { name: ["Either 'name' or 'firstName' must be provided"] },
            formErrors: []
          }),
          { status: 400 }
        );
      }
      
      const { email, phone, role, outletId, password } = parsed.data;

      // Only roles the caller may give (#682: this route skipped the check, so a merchant could create any role)
      const newRole = role || USER_ROLE.OUTLET_STAFF;
      if (!canAssignRole(user, newRole, null)) {
        return NextResponse.json(ResponseBuilder.error('FORBIDDEN'), { status: API.STATUS.FORBIDDEN });
      }
      if (!isRoleAssignable(newRole)) {
        return NextResponse.json(ResponseBuilder.error('ROLE_NOT_AVAILABLE'), { status: 400 });
      }

      // For OUTLET_ADMIN, validate they can only create users for their outlet (#1763: any outlet of its grant)
      const scope = await scopeWithGrant(user, userScope, db.userOutletGrants);
      if (user.role === USER_ROLE.OUTLET_ADMIN && outletId && !actorOutletIds(user, scope).includes(outletId)) {
        console.log('❌ Outlet admin trying to create user for different outlet:', {
          requestedOutletId: outletId,
          userOutletId: userScope.outletId
        });
        return NextResponse.json(
          ResponseBuilder.error('OUTLET_NOT_FOUND'),
          { status: API.STATUS.NOT_FOUND }
        );
      }

      // Verify outlet belongs to merchant if outletId is provided
      if (outletId) {
        const outlet = await db.outlets.findById(outletId);
        if (!outlet) {
          return NextResponse.json(
            ResponseBuilder.error('OUTLET_NOT_FOUND'),
            { status: API.STATUS.NOT_FOUND }
          );
        }
        
        if (outlet.merchantId !== merchantPublicId) {
          console.log('❌ Outlet does not belong to merchant:', {
            outletMerchantId: outlet.merchantId,
            requestedMerchantId: merchantPublicId
          });
          return NextResponse.json(
            ResponseBuilder.error('OUTLET_NOT_FOUND'),
            { status: API.STATUS.NOT_FOUND }
          );
        }
      }

      // #1763 extra outlets of a new OUTLET_ADMIN (merchant / platform only), checked before anything is written
      const grant = await resolveGrantChange(
        {
          actorRole: user.role,
          requested: body?.managedOutletIds,
          finalRole: newRole,
          finalMerchantId: merchant.id,
          finalOutletId: outletId ?? null,
          currentRole: null,
        },
        (id) => db.outlets.findById(id)
      );
      if (!grant.ok) {
        return NextResponse.json(ResponseBuilder.error(grant.code), { status: grant.status });
      }

      // Hash password before creating user (same as /api/users)
      console.log('🔐 Hashing password for new user...');
      const hashedPassword = await hashPassword(password);
      console.log('✅ Password hashed successfully');

      // Check plan limits before creating user (only for non-ADMIN users)
      // Note: Only check if creating non-ADMIN user and merchantId exists
      if (role !== USER_ROLE.ADMIN) {
        const planLimitError = await checkPlanLimitIfNeeded(user, merchantPublicId, 'users');
        if (planLimitError) return planLimitError;
      }

      // NOTE: Only MERCHANT users need email verification
      // OUTLET_ADMIN and OUTLET_STAFF can use any email without verification
      const isOutletUser = isOutletRole(role);

      // Prepare user data with hashed password (same as /api/users)
      const userData = {
        firstName,
        lastName: lastName || '', // Default to empty string if not provided
        email,
        phone,
        password: hashedPassword, // Use hashed password
        role: role || USER_ROLE.OUTLET_STAFF, // Default role if not provided
        merchantId: merchant.id,
        outletId: outletId || null,
        isActive: true,
        // Auto-verify email for outlet users (they can use any email)
        ...(isOutletUser && {
          emailVerified: true,
          emailVerifiedAt: new Date()
        })
      };

      // Remove plain password from data to avoid logging it
      const { password: _, ...userDataForLogging } = userData;
      console.log('🔍 POST /api/merchants/[id]/users: Creating user with data:', userDataForLogging);
      console.log('🔍 POST /api/merchants/[id]/users: merchantId:', merchant.id, 'outletId:', outletId || null);

      // Create new user
      const newUser = await db.users.create(userData);
      if (grant.extras && grant.extras.length > 0) {
        await db.userOutletGrants.replaceExtraOutlets(newUser.id, grant.extras);
      }
      
      console.log(`✅ Created user: ${newUser.email} (ID: ${newUser.id})`);

      return NextResponse.json({
        success: true,
        data: await withManagedOutletIdsOne(newUser, db.userOutletGrants),
        code: 'USER_CREATED_SUCCESS',
        message: 'User created successfully'
      }, { status: 201 });

    } catch (error) {
      console.error('Error creating user:', error);
      
      // Use unified error handling system
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}