import { handleApiError, ResponseBuilder } from '@rentalshop/utils';
import { NextRequest, NextResponse } from 'next/server';
import { withAnyAuth } from '@rentalshop/auth/server';
import { db, getDefaultBankAccount } from '@rentalshop/database';
import { API, USER_ROLE, emailLanguageFor } from '@rentalshop/constants';
import { toPublicUser } from '../../../../lib/user-scope';
import { grantOf } from '../../../../lib/outlet-grants';
import { readOldAppsMode } from '../../../../lib/block-pricing-settings';
import { readShareOrderNote } from '../../../../lib/share-order-note-settings';
import { readPublicPriceMode } from '../../../../lib/public-price-mode';
import { merchantTimeZoneField } from '../../../../lib/shop-timezone';
import { merchantDepositField } from '../../../../lib/installments';
import { activeModuleKeysSafe } from '../../../../lib/merchant-modules';

/**
 * GET /api/users/profile
 * Get current user's profile
 */
export const GET = withAnyAuth(async (request: NextRequest, { user, userScope }) => {
  try {
    console.log('🔍 Profile API called');
    
    console.log('✅ Token verification result: Success', { id: user.id, role: user.role });

    // Get user profile with complete merchant and outlet data
    // Note: user.id is the id, we need to find by id
    console.log('🔍 Searching for user with id:', user.id);
    const userProfile = await db.users.findById(user.id);

    if (!userProfile) {
      console.log('❌ User not found with id:', user.id);
      return NextResponse.json(
        ResponseBuilder.error('USER_NOT_FOUND'),
        { status: API.STATUS.NOT_FOUND }
      );
    }

    console.log('✅ User profile found:', { 
      id: userProfile.id, 
      email: userProfile.email,
      firstName: userProfile.firstName,
      lastName: userProfile.lastName,
      phone: userProfile.phone,
      role: userProfile.role,
      hasMerchant: !!userProfile.merchant,
      hasOutlet: !!userProfile.outlet
    });
    
    console.log('🔍 Merchant data from DB:', {
      businessType: userProfile.merchant?.businessType,
      pricingType: userProfile.merchant?.pricingType,
      hasBusinessType: 'businessType' in (userProfile.merchant || {}),
      hasPricingType: 'pricingType' in (userProfile.merchant || {}),
      merchantKeys: Object.keys(userProfile.merchant || {})
    });

    // Transform user data to include complete merchant and outlet information
    const transformedUser = {
      ...toPublicUser(userProfile),
      // Direct IDs for quick access
      merchantId: userProfile.merchant?.id,
      outletId: userProfile.outlet?.id,
      // Complete merchant object with all business info including pricingConfig
      merchant: userProfile.merchant ? {
        id: userProfile.merchant.id,
        name: userProfile.merchant.name,
        email: userProfile.merchant.email,
        phone: userProfile.merchant.phone,
        address: userProfile.merchant.address,
        city: userProfile.merchant.city,
        state: userProfile.merchant.state,
        zipCode: userProfile.merchant.zipCode,
        country: userProfile.merchant.country,
        businessType: userProfile.merchant.businessType,
        pricingType: userProfile.merchant.pricingType,
        taxId: userProfile.merchant.taxId,
        website: userProfile.merchant.website,
        description: userProfile.merchant.description,
        tenantKey: userProfile.merchant.tenantKey, // Include tenantKey for referral code
        // #518 "Cho tạo đơn khi trùng lịch" (additive; true = no availability check on save)
        allowOverlappingOrders: (userProfile.merchant as { allowOverlappingOrders?: boolean }).allowOverlappingOrders !== false,
        // #1124 "Nhận đặt online" (additive; false when off or missing)
        onlineBookingEnabled: (userProfile.merchant as { onlineBookingEnabled?: boolean }).onlineBookingEnabled === true,
        // #1174 "Hiện giá trên trang shop" (additive; true when missing so old shops keep showing prices)
        showPublicPrice: (userProfile.merchant as { showPublicPrice?: boolean }).showPublicPrice !== false,
        // #1646 "Hiện còn / hết trên lịch đặt thuê" (additive; false when off or missing)
        showPublicStock: (userProfile.merchant as { showPublicStock?: boolean }).showPublicStock === true,
        // #1710 "Cách tính giá" of the public page (additive; null when not chosen = the page as before)
        publicPriceMode: readPublicPriceMode((userProfile.merchant as { settings?: unknown }).settings),
        // #1189 "Với app cũ" for day-block prices (additive; 'recompute' when unset)
        blockPricing: { oldApps: readOldAppsMode((userProfile.merchant as { settings?: unknown }).settings) },
        // #1344 "Hiện ghi chú đơn trên ảnh chia sẻ" (additive; false when unset, readable by every role)
        shareOrderNote: readShareOrderNote((userProfile.merchant as { settings?: unknown }).settings),
        // #1539 shop language for emails (additive; 'vi' when unset)
        language: emailLanguageFor(userProfile.merchant as { country?: unknown; language?: unknown }), // #1648 the language the emails go out in (follows the country)
        // #567 shop time zone (additive; missing = Asia/Ho_Chi_Minh for every client)
        ...merchantTimeZoneField(userProfile.merchant),
        // #1199 "Cách thu cọc" (additive)
        ...merchantDepositField(userProfile.merchant),
        // #907 active feature modules (additive; [] when none)
        modules: await activeModuleKeysSafe(userProfile.merchant.id),
        isActive: userProfile.merchant.isActive,
        planId: userProfile.merchant.planId,
        totalRevenue: userProfile.merchant.totalRevenue,
        createdAt: userProfile.merchant.createdAt?.toISOString() || null,
        lastActiveAt: userProfile.merchant.lastActiveAt?.toISOString() || null,
      } : undefined,
      // Complete outlet object with all outlet info  
      outlet: userProfile.outlet ? {
        id: userProfile.outlet.id,
        name: userProfile.outlet.name,
        address: userProfile.outlet.address,
        phone: userProfile.outlet.phone,
        description: userProfile.outlet.description,
        isActive: userProfile.outlet.isActive,
        isDefault: userProfile.outlet.isDefault,
        printBankQr: userProfile.outlet.printBankQr ?? false, // #628
        createdAt: userProfile.outlet.createdAt?.toISOString() || null,
        merchant: userProfile.outlet.merchant ? {
          id: userProfile.outlet.merchant.id,
          name: userProfile.outlet.merchant.name,
        } : undefined,
        // Get default bank account for outlet
        defaultBankAccount: userProfile.outlet.id ? await getDefaultBankAccount(userProfile.outlet.id) : undefined,
      } : undefined,
    };

    // #1763 the outlets a signed-in OUTLET_ADMIN manages users in; #1829 the outlets a staff / kho user works in; #1831 the
    // switcher of all three lists enabled outlets only (additive; other roles get nothing)
    if ((userProfile.role === USER_ROLE.OUTLET_ADMIN || userProfile.role === USER_ROLE.OUTLET_STAFF || userProfile.role === USER_ROLE.OUTLET_INVENTORY) && userProfile.outlet?.id) {
      const extras = (await db.userOutletGrants.extraOutletIds([userProfile.id])).get(userProfile.id) ?? [];
      const managedOutletIds = grantOf(userProfile.outlet.id, extras);
      Object.assign(transformedUser, {
        managedOutletIds,
        managedOutlets: extras.length > 0
          ? await db.userOutletGrants.outletNames(managedOutletIds, { activeOnly: true })
          : [{ id: userProfile.outlet.id, name: userProfile.outlet.name }],
      });
    }

    console.log('Profile API - User data:', {
      userId: user.id,
      role: userProfile.role,
      firstName: userProfile.firstName,
      lastName: userProfile.lastName,
      phone: userProfile.phone,
      merchantId: userProfile.merchant?.id,
      outletId: userProfile.outlet?.id,
      hasMerchant: !!userProfile.merchant,
      hasOutlet: !!userProfile.outlet,
      merchantName: userProfile.merchant?.name,
      outletName: userProfile.outlet?.name
    });
    
    console.log('Profile API - Transformed user data:', {
      id: transformedUser.id,
      email: transformedUser.email,
      firstName: transformedUser.firstName,
      lastName: transformedUser.lastName,
      phone: transformedUser.phone,
      role: transformedUser.role
    });

    console.log('✅ Returning user profile data');
    return NextResponse.json({
      success: true,
      data: transformedUser,
    });
  } catch (error) {
    console.error('❌ Error fetching user profile:', error);
    return NextResponse.json(
      ResponseBuilder.error('INTERNAL_SERVER_ERROR'),
      { status: API.STATUS.INTERNAL_SERVER_ERROR }
    );
  }
});

/**
 * PUT /api/users/profile
 * Update current user's profile
 */
export const PUT = withAnyAuth(async (request: NextRequest, context: any) => {
  const { user, userScope } = context;
  try {

    const body = await request.json();
    
    // Validate input - email updates are disabled for security
    const { firstName, lastName, phone } = body;
    
    // Only allow updating certain fields (email is disabled)
    const updateData: any = {};
    if (firstName && firstName.trim()) updateData.firstName = firstName.trim();
    if (lastName && lastName.trim()) updateData.lastName = lastName.trim();
    
    // Only update phone if it has a value (don't overwrite with null)
    if (phone && phone.trim()) {
      updateData.phone = phone.trim();
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        ResponseBuilder.error('NO_VALID_FIELDS'),
        { status: 400 }
      );
    }

    // Validate phone uniqueness if phone is being updated
    if (updateData.phone) {
      // Get the current user's merchant ID from database
      const currentUser = await db.users.findById(user.id);

      // Build the where clause for phone uniqueness check
      const whereClause: any = {
        phone: updateData.phone,
        id: { not: user.id }, // Exclude current user
      };

      // For admin users (merchantId is null), check globally
      // For other users, check within their merchant
      if (currentUser?.merchantId) {
        whereClause.merchantId = currentUser.merchantId;
      } else if (currentUser?.role === USER_ROLE.ADMIN) {
        // Admin users can have unique phone numbers globally
        // No additional filter needed
      } else {
        // For users without merchant, check globally
        whereClause.merchantId = null;
      }

      const existingUserWithPhone = await db.users.findFirst(whereClause);

      if (existingUserWithPhone) {
        const scopeMessage = currentUser?.role === USER_ROLE.ADMIN 
          ? 'globally' 
          : 'in your organization';
        return NextResponse.json(
          ResponseBuilder.error('PHONE_EXISTS'),
          { status: 400 }
        );
      }
    }

    // Update user profile using id
    // Note: user.id is already the id (number) from the JWT token
    console.log('🔄 Updating user profile:', {
      userId: user.id,
      updateData,
      userRole: user.role,
      merchantId: user.merchant?.id
    });

    const updatedUser = await db.users.update(user.id, updateData);

    console.log('✅ Profile updated successfully:', {
      userId: updatedUser.id,
      firstName: updatedUser.firstName,
      lastName: updatedUser.lastName,
      phone: updatedUser.phone
    });

    // Transform user data to match GET profile response format
    const transformedUser = {
      ...toPublicUser(updatedUser),
      // Direct IDs for quick access
      merchantId: updatedUser.merchant?.id,
      outletId: updatedUser.outlet?.id,
      // Complete merchant object with all business info
      merchant: updatedUser.merchant ? {
        id: updatedUser.merchant.id,
        name: updatedUser.merchant.name,
      } : undefined,
      // Complete outlet object with all outlet info  
      outlet: updatedUser.outlet ? {
        id: updatedUser.outlet.id,
        name: updatedUser.outlet.name,
      } : undefined,
    };

    return NextResponse.json(
      ResponseBuilder.success('PROFILE_UPDATED_SUCCESS', transformedUser)
    );
  } catch (error) {
    console.error('❌ Error updating user profile:', error);
    console.error('Error details:', {
      code: 'INTERNAL_SERVER_ERROR',
      message: error instanceof Error ? error.message : 'Unknown error',
      stack: error instanceof Error ? error.stack : undefined,
    });
    
    return NextResponse.json(
      ResponseBuilder.error('UPDATE_PROFILE_FAILED'),
      { status: API.STATUS.INTERNAL_SERVER_ERROR }
    );
  }
}); 
