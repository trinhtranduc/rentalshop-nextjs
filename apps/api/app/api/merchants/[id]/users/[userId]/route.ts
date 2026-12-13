import { NextRequest, NextResponse } from 'next/server';
import { db, prisma } from '@rentalshop/database';
import { withPermissions, validateMerchantAccess, hashPassword } from '@rentalshop/auth/server';
import { handleApiError, ResponseBuilder, userUpdateSchema } from '@rentalshop/utils';
import { createAuditHelper } from '@rentalshop/utils/server';
import { API } from '@rentalshop/constants';
import { canAccessUser, canAssignRole, isAllowedPlacement, isRoleAssignable, toPublicUser } from '../../../../../../lib/user-scope';
import { applyUserAccessChange, buildUserAuditContext } from '../../../../../../lib/user-merchant-assignment';
import { afterUpdate, keepOutletOnUpdate, resolveGrantChange, scopeWithGrant, withManagedOutletIdsOne } from '../../../../../../lib/outlet-grants';

/**
 * GET /api/merchants/[id]/users/[userId]
 * Get user by ID
 * 
 * Authorization: All roles with 'users.view' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.view' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> | { id: string; userId: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const merchantPublicId = parseInt(resolvedParams.id);
  const userPublicId = parseInt(resolvedParams.userId);
  
  return withPermissions(['users.view'])(async (request, { user, userScope }) => {
    try {
      if (isNaN(userPublicId)) {
        return NextResponse.json(ResponseBuilder.error('INVALID_INPUT'), { status: 400 });
      }

      // Validate merchant access (format, exists, association, scope)
      const validation = await validateMerchantAccess(merchantPublicId, user, userScope);
      if (!validation.valid) {
        return validation.error!;
      }
      const merchant = validation.merchant!;

      const foundUser = await db.users.findById(userPublicId);
      // The user must belong to this merchant and to the caller's scope
      // #1763 an OUTLET_ADMIN: users of every outlet of its grant
      const scope = await scopeWithGrant(user, userScope, db.userOutletGrants);
      if (!foundUser || foundUser.merchantId !== merchant.id || !canAccessUser(user, scope, foundUser)) {
        return NextResponse.json(ResponseBuilder.error('USER_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
      }

      // Note: Hard delete - if user doesn't exist, findById will return null and we handle it above

      return NextResponse.json({ success: true, data: await withManagedOutletIdsOne(toPublicUser(foundUser), db.userOutletGrants) });
    } catch (error) {
      console.error('Error fetching user:', error);
      return NextResponse.json(
        ResponseBuilder.error('INTERNAL_SERVER_ERROR'),
        { status: API.STATUS.INTERNAL_SERVER_ERROR }
      );
    }
  })(request);
}

/**
 * PUT /api/merchants/[id]/users/[userId]
 * Update user
 * 
 * Authorization: All roles with 'users.manage' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.manage' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> | { id: string; userId: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const merchantPublicId = parseInt(resolvedParams.id);
  const userPublicId = parseInt(resolvedParams.userId);
  
  return withPermissions(['users.manage'])(async (request, { user, userScope }) => {
    try {
      if (isNaN(userPublicId)) {
        return NextResponse.json(ResponseBuilder.error('INVALID_INPUT'), { status: 400 });
      }

      // Validate merchant access (format, exists, association, scope)
      const validation = await validateMerchantAccess(merchantPublicId, user, userScope);
      if (!validation.valid) {
        return validation.error!;
      }
      const merchant = validation.merchant!;

      const existing = await db.users.findById(userPublicId);
      // The user must belong to this merchant and to the caller's scope
      const scope = await scopeWithGrant(user, userScope, db.userOutletGrants);
      if (!existing || existing.merchantId !== merchant.id || !canAccessUser(user, scope, existing)) {
        return NextResponse.json(ResponseBuilder.error('USER_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
      }

      // Note: Hard delete - if user doesn't exist, findById will return null and we handle it above

      const body = await request.json();
      const parsed = userUpdateSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(ResponseBuilder.validationError(parsed.error.flatten()), { status: 400 });
      }
      if (parsed.data.role !== undefined && !canAssignRole(user, parsed.data.role, existing.role)) {
        return NextResponse.json(ResponseBuilder.error('FORBIDDEN'), { status: API.STATUS.FORBIDDEN });
      }
      // #682: a user who already has Nhân viên kho keeps it; giving it needs INVENTORY_ROLE_ENABLED=true
      if (parsed.data.role !== undefined && parsed.data.role !== existing.role && !isRoleAssignable(parsed.data.role)) {
        return NextResponse.json(ResponseBuilder.error('ROLE_NOT_AVAILABLE'), { status: 400 });
      }
      const placementAllowed = await isAllowedPlacement(
        user,
        scope,
        { merchantId: parsed.data.merchantId, outletId: parsed.data.outletId },
        (outletId) => db.outlets.findById(outletId)
      );
      if (!placementAllowed) {
        return NextResponse.json(ResponseBuilder.error('FORBIDDEN'), { status: API.STATUS.FORBIDDEN });
      }
      const updateData: any = { ...parsed.data };
      // Never store a plain password
      if (typeof updateData.password === 'string' && updateData.password.length > 0) {
        updateData.password = await hashPassword(updateData.password);
      } else {
        delete updateData.password;
      }
      // Moving to another merchant (ADMIN only), outlet and role changes (#443)
      // #1763 an OUTLET_ADMIN never moves a user to another outlet (old Android sends its own outletId on every edit)
      keepOutletOnUpdate(user.role, updateData);
      const access = await applyUserAccessChange(user, existing, updateData);
      if (!access.ok) {
        return NextResponse.json(ResponseBuilder.error(access.code), { status: access.status });
      }
      // #1763 extra outlets of an OUTLET_ADMIN (merchant / platform only); dropped when the user stops being one
      const final = afterUpdate(existing, updateData);
      const grant = await resolveGrantChange(
        {
          actorRole: user.role,
          requested: body?.managedOutletIds,
          finalRole: final.role,
          finalMerchantId: final.merchantId,
          finalOutletId: final.outletId,
          currentRole: existing.role ?? null,
          merchantChanged: final.merchantId !== (existing.merchantId ?? null),
        },
        (outletId) => db.outlets.findById(outletId)
      );
      if (!grant.ok) {
        return NextResponse.json(ResponseBuilder.error(grant.code), { status: grant.status });
      }
      const updatedUser = await db.users.update(userPublicId, updateData);
      if (grant.extras) await db.userOutletGrants.replaceExtraOutlets(existing.id, grant.extras);

      await createAuditHelper(prisma).logUpdate({
        entityType: 'User',
        entityId: String(userPublicId),
        entityName: updatedUser.email,
        oldValues: toPublicUser(existing),
        newValues: toPublicUser(updatedUser),
        description: access.accessChanged ? `User access changed: ${updatedUser.email}` : `User updated: ${updatedUser.email}`,
        context: buildUserAuditContext(request, user, userScope)
      }).catch((err) => console.error('Audit log update failed:', err));

      // A new merchant/outlet/role takes effect on the next sign-in
      if (access.accessChanged || (existing.isActive && updateData.isActive === false)) {
        await db.sessions.invalidateAllUserSessions(userPublicId);
      }

      return NextResponse.json({ success: true, data: await withManagedOutletIdsOne(toPublicUser(updatedUser), db.userOutletGrants) });
    } catch (error) {
      console.error('Error updating user:', error);
      return NextResponse.json(
        ResponseBuilder.error('INTERNAL_SERVER_ERROR'),
        { status: API.STATUS.INTERNAL_SERVER_ERROR }
      );
    }
  })(request);
}

/**
 * DELETE /api/merchants/[id]/users/[userId]
 * Delete user (soft delete)
 * 
 * Authorization: All roles with 'users.manage' permission can access
 * - Automatically includes: ADMIN, MERCHANT, OUTLET_ADMIN
 * - OUTLET_STAFF cannot access (does not have 'users.manage' permission)
 * - Single source of truth: ROLE_PERMISSIONS in packages/auth/src/core.ts
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> | { id: string; userId: string } }
) {
  // Resolve params (handle both Promise and direct object)
  const resolvedParams = await Promise.resolve(params);
  const merchantPublicId = parseInt(resolvedParams.id);
  const userPublicId = parseInt(resolvedParams.userId);
  
  return withPermissions(['users.manage'])(async (request, { user, userScope }) => {
    try {
      if (isNaN(userPublicId)) {
        return NextResponse.json(ResponseBuilder.error('INVALID_INPUT'), { status: 400 });
      }

      // Validate merchant access (format, exists, association, scope)
      const validation = await validateMerchantAccess(merchantPublicId, user, userScope);
      if (!validation.valid) {
        return validation.error!;
      }
      const merchant = validation.merchant!;

      const existing = await db.users.findById(userPublicId);
      // The user must belong to this merchant and to the caller's scope
      const scope = await scopeWithGrant(user, userScope, db.userOutletGrants);
      if (!existing || existing.merchantId !== merchant.id || !canAccessUser(user, scope, existing)) {
        return NextResponse.json(ResponseBuilder.error('USER_NOT_FOUND'), { status: API.STATUS.NOT_FOUND });
      }

      // Check if user is already soft deleted
      if (existing.deletedAt) {
        return NextResponse.json(
          ResponseBuilder.error('USER_ALREADY_DELETED'),
          { status: API.STATUS.CONFLICT }
        );
      }

      // Soft delete user (sets deletedAt and isActive = false)
      // This preserves order history (createdById remains) and frees up addon slot
      // Soft deleted users are automatically excluded from:
      // - User listing queries (deletedAt = null filter)
      // - Plan limit counts (deletedAt = null in getCurrentEntityCounts)
      // - Login attempts (deletedAt check in auth)
      
      // Invalidate all user sessions first
      await db.sessions.invalidateAllUserSessions(userPublicId);
      console.log(`🗑️ Invalidated all sessions for user ${userPublicId}`);

      // Soft delete user (preserves order history and frees addon slot)
      const deletedUser = await db.users.softDelete(userPublicId);

      return NextResponse.json({
        success: true,
        code: 'USER_DELETED_SUCCESS',
        message: 'User deleted successfully',
        data: toPublicUser(deletedUser)
      });
    } catch (error) {
      console.error('Error deleting user:', error);
      
      // Use unified error handling system
      const { response, statusCode } = handleApiError(error);
      return NextResponse.json(response, { status: statusCode });
    }
  })(request);
}