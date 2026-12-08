'use client'

import '../lists.css';
import React, { useState, useCallback, useMemo } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { SubscriptionList,
  SubscriptionForm,
  SubscriptionEditDialog,
  PageWrapper,
  PageHeader,
  PageTitle,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  ConfirmationDialogWithReason,
  useToast } from '@rentalshop/ui';
import { 
  subscriptionsApi,
  merchantsApi,
  plansApi
} from '@rentalshop/utils';
import { 
  Plus, 
  Download,
  Filter,
  CreditCard,
  Check,
  Clock,
  X
} from 'lucide-react';
import { useApiError, useSubscriptionsData } from '@rentalshop/hooks';
import type { Subscription, Plan, Merchant, BillingInterval } from '@rentalshop/types';

/**
 * ✅ MODERN SUBSCRIPTIONS PAGE (URL State Pattern)
 * 
 * Architecture:
 * ✅ URL params as single source of truth
 * ✅ Clean data fetching with useSubscriptionsData hook
 * ✅ Request deduplication with useDedupedApi
 */
export default function SubscriptionsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toastSuccess, toastError, toastWarning } = useToast();
  const { translateError } = useApiError();

  // ============================================================================
  // URL PARAMS - Single Source of Truth
  // ============================================================================
  
  const page = parseInt(searchParams.get('page') || '1');
  const limit = parseInt(searchParams.get('limit') || '20');
  const search = searchParams.get('q') || '';
  const planId = searchParams.get('planId') || '';
  const status = searchParams.get('status') || '';
  const bucket = searchParams.get('bucket') || '';
  const listFilter = bucket || status;

  // ============================================================================
  // DIALOG STATES
  // ============================================================================
  
  const [plans, setPlans] = useState<Plan[]>([]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [selectedSubscription, setSelectedSubscription] = useState<Subscription | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationDialog, setConfirmationDialog] = useState<{
    open: boolean;
    type: 'cancel' | 'changePlan';
    subscription: Subscription | null;
    data?: any;
  }>({
    open: false,
    type: 'cancel',
    subscription: null
  });

  // ============================================================================
  // DATA FETCHING - Clean & Simple with Deduplication
  // ============================================================================
  
  const filters = useMemo(() => ({
    page,
    limit,
    offset: (page - 1) * limit,
    ...(search && { search }),
    ...(planId && { plan: planId, planId: parseInt(planId) }),
    ...(status && { status }),
    ...(bucket && { bucket })
  }), [page, limit, search, planId, status, bucket]);

  const { data, loading, error, refetch } = useSubscriptionsData({ filters });
  
  console.log('📊 Subscriptions Page - Data state:', {
    hasData: !!data,
    subscriptionsCount: data?.subscriptions?.length || 0,
    loading,
    error: error?.message
  });

  // Fetch plans and merchants for forms
  React.useEffect(() => {
    const fetchFormData = async () => {
      try {
        const [plansResult, merchantsResult] = await Promise.all([
          plansApi.getPlans(),
          merchantsApi.getMerchants()
        ]);

        if (plansResult.success && plansResult.data) {
          const plansData = Array.isArray(plansResult.data) ? plansResult.data : plansResult.data.plans || [];
          setPlans(plansData);
        }

        if (merchantsResult.success && merchantsResult.data) {
          const merchantsData = merchantsResult.data.merchants || [];
          setMerchants(merchantsData);
        }
      } catch (error) {
        console.error('Error fetching form data:', error);
      }
    };

    fetchFormData();
  }, []);

  // ============================================================================
  // URL UPDATE HELPER
  // ============================================================================
  
  const updateURL = useCallback((updates: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams(searchParams.toString());
    
    Object.entries(updates).forEach(([key, value]) => {
      // Special handling for page: always set it, even if it's 1
      if (key === 'page') {
        const pageNum = typeof value === 'number' ? value : parseInt(String(value || '0'));
        if (pageNum > 0) {
          params.set(key, pageNum.toString());
        } else {
          params.delete(key);
        }
      } else if (value && value !== '') {
        params.set(key, value.toString());
      } else {
        params.delete(key);
      }
    });
    
    const newURL = `${pathname}?${params.toString()}`;
    router.push(newURL, { scroll: false });
  }, [pathname, router, searchParams]);

  // ============================================================================
  // HANDLERS
  // ============================================================================
  
  const handlePageChange = useCallback((newPage: number) => {
    updateURL({ page: newPage });
  }, [updateURL]);

  const handleLimitChange = useCallback((newLimit: number) => {
    updateURL({ limit: newLimit, page: 1 });
  }, [updateURL]);

  const handleView = useCallback((subscription: Subscription) => {
    router.push(`/subscriptions/${subscription.id}`);
  }, [router]);

  const handleEdit = useCallback((subscription: Subscription) => {
    setSelectedSubscription(subscription);
    setShowEditDialog(true);
  }, []);

  const handleEditSave = useCallback(async (editData: any) => {
    try {
      setSubmitting(true);
      console.log('Updating subscription with data:', editData);
      
      await refetch(); // Refresh data
      
      setShowEditDialog(false);
      setSelectedSubscription(null);
      
      toastSuccess(
        'Subscription Updated',
        'Subscription has been updated successfully'
      );
    } catch (error) {
      console.error('Failed to update subscription:', error);
      toastError(
        'Update Failed',
        'Failed to update subscription. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }, [refetch, toastSuccess, toastError]);

  const handleCancel = useCallback((subscription: Subscription) => {
    setConfirmationDialog({
      open: true,
      type: 'cancel',
      subscription
    });
  }, []);

  // The change-plan dialog already collects reason and payment; the API answer (or its error) goes back to the dialog.
  const handleChangePlan = useCallback(async (
    subscription: Subscription,
    newPlanId: number,
    interval: BillingInterval,
    _startDate?: Date,
    reason?: string,
    sendEmail?: boolean,
    _customPrice?: number,
    payment?: { method: string; transactionId: string; reference?: string }
  ): Promise<{ success: boolean; message?: string }> => {
    try {
      const result = await subscriptionsApi.changePlan(subscription.id, newPlanId, {
        billingInterval: interval,
        reason,
        sendEmail,
        method: payment?.method,
        transactionId: payment?.transactionId,
        reference: payment?.reference,
      });
      if (result.success) {
        await refetch();
        toastSuccess('Operation Successful', 'Subscription plan changed successfully');
        return { success: true };
      }
      // The API sends a code (e.g. PLAN_CHANGE_REMOVE_OUTLET_ADDONS, #870): show its translation
      return { success: false, message: translateError(result) || 'The plan could not be changed.' };
    } catch (error: any) {
      return { success: false, message: error?.message || 'The plan could not be changed.' };
    }
  }, [refetch, toastSuccess, translateError]);

  const handleConfirmationConfirm = useCallback(async (reason: string) => {
    const { type, subscription, data: confirmData } = confirmationDialog;
    if (!subscription) return;

    setConfirmationDialog({ open: false, type: 'cancel', subscription: null });

    try {
      let result;
      
      switch (type) {
        case 'cancel':
          result = await subscriptionsApi.cancel(subscription.id, reason);
          break;
        case 'changePlan':
          result = await subscriptionsApi.changePlan(subscription.id, confirmData.newPlanId, {
            billingInterval: confirmData.interval,
            reason,
          });
          break;
        default:
          return;
      }
      
      if (result.success) {
        await refetch(); // Refresh data
        toastSuccess(
          'Operation Successful',
          `Subscription ${type === 'cancel' ? 'cancelled' : 'plan changed'} successfully`
        );
      } else {
        toastError(
          'Operation Failed',
          result.message || `Failed to ${type} subscription`
        );
      }
    } catch (error) {
      console.error(`Error ${type}ing subscription:`, error);
      toastError(
        'Operation Failed',
        `Error ${type}ing subscription. Please try again.`
      );
    }
  }, [confirmationDialog, refetch, toastSuccess, toastError]);

  const handleConfirmationCancel = useCallback(() => {
    setConfirmationDialog({ open: false, type: 'cancel', subscription: null });
  }, []);

  const handleExtend = useCallback(async (subscription: Subscription, data: {
    newEndDate: Date;
    amount: number;
    method: string;
    description?: string;
    sendEmail?: boolean;
    correction?: boolean;
  }) => {
    try {
      setSubmitting(true);
      const result = await subscriptionsApi.extend(subscription.id, {
        newEndDate: data.newEndDate,
        amount: data.amount,
        method: data.method,
        description: data.description,
        ...(data.correction ? { correction: true } : {})
      });

      if (result.success) {
        await refetch(); // Refresh data
        if (data.correction) {
          toastSuccess('End Date Corrected', 'The subscription end date was moved back');
        } else {
          toastSuccess(
            'Subscription Extended',
            'Subscription has been extended successfully'
          );
        }
      }
      // Error automatically handled by useGlobalErrorHandler
    } catch (error) {
      // Error automatically handled by useGlobalErrorHandler
      console.error('Error extending subscription:', error);
    } finally {
      setSubmitting(false);
    }
  }, [refetch, toastSuccess]);

  const handleReactivate = useCallback(async (subscription: Subscription) => {
    try {
      setSubmitting(true);
      const result = await subscriptionsApi.resume(subscription.id, {
        reason: 'Subscription reactivated by admin'
      });

      if (result.success) {
        await refetch(); // Refresh data
        toastSuccess(
          'Subscription Reactivated',
          'Subscription has been reactivated successfully'
        );
      }
      // Error automatically handled by useGlobalErrorHandler
    } catch (error) {
      // Error automatically handled by useGlobalErrorHandler
      console.error('Error reactivating subscription:', error);
    } finally {
      setSubmitting(false);
    }
  }, [refetch, toastSuccess]);

  const handleCreateNew = useCallback(() => {
    setShowCreateDialog(true);
  }, []);

  const handleCreateSubmit = useCallback(async (createData: any) => {
    try {
      setSubmitting(true);
      
      const result = await subscriptionsApi.create(createData);

      if (result.success) {
        setShowCreateDialog(false);
        await refetch(); // Refresh data
        toastSuccess(
          'Subscription Created',
          'New subscription has been created successfully'
        );
      } else {
        toastError(
          'Creation Failed',
          result.message || 'Failed to create subscription'
        );
      }
    } catch (error) {
      console.error('Error creating subscription:', error);
      toastError(
        'Creation Failed',
        'Error creating subscription. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }, [refetch, toastSuccess, toastError]);

  const handleCreateCancel = useCallback(() => {
    setShowCreateDialog(false);
  }, []);

  // ============================================================================
  // TRANSFORM DATA FOR UI
  // ============================================================================

  const subscriptions = data?.subscriptions || [];
  const totalSubscriptions = data?.total || 0;
  const currentPageFromData = data?.currentPage || data?.page || page;
  const limitFromData = data?.limit || limit;
  
  console.log('📊 Subscriptions Page - Pagination state:', {
    totalSubscriptions,
    currentPageFromData,
    limitFromData,
    totalPages: data?.totalPages || Math.ceil(totalSubscriptions / limitFromData),
    shouldShowPagination: totalSubscriptions > limitFromData
  });

  // Transform subscriptions for UI
  const uiSubscriptions: Subscription[] = useMemo(() => {
    return subscriptions.map((apiSub: any) => ({
      id: apiSub.id,
      merchantId: apiSub.merchantId,
      planId: apiSub.planId,
      status: apiSub.status as any,
      billingInterval: apiSub.billingInterval || apiSub.interval || 'month',
      currentPeriodStart: new Date(apiSub.currentPeriodStart || apiSub.startDate),
      currentPeriodEnd: new Date(apiSub.currentPeriodEnd || apiSub.endDate || new Date()),
      amount: apiSub.amount,
      createdAt: new Date(apiSub.createdAt),
      updatedAt: new Date(apiSub.updatedAt),
      merchant: apiSub.merchant || {
        id: apiSub.merchantId,
        name: 'Unknown Merchant',
        email: ''
      },
      plan: apiSub.plan || {
        id: apiSub.planId,
        name: 'Unknown Plan',
        description: '',
        basePrice: apiSub.amount || 0,
        currency: 'VND',
        trialDays: 0,
        limits: { outlets: 0, users: 0, products: 0, customers: 0, orders: 0 },
        features: [],
        isActive: true,
        isPopular: false,
        sortOrder: 0,
        pricing: { monthly: { price: 0, discount: 0, savings: 0 }, quarterly: { price: 0, discount: 0, savings: 0 }, yearly: { price: 0, discount: 0, savings: 0 } },
        createdAt: new Date(),
        updatedAt: new Date()
      }
    }));
  }, [subscriptions]);

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <PageWrapper spacing="none" className="admin-list h-full flex flex-col px-2 sm:px-4 pt-4 pb-0 min-h-0">
      <PageHeader className="flex-shrink-0">
        <div className="flex flex-col sm:flex-row justify-between items-start gap-3">
          <div>
            <PageTitle subtitle="Manage merchant subscriptions with modern pricing tiers (Monthly, Quarterly, Yearly)">
              Subscription Management
            </PageTitle>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button 
              variant="outline"
              onClick={() => {/* Export functionality */}}
            >
              <Download className="w-4 h-4 mr-2" />
              Export
            </Button>
            <Button 
              variant="outline" 
              onClick={() => router.push('/plans')}
            >
              <Filter className="w-4 h-4 mr-2" />
              Manage Plans
            </Button>
            <Button onClick={handleCreateNew}>
              <Plus className="w-4 h-4 mr-2" />
              Create Subscription
            </Button>
          </div>
        </div>
      </PageHeader>

      {/* Compact Stats Section */}
      <div className="flex-shrink-0 mt-3">
        {/* Compact Stats Cards - Horizontal layout to save vertical space */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="border">
            <CardContent className="p-3">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-xs font-medium text-gray-600 mb-0.5">Total</p>
                  <p className="text-lg font-bold">{totalSubscriptions}</p>
                </div>
                <CreditCard className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              </div>
            </CardContent>
          </Card>
          <Card className="border">
            <CardContent className="p-3">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-xs font-medium text-gray-600 mb-0.5">Active</p>
                  <p className="text-lg font-bold text-green-600">
                    {uiSubscriptions.filter(s => String(s.status).toLowerCase() === 'active').length}
                  </p>
                </div>
                <Check className="h-4 w-4 text-green-600 flex-shrink-0" />
              </div>
            </CardContent>
          </Card>
          <Card className="border">
            <CardContent className="p-3">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-xs font-medium text-gray-600 mb-0.5">Trial</p>
                  <p className="text-lg font-bold text-blue-700">
                    {uiSubscriptions.filter(s => String(s.status).toLowerCase() === 'trial').length}
                  </p>
                </div>
                <Clock className="h-4 w-4 text-blue-700 flex-shrink-0" />
              </div>
            </CardContent>
          </Card>
          <Card className="border">
            <CardContent className="p-3">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-xs font-medium text-gray-600 mb-0.5">Cancelled</p>
                  <p className="text-lg font-bold text-red-600">
                    {uiSubscriptions.filter(s => String(s.status).toLowerCase() === 'cancelled').length}
                  </p>
                </div>
                <X className="h-4 w-4 text-red-600 flex-shrink-0" />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Search and Filters - In Card */}
      <Card className="shadow-sm border-border mt-3">
        <CardContent className="pt-4 pb-4">
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
            {/* Search Merchant Name */}
            <div className="flex-1 min-w-0 sm:min-w-[200px]">
              <input
                type="text"
                defaultValue={search}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    updateURL({ q: (e.target as HTMLInputElement).value, page: 1 });
                  }
                }}
                placeholder="Search by merchant name... (Enter to search)"
                className="w-full px-3 py-2 border border-border rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            
            {/* Filter by Plan */}
            <div className="w-full sm:w-64">
              <select
                value={planId}
                onChange={(e) => updateURL({ planId: e.target.value, page: 1 })}
                className="w-full px-3 py-2 border border-border rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
              >
                <option value="">All Plans</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Dashboard tile buckets + DB status (#1180) */}
            <div className="w-full sm:w-56">
              <select
                value={listFilter}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value === 'expiring' || value === 'expired') {
                    updateURL({ bucket: value, status: '', page: 1 });
                  } else {
                    updateURL({ status: value, bucket: '', page: 1 });
                  }
                }}
                className="w-full px-3 py-2 border border-border rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                aria-label="Filter by subscription status"
              >
                <option value="">All statuses</option>
                <option value="TRIAL">Trial</option>
                <option value="ACTIVE">Active</option>
                <option value="expiring">Expiring soon</option>
                <option value="expired">Period ended</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
            
            {/* Clear Filters Button */}
            {(search || planId || status || bucket) && (
              <Button
                variant="outline"
                onClick={() => updateURL({ q: '', planId: '', status: '', bucket: '', page: 1 })}
              >
                Clear Filters
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Scrollable Table Section */}
      <div className="flex-1 min-h-0 overflow-auto mt-3">
        <SubscriptionList
          subscriptions={uiSubscriptions}
          plans={plans}
          merchants={merchants}
          onView={handleView}
          onEdit={handleEdit}
          onCancel={handleCancel}
          onChangePlan={handleChangePlan}
          onExtend={handleExtend}
          onReactivate={handleReactivate}
          loading={loading}
          total={totalSubscriptions}
          limit={limitFromData}
          currentPage={currentPageFromData}
          onPageChange={handlePageChange}
          onLimitChange={handleLimitChange}
        />
      </div>

      {/* Create Subscription Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create New Subscription</DialogTitle>
            <DialogDescription>
              Create a new subscription for a merchant. Fill in the details below.
            </DialogDescription>
          </DialogHeader>
          
          <SubscriptionForm
            plans={plans}
            merchants={merchants}
            onSubmit={handleCreateSubmit}
            onCancel={handleCreateCancel}
            loading={submitting}
            mode="create"
            title=""
            submitText="Create Subscription"
          />
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog with Reason */}
      <ConfirmationDialogWithReason
        open={confirmationDialog.open}
        onOpenChange={(open) => setConfirmationDialog(prev => ({ ...prev, open }))}
        type={confirmationDialog.type === 'cancel' ? 'warning' : 'info'}
        title={
          confirmationDialog.type === 'cancel' ? 'Cancel Subscription' :
          'Change Subscription Plan'
        }
        description={
          confirmationDialog.type === 'cancel' ? 
            `Are you sure you want to cancel this subscription for ${confirmationDialog.subscription?.merchant?.name || 'this merchant'}? This action cannot be undone and will stop billing at the current period.` :
            `Are you sure you want to change the subscription plan for ${confirmationDialog.subscription?.merchant?.name || 'this merchant'}? This will update the billing and may affect the subscription amount.`
        }
        confirmText={
          confirmationDialog.type === 'cancel' ? 'Cancel Subscription' :
          'Change Plan'
        }
        onConfirm={handleConfirmationConfirm}
        onCancel={handleConfirmationCancel}
        isLoading={submitting}
        reasonLabel="Reason"
        reasonPlaceholder={
          confirmationDialog.type === 'cancel' ? 
            'Enter reason for cancelling this subscription...' : 
            'Enter reason for changing this subscription plan...'
        }
        requireReason={true}
      />

      {/* Edit Subscription Dialog */}
      <SubscriptionEditDialog
        subscription={selectedSubscription}
        plans={plans}
        merchants={merchants}
        isOpen={showEditDialog}
        onClose={() => {
          setShowEditDialog(false);
          setSelectedSubscription(null);
        }}
        onSave={handleEditSave}
        loading={submitting}
      />
    </PageWrapper>
  );
}
