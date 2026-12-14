// ============================================================================
// USERS API ROUTE - UNIFIED AUTH PATTERN
// ============================================================================
// REFACTORED: Now uses unified withAuth wrapper instead of withUserManagementAuth
// This demonstrates the new standardized authentication pattern

import { NextResponse } from 'next/server';
import { withPermissions, hashPassword } from '@rentalshop/auth/server';
import { db, prisma } from '@rentalshop/database';
import { usersQuerySchema, userCreateSchema, userUpdateSchema, handleApiError, ResponseBuilder, resolveUsersIsActiveFilter } from '@rentalshop/utils';
import { checkPlanLimitIfNeeded, createAuditHelper } from '@rentalshop/utils/server';
import { API, USER_ROLE, isPlatformOpsRole, isSystemLevelUserRole, type UserRole, isOutletRole } from '@rentalshop/constants';
import { actorOutletIds, canAccessUser, canAssignRole, isAllowedPlacement, isRoleAssignable, toPublicUser } from '../../../lib/user-scope';
import { afterUpdate, keepOutletOnUpdate, resolveGrantChange, scopeWithGrant, withManagedOutletIds, withManagedOutletIdsOne } from '../../../lib/outlet-grants';
import { applyUserAccessChange, buildUserAuditContext as buildAuditContext } from '../../../lib/user-merchant-assignment';

export interface UserFilters {
  role?: UserRole;
  isActive?: boolean;
  search?: string;
}

export interface UserListOptions {
  page?: number;
  limit?: number;
  sortBy?: 'name' | 'email' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
}

/**
 * GET /api/users
 * Get users with filtering and pagination
 * 
 * Authorization: All roles with 'users.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.view' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const GET = withPermissions(['users.view'])(async (request, { user, userScope }) => {
  try {
    console.log(`🔍 GET /api/users - User: ${user.email} (${user.role})`);

    // Parse query parameters
    const { searchParams } = new URL(request.url);
    const parsed = usersQuerySchema.safeParse(Object.fromEntries(searchParams.entries()));
    if (!parsed.success) {
      return NextResponse.json(
        ResponseBuilder.validationError(parsed.error.flatten()),
        { status: 400 }
      );
    }

    const q = parsed.data as any;
    
    // Use simplified database API — omit isActive unless explicitly filtered
    // so disabled (inactive) staff remain visible in outlet user lists.
    const searchFilters: any = {
      search: q.search || q.q,
      page: q.page || 1,
      limit: q.limit || 20
    };

    // Prefer multi-role filter (e.g. system users OPS+ARTICLE) over single role
    if (Array.isArray(q.roles) && q.roles.length > 0) {
      searchFilters.roles = q.roles;
    } else if (q.role) {
      searchFilters.role = q.role;
    }

    const resolvedIsActive = resolveUsersIsActiveFilter({
      isActive: q.isActive,
      status: q.status,
    });
    if (resolvedIsActive !== undefined) {
      searchFilters.isActive = resolvedIsActive;
    }

    // Role-based merchant filtering:
    // - ADMIN role: Can see users from all merchants (unless queryMerchantId is specified)
    // - MERCHANT role: Can only see users from their own merchant
    // - OUTLET_ADMIN/OUTLET_STAFF: Can only see users from their merchant
    if (isPlatformOpsRole(user.role)) {
      // Platform staff can see all merchants unless specifically filtering by merchant
      searchFilters.merchantId = q.merchantId;
    } else {
      // Non-admin users restricted to their merchant
      searchFilters.merchantId = userScope.merchantId;
    }

    // Role-based outlet filtering:
    // - MERCHANT role: Can see users from all outlets of their merchant (unless queryOutletId is specified)
    // - OUTLET_ADMIN/OUTLET_STAFF: Can only see users from their assigned outlet
    if (user.role === USER_ROLE.MERCHANT) {
      // Merchants can see all outlets unless specifically filtering by outlet
      searchFilters.outletId = q.outletId;
    } else if (isOutletRole(user.role)) {
      // Outlet users see users of their outlet; #1763 an OUTLET_ADMIN those of every outlet of its grant
      const scope = await scopeWithGrant(user, userScope, db.userOutletGrants);
      const outletIds = actorOutletIds(user, scope);
      const asked = q.outletId != null ? Number(q.outletId) : null;
      if (outletIds.length > 1) {
        if (asked != null && outletIds.includes(asked)) searchFilters.outletId = asked;
        else searchFilters.outletIds = outletIds;
      } else {
        searchFilters.outletId = userScope.outletId;
      }
    } else if (isPlatformOpsRole(user.role)) {
      // Platform staff can see all users (no outlet filtering unless specified)
      searchFilters.outletId = q.outletId;
    }

    // If user is MERCHANT, only return OUTLET_ADMIN and OUTLET_STAFF users
    // Do not return other MERCHANT users
    if (user.role === USER_ROLE.MERCHANT) {
      if (!q.role) {
        // If no specific role filter is requested, restrict to outlet-level roles only
        searchFilters.roles = [USER_ROLE.OUTLET_ADMIN, USER_ROLE.OUTLET_STAFF, USER_ROLE.OUTLET_INVENTORY];
        delete searchFilters.role; // Remove single role filter since we're using roles array
        console.log('🔒 MERCHANT user: Restricting to OUTLET_ADMIN and OUTLET_STAFF only');
      } else if (q.role === USER_ROLE.MERCHANT) {
        // If merchant specifically requests MERCHANT role, return empty (merchants shouldn't see other merchants)
        console.log('🚫 MERCHANT user: Blocked request for MERCHANT role users');
        return NextResponse.json({
          success: true,
          data: [],
          pagination: {
            page: 1,
            limit: q.limit || 50,
            total: 0,
            hasMore: false,
            totalPages: 0
          }
        });
      } else if (isOutletRole(q.role)) {
        // Allow these specific role requests from merchant
        console.log(`✅ MERCHANT user: Allowed request for ${q.role} users`);
      }
    }

    // If user is OUTLET_ADMIN, only return OUTLET_ADMIN and OUTLET_STAFF users from their outlet
    // Do not return ADMIN or MERCHANT users (even if they have the same outletId)
    if (user.role === USER_ROLE.OUTLET_ADMIN) {
      if (!q.role) {
        // If no specific role filter is requested, restrict to outlet-level roles only
        searchFilters.roles = [USER_ROLE.OUTLET_ADMIN, USER_ROLE.OUTLET_STAFF, USER_ROLE.OUTLET_INVENTORY];
        delete searchFilters.role; // Remove single role filter since we're using roles array
        console.log('🔒 OUTLET_ADMIN user: Restricting to OUTLET_ADMIN and OUTLET_STAFF only');
      } else if (q.role === USER_ROLE.ADMIN || q.role === USER_ROLE.OPS || q.role === USER_ROLE.MERCHANT) {
        // Outlet admin should not see system or merchant-level users
        console.log(`🚫 OUTLET_ADMIN user: Blocked request for ${q.role} users`);
        return NextResponse.json({
          success: true,
          data: [],
          pagination: {
            page: 1,
            limit: q.limit || 50,
            total: 0,
            hasMore: false,
            totalPages: 0
          }
        });
      } else if (isOutletRole(q.role)) {
        // Allow these specific role requests from outlet admin
        console.log(`✅ OUTLET_ADMIN user: Allowed request for ${q.role} users`);
      }
    }

    console.log('🔄 Using simplified db.users.search() with filters:', searchFilters);
    
    const result = await db.users.search(searchFilters);
    
    console.log(`✅ Retrieved ${result.data.length} users (total: ${result.total})`);

    return NextResponse.json({
      success: true,
      data: await withManagedOutletIds(result.data.map((row) => toPublicUser(row)), db.userOutletGrants),
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        hasMore: result.hasMore,
        totalPages: result.totalPages || Math.ceil((result.total || 0) / (result.limit || 50))
      }
    });

  } catch (error) {
    console.error('❌ GET /api/users error:', error);
    return NextResponse.json(
      ResponseBuilder.error('RETRIEVE_USERS_FAILED'),
      { status: 500 }
    );
  }
});

/**
 * POST /api/users
 * Create a new user
 * REFACTORED: Uses unified withAuth pattern
 * Note: OUTLET_STAFF cannot create users
 */
/**
 * POST /api/users
 * Create a new user
 * 
 * Authorization: All roles with 'users.manage' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.manage' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const POST = withPermissions(['users.manage'])(async (request, { user, userScope }) => {
  try {
    console.log(`➕ POST /api/users - User: ${user.email} (${user.role})`);

    const body = await request.json();
    const parsed = userCreateSchema.safeParse(body);
    
    if (!parsed.success) {
      return NextResponse.json(
        ResponseBuilder.validationError(parsed.error.flatten()),
        { status: 400 }
      );
    }

    if (
      (parsed.data.role === USER_ROLE.ADMIN || parsed.data.role === USER_ROLE.OPS) &&
      user.role !== USER_ROLE.ADMIN
    ) {
      return NextResponse.json(
        ResponseBuilder.error('FORBIDDEN'),
        { status: API.STATUS.FORBIDDEN }
      );
    }

    // Merchant and outlet callers: only roles they may give, only inside their own merchant/outlet
    if (!canAssignRole(user, parsed.data.role, null)) {
      return NextResponse.json(ResponseBuilder.error('FORBIDDEN'), { status: API.STATUS.FORBIDDEN });
    }
    // #682: Nhân viên kho is given only once INVENTORY_ROLE_ENABLED=true
    if (!isRoleAssignable(parsed.data.role)) {
      return NextResponse.json(ResponseBuilder.error('ROLE_NOT_AVAILABLE'), { status: 400 });
    }
    // #1763 an OUTLET_ADMIN places users on any outlet of its grant
    const scope = await scopeWithGrant(user, userScope, db.userOutletGrants);
    const placementAllowed = await isAllowedPlacement(
      user,
      scope,
      { outletId: parsed.data.outletId },
      (outletId) => db.outlets.findById(outletId)
    );
    if (!placementAllowed) {
      return NextResponse.json(ResponseBuilder.error('FORBIDDEN'), { status: API.STATUS.FORBIDDEN });
    }
    // A merchant or outlet caller always creates users in its own merchant
    const requestedMerchantId = isPlatformOpsRole(user.role) ? parsed.data.merchantId : undefined;

    // Smart assignment of merchantId and outletId based on role and user permissions
    let merchantId: number | undefined;
    let outletId: number | undefined;

    if (
      parsed.data.role === USER_ROLE.ADMIN ||
      parsed.data.role === USER_ROLE.OPS ||
      parsed.data.role === USER_ROLE.ARTICLE
    ) {
      // System-level roles: no merchant or outlet (ADMIN may optionally assign scope)
      merchantId = parsed.data.role === USER_ROLE.ADMIN ? parsed.data.merchantId : undefined;
      outletId = parsed.data.role === USER_ROLE.ADMIN ? parsed.data.outletId : undefined;
    } else if (parsed.data.role === USER_ROLE.MERCHANT) {
      // MERCHANT must have merchantId, no outletId
      merchantId = requestedMerchantId || userScope.merchantId;
      outletId = undefined;
    } else if (isOutletRole(parsed.data.role)) {
      // OUTLET users must have both merchantId and outletId
      merchantId = requestedMerchantId || userScope.merchantId;
      outletId = parsed.data.outletId || userScope.outletId;
    }

    // #1763 extra outlets of a new OUTLET_ADMIN (merchant / platform only), checked before anything is written
    const grant = await resolveGrantChange(
      {
        actorRole: user.role,
        requested: body?.managedOutletIds,
        finalRole: parsed.data.role,
        finalMerchantId: merchantId ?? null,
        finalOutletId: outletId ?? null,
        currentRole: null,
      },
      (id) => db.outlets.findById(id)
    );
    if (!grant.ok) {
      return NextResponse.json(ResponseBuilder.error(grant.code), { status: grant.status });
    }

    // Hash password before creating user (same as merchant registration)
    let hashedPassword: string | undefined;
    if (parsed.data.password) {
      console.log('🔐 Hashing password for new user...');
      hashedPassword = await hashPassword(parsed.data.password);
      console.log('✅ Password hashed successfully');
    }

    // NOTE: Only MERCHANT users need email verification
    // OUTLET_ADMIN and OUTLET_STAFF can use any email without verification
    const isOutletUser = isOutletRole(parsed.data.role);

    const userData = {
      ...parsed.data,
      password: hashedPassword || parsed.data.password, // Use hashed password if provided
      merchantId,
      outletId,
      // Auto-verify email for outlet users (they can use any email)
      ...(isOutletUser && {
        emailVerified: true,
        emailVerifiedAt: new Date()
      })
    };

    // Remove plain password from data to avoid logging it
    const { password: _, ...userDataForLogging } = userData;
    console.log('🔍 POST /api/users: Creating user with data:', userDataForLogging);
    console.log('🔍 POST /api/users: merchantId:', merchantId, 'outletId:', outletId);

    // Check plan limits before creating user (only for non-ADMIN users)
    // Note: Only check if creating non-ADMIN user and merchantId exists
    if (!isSystemLevelUserRole(parsed.data.role) && merchantId) {
      const planLimitError = await checkPlanLimitIfNeeded(user, merchantId, 'users');
      if (planLimitError) return planLimitError;
    }

    const newUser = await db.users.create(userData);
    if (grant.extras && grant.extras.length > 0) {
      await db.userOutletGrants.replaceExtraOutlets(newUser.id, grant.extras);
    }
    const auditHelper = createAuditHelper(prisma);
    await auditHelper.logCreate({
      entityType: 'User',
      entityId: String(newUser.id),
      entityName: newUser.email,
      newValues: { email: newUser.email, firstName: newUser.firstName, lastName: newUser.lastName, role: newUser.role, merchantId: newUser.merchantId, outletId: newUser.outletId },
      description: `User created: ${newUser.email}`,
      context: buildAuditContext(request, user, userScope)
    }).catch((err) => console.error('Audit log create failed:', err));

    console.log(`✅ Created user: ${newUser.email} (ID: ${newUser.id})`);

    return NextResponse.json({
      success: true,
      data: await withManagedOutletIdsOne(toPublicUser(newUser), db.userOutletGrants),
      code: 'USER_CREATED_SUCCESS',
        message: 'User created successfully'
    }, { status: 201 });

  } catch (error: any) {
    console.error('❌ POST /api/users error:', error);
    
    // Use unified error handling
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});

/**
 * PUT /api/users
 * Update an existing user
 * 
 * Authorization: All roles with 'users.manage' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.manage' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const PUT = withPermissions(['users.manage'])(async (request, { user, userScope }) => {
  try {
    console.log(`✏️ PUT /api/users - User: ${user.email} (${user.role})`);

    const body = await request.json();
    const parsed = userUpdateSchema.safeParse(body);
    
    if (!parsed.success) {
      return NextResponse.json(
        ResponseBuilder.validationError(parsed.error.flatten()),
        { status: 400 }
      );
    }

    // Get user ID from request body (assuming it's included)
    const { id, password } = body;
    const updateData: any = { ...parsed.data };
    
    if (!id) {
      return NextResponse.json(
        ResponseBuilder.error('USER_ID_REQUIRED'),
        { status: 400 }
      );
    }

    // Check if user exists and is accessible within scope
    const existingUser = await db.users.findById(id);
    if (!existingUser) {
      return NextResponse.json(
        ResponseBuilder.error('USER_NOT_FOUND'),
        { status: 404 }
      );
    }

    // Scope validation: merchant callers their merchant, outlet callers their outlet (user-scope.ts);
    // #1763 an OUTLET_ADMIN the outlets of its grant
    const scope = await scopeWithGrant(user, userScope, db.userOutletGrants);
    if (!canAccessUser(user, scope, existingUser)) {
      return NextResponse.json(
        ResponseBuilder.error('UPDATE_USER_OUT_OF_SCOPE'),
        { status: 403 }
      );
    }
    // Merchant and outlet callers only place users inside their own merchant/outlet
    const placementAllowed = await isAllowedPlacement(
      user,
      scope,
      { merchantId: parsed.data.merchantId, outletId: parsed.data.outletId },
      (outletId) => db.outlets.findById(outletId)
    );
    if (!placementAllowed) {
      return NextResponse.json(ResponseBuilder.error('FORBIDDEN'), { status: API.STATUS.FORBIDDEN });
    }

    // Hash password if it's being updated (same as merchant registration)
    // Password is handled separately since it's not in userUpdateSchema
    if (password && typeof password === 'string' && password.length >= 6) {
      console.log('🔐 Hashing password for user update...');
      updateData.password = await hashPassword(password);
      console.log('✅ Password hashed successfully');
    }

    // Check if user is being deactivated (isActive changed from true to false)
    const isBeingDeactivated = existingUser.isActive && updateData.isActive === false;

    const targetRole = updateData.role ?? existingUser.role;

    if (
      (targetRole === USER_ROLE.ADMIN || targetRole === USER_ROLE.OPS) &&
      user.role !== USER_ROLE.ADMIN
    ) {
      return NextResponse.json(
        ResponseBuilder.error('FORBIDDEN'),
        { status: API.STATUS.FORBIDDEN }
      );
    }

    // Moving to another merchant (ADMIN only), outlet and role changes (#443).
    // Also clears merchant/outlet for ARTICLE and OPS.
    // #1763 an OUTLET_ADMIN never moves a user to another outlet (old Android sends its own outletId on every edit)
    keepOutletOnUpdate(user.role, updateData);
    const access = await applyUserAccessChange(user, existingUser, updateData);
    if (!access.ok) {
      return NextResponse.json(ResponseBuilder.error(access.code), { status: access.status });
    }
    // #1763 extra outlets of an OUTLET_ADMIN (merchant / platform only); dropped when the user stops being one
    const final = afterUpdate(existingUser, updateData);
    const grant = await resolveGrantChange(
      {
        actorRole: user.role,
        requested: body?.managedOutletIds,
        finalRole: final.role,
        finalMerchantId: final.merchantId,
        finalOutletId: final.outletId,
        currentRole: existingUser.role ?? null,
        merchantChanged: final.merchantId !== (existingUser.merchantId ?? null),
      },
      (outletId) => db.outlets.findById(outletId)
    );
    if (!grant.ok) {
      return NextResponse.json(ResponseBuilder.error(grant.code), { status: grant.status });
    }

    const updatedUser = await db.users.update(id, updateData);
    if (grant.extras) await db.userOutletGrants.replaceExtraOutlets(existingUser.id, grant.extras);
    const auditHelper = createAuditHelper(prisma);
    await auditHelper.logUpdate({
      entityType: 'User',
      entityId: String(id),
      entityName: updatedUser.email,
      oldValues: toPublicUser(existingUser),
      newValues: toPublicUser(updatedUser),
      description: access.accessChanged ? `User access changed: ${updatedUser.email}` : `User updated: ${updatedUser.email}`,
      context: buildAuditContext(request, user, userScope)
    }).catch((err) => console.error('Audit log update failed:', err));

    console.log(`✅ Updated user: ${updatedUser.email} (ID: ${updatedUser.id})`);

    // Deactivation, or a new merchant/outlet/role, takes effect on the next sign-in
    if (isBeingDeactivated || access.accessChanged) {
      await db.sessions.invalidateAllUserSessions(id);
      console.log(`🗑️ User ${id}: invalidated all sessions (deactivated or access changed)`);
    }

    return NextResponse.json({
      success: true,
      data: await withManagedOutletIdsOne(toPublicUser(updatedUser), db.userOutletGrants),
      code: 'USER_UPDATED_SUCCESS',
        message: 'User updated successfully'
    });

  } catch (error) {
    console.error('❌ PUT /api/users error:', error);
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});

/**
 * DELETE /api/users
 * Delete a user (soft delete)
 * 
 * Soft delete preserves order history (Order.createdBy) and other related data.
 * Deleted users are automatically excluded from all user listing queries.
 * 
 * Authorization: All roles with 'users.manage' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.manage' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export const DELETE = withPermissions(['users.manage'])(async (request, { user, userScope }) => {
  try {
    console.log(`🗑️ DELETE /api/users - User: ${user.email} (${user.role})`);

    const { searchParams } = new URL(request.url);
    const userId = parseInt(searchParams.get('id') || '0');

    if (!userId) {
      return NextResponse.json(
        ResponseBuilder.error('USER_ID_REQUIRED'),
        { status: 400 }
      );
    }

    // Prevent deleting yourself
    if (userId === user.id) {
      return NextResponse.json(
        ResponseBuilder.error('CANNOT_DELETE_SELF'),
        { status: 403 }
      );
    }

    // Check if user exists and is accessible within scope
    const existingUser = await db.users.findById(userId);
    if (!existingUser) {
      return NextResponse.json(
        ResponseBuilder.error('USER_NOT_FOUND'),
        { status: 404 }
      );
    }

    // Note: Hard delete doesn't need to check deletedAt since user will be permanently removed

    // Scope validation
    if (userScope.merchantId && existingUser.merchantId !== userScope.merchantId) {
      return NextResponse.json(
        ResponseBuilder.error('DELETE_USER_OUT_OF_SCOPE'),
        { status: 403 }
      );
    }

    // Check if this is the last admin user for the merchant
    // ADMIN role users (system admins) can always be deleted (they don't belong to a merchant)
    // Only check for MERCHANT role users (merchant admins)
    if (existingUser.role === USER_ROLE.MERCHANT && existingUser.merchantId) {
      const merchantId = existingUser.merchantId;
      const adminCount = await db.users.getStats({
        merchantId: merchantId,
        role: existingUser.role,
        isActive: true
      });

      if (adminCount <= 1) {
        return NextResponse.json(
          ResponseBuilder.error('CANNOT_DELETE_LAST_ADMIN'),
          { status: 403 }
        );
      }
    }
    
    // For ADMIN role users (system admins), allow deletion without merchant checks
    // They don't belong to a merchant, so no plan limit or merchant validation needed

    // Invalidate all user sessions first (using db pattern)
    await db.sessions.invalidateAllUserSessions(userId);
    console.log(`🗑️ Invalidated all sessions for user ${userId}`);

    // Soft delete user (preserves order history and frees addon slot)
    // Soft deleted users are automatically excluded from queries and plan limit counts
    const deletedUser = await db.users.softDelete(userId);
    const auditHelper = createAuditHelper(prisma);
    const { password: _p, ...existingSafe } = existingUser as any;
    await auditHelper.logDelete({
      entityType: 'User',
      entityId: String(userId),
      entityName: existingUser.email,
      oldValues: existingSafe,
      description: `User deleted: ${existingUser.email}`,
      context: buildAuditContext(request, user, userScope)
    }).catch((err) => console.error('Audit log delete failed:', err));

    console.log(`✅ User soft deleted: ${existingUser.email} (ID: ${userId})`);

    return NextResponse.json({
      success: true,
      code: 'USER_DELETED_SUCCESS',
      message: 'User deleted successfully',
      data: deletedUser
    });

  } catch (error: any) {
    console.error('❌ DELETE /api/users error:', error);
    
    // Use unified error handling system
    const { response, statusCode } = handleApiError(error);
    return NextResponse.json(response, { status: statusCode });
  }
});
