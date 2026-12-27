"use client";

import React, { useState, useEffect, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Button,
  Input,
  Label,
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@rentalshop/ui';
import { formatDate, formatCurrency, Card, CardContent } from '@rentalshop/ui';
import { ResponsiveDialogFooter, DetailsToggle } from './ResponsiveDialogFooter';
import { Calendar, Loader2, Package } from 'lucide-react';
import type { Subscription, BillingInterval } from '@rentalshop/types';
import { subscriptionsApi } from '@rentalshop/utils';
import type { AddonExtensionLine } from '@rentalshop/utils';
import { addonLineLabel, addonLineStatus, addonLinesNote, addonFormulaSteps } from './extend-addon-lines';
import { BILLING_CYCLES_ARRAY } from '@rentalshop/constants';
import {
  extensionEndKeyForMonths,
  defaultCustomExtensionKey,
  extensionEndInstant,
  isEndCorrection,
  correctionDaysRemoved,
  correctionMinKey,
} from './subscription-dates';
import { todayShopKey } from '../../Availability/availability-days';
// Type assertion for calculateExtensionPrice (newly added function)
const api = subscriptionsApi as typeof subscriptionsApi & {
  calculateExtensionPrice: (id: number, newEndDate: Date | string, options?: { billingInterval?: string }) => Promise<any>;
};

interface SubscriptionExtendDialogEnhancedProps {
  subscription: Subscription | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (subscription: Subscription, data: {
    newEndDate: Date;
    amount: number;
    method: string;
    description?: string;
    sendEmail?: boolean;
    /** #1741 the end moves back (a past day included): no money, no email */
    correction?: boolean;
  }) => void;
  loading?: boolean;
}

/** Methods that grant the time for free: no Payment, nothing in the Plan revenue */
const FREE_METHODS = ['ADMIN_EXTENSION', 'COMPENSATION'];

const EXTENSION_METHODS = [
  { value: 'MANUAL_EXTENSION', label: 'Manual Extension' },
  { value: 'PAYMENT_RECEIVED', label: 'Payment Received' },
  { value: 'ADMIN_EXTENSION', label: 'Admin Extension' },
  { value: 'COMPENSATION', label: 'Compensation' }
];

type BillingCycleConfig = {
  value: BillingInterval;
  label: string;
  months: number;
  discount: number;
  description: string;
};

export function SubscriptionExtendDialogEnhanced({
  subscription,
  isOpen,
  onClose,
  onConfirm,
  loading = false
}: SubscriptionExtendDialogEnhancedProps) {
  const [extensionMode, setExtensionMode] = useState<'period' | 'custom'>('period');
  // Phone only: the calculation steps stay closed until asked for
  const [showDetails, setShowDetails] = useState(false);
  const detailsCls = showDetails ? '' : 'max-md:hidden';
  const [billingPeriod, setBillingPeriod] = useState<BillingInterval>('monthly');
  const [newEndDate, setNewEndDate] = useState('');
  const [method, setMethod] = useState('MANUAL_EXTENSION');
  const [description, setDescription] = useState('');
  const [sendEmail, setSendEmail] = useState<boolean>(true);
  const [calculating, setCalculating] = useState(false);
  const [calculation, setCalculation] = useState<{
    extensionDays: number;
    extensionPrice: number;
    currency: string;
    currentPeriodDays?: number;
    usedDays?: number;
    remainingDays?: number;
    periodPrice?: number;
    dailyPrice?: number;
    usedValue?: number;
    remainingValue?: number;
    totalPrice?: number;
    /** #870 the add-on part of the total */
    addonPrice?: number;
    /** #1841 each add-on: price for this extension, renews or ends (reason, date) */
    addonLines?: AddonExtensionLine[];
    breakdown?: {
      currentPlan: {
        name: string;
        periodStart: string;
        periodEnd: string;
        periodDays: number;
        usedDays: number;
        remainingDays: number;
        periodPrice: number;
        usedValue: number;
        remainingValue: number;
        dailyPrice: number;
      };
      extension: {
        days: number;
        price: number;
      };
      total: number;
    };
    formula?: {
      step1?: string;
      step2?: string;
      step3?: string;
      calculation?: string;
      withRemaining?: string | null;
    };
  } | null>(null);
  const [manualPrice, setManualPrice] = useState<string>('');
  // True once the admin types a price; until then the input follows every recalculation (cycle / end date change, #779)
  const priceEditedRef = useRef(false);
  const editManualPrice = (value: string) => {
    priceEditedRef.current = value.trim() !== '';
    setManualPrice(value);
  };
  // New end day (Vietnam key) = Vietnam day of the current end + the billing period's months, clamped to the end
  // of the month (31 Jan + 1 month = 28/29 Feb). Browser-local month math lost or gained a day (#578 ADM-5).
  const endKeyFromPeriod = (interval: BillingInterval): string => {
    const cycleConfig = BILLING_CYCLES_ARRAY.find((c: BillingCycleConfig) => c.value === interval);
    return extensionEndKeyForMonths(subscription?.currentPeriodEnd, cycleConfig ? cycleConfig.months : 0);
  };

  // Initialize when dialog opens
  useEffect(() => {
    if (isOpen && subscription) {
      if (extensionMode === 'period') {
        // Calculate end date from billing period
        setNewEndDate(endKeyFromPeriod(billingPeriod));
      } else if (extensionMode === 'custom' && !newEndDate) {
        // Default to 30 days for custom mode (only if newEndDate is empty)
        setNewEndDate(defaultCustomExtensionKey(subscription.currentPeriodEnd));
      }
    }
  }, [isOpen, subscription, extensionMode]);

  // Update newEndDate when billing period changes (only in period mode)
  useEffect(() => {
    if (extensionMode === 'period' && subscription && billingPeriod && isOpen) {
      setNewEndDate(endKeyFromPeriod(billingPeriod));
    }
  }, [billingPeriod, extensionMode, subscription, isOpen]);

  // #1841 the add-on rows come with the price (calculate response `addonLines`), so they always match what is charged

  // Calculate price when newEndDate changes
  useEffect(() => {
    if (!subscription || !newEndDate || !isOpen) {
      setCalculation(null);
      return;
    }
    // #1741 an earlier day is a correction: nothing to charge, the extension price API would refuse it
    if (extensionMode === 'custom' && isEndCorrection(newEndDate, subscription.currentPeriodEnd)) {
      setCalculation(null);
      setCalculating(false);
      return;
    }

    const calculatePrice = async () => {
      try {
        setCalculating(true);
        const result = await api.calculateExtensionPrice(subscription.id, newEndDate, {
          billingInterval: billingPeriod,
        });

        if (result.success && result.data) {
          const finalPrice = result.data.totalPrice || result.data.extensionPrice;
          console.log('📊 Extension calculation result:', result.data);
          console.log('📊 Formula from API:', result.data.formula);
          
          // Build formula if API doesn't provide it
          let formula = result.data.formula;
          if (!formula || !formula.step1) {
            const data = result.data;
            const planName = subscription.plan?.name || 'Unknown';
            const currency = data.currency || 'VND';
            
            formula = {
              step1: data.usedDays && data.currentPeriodDays 
                ? `Current Plan (${planName}): ${data.usedDays} days used / ${data.currentPeriodDays} days = ${formatCurrency(data.usedValue || 0, currency as any)} used, ${data.remainingDays || 0} days remaining = ${formatCurrency(data.remainingValue || 0, currency as any)} remaining (still in use)`
                : undefined,
              step2: data.extensionDays && data.currentPeriodDays
                ? `Extension: ${data.extensionDays} days / ${data.currentPeriodDays} days × ${formatCurrency(data.periodPrice || 0, currency as any)} = ${formatCurrency(data.extensionPrice || 0, currency as any)}`
                : undefined,
              step3: data.totalPrice
                ? `Total: Extension Price = ${formatCurrency(data.extensionPrice || 0, currency as any)} (Remaining value ${formatCurrency(data.remainingValue || 0, currency as any)} continues to be used)`
                : undefined
            };
            console.log('📊 Generated formula:', formula);
          }
          
          setCalculation({
            extensionDays: result.data.extensionDays,
            extensionPrice: result.data.extensionPrice,
            currency: result.data.currency,
            currentPeriodDays: result.data.currentPeriodDays,
            usedDays: result.data.usedDays,
            remainingDays: result.data.remainingDays,
            periodPrice: result.data.periodPrice,
            dailyPrice: result.data.dailyPrice,
            usedValue: result.data.usedValue,
            remainingValue: result.data.remainingValue,
            totalPrice: result.data.totalPrice,
            addonPrice: result.data.addonPrice,
            addonLines: Array.isArray(result.data.addonLines) ? result.data.addonLines : undefined,
            breakdown: result.data.breakdown,
            formula: formula
          });
          // Auto-fill the price with the calculated total unless the admin typed one
          if (!priceEditedRef.current) {
            setManualPrice(String(finalPrice ?? 0));
          }
        }
      } catch (error) {
        console.error('Error calculating extension price:', error);
        setCalculation(null);
      } finally {
        setCalculating(false);
      }
    };

    // Debounce calculation
    const timeoutId = setTimeout(calculatePrice, 500);
    return () => clearTimeout(timeoutId);
  }, [subscription, newEndDate, billingPeriod, isOpen, extensionMode]);

  const handleSubmit = () => {
    if (!subscription || !newEndDate) return;
    // #1741 correction: the end moves back to 23:59:59.999 Vietnam time of the chosen day; no price, no email
    if (extensionMode === 'custom' && isEndCorrection(newEndDate, subscription.currentPeriodEnd)) {
      onConfirm(subscription, {
        newEndDate: extensionEndInstant(newEndDate),
        amount: 0,
        method: 'ADMIN_EXTENSION',
        description: description.trim() || undefined,
        sendEmail: false,
        correction: true,
      });
      return;
    }
    if (!calculation) return;
    
    // 23:59:59.999 Vietnam time of the chosen day (was 23:59:59 in the browser zone)
    const calculatedEndDate = extensionEndInstant(newEndDate);
    
    // Use manual price if provided, otherwise use calculated total price
    const finalPrice = manualPrice ? parseFloat(manualPrice) : (calculation.totalPrice || calculation.extensionPrice);
    
    const extensionData = {
      newEndDate: calculatedEndDate,
      amount: finalPrice,
      method,
      description: description.trim() || undefined,
      sendEmail
    };
    
    onConfirm(subscription, extensionData);
  };

  const handleClose = () => {
    setExtensionMode('period');
    setBillingPeriod('monthly');
    setNewEndDate('');
    setMethod('MANUAL_EXTENSION');
    setDescription('');
    setSendEmail(true);
    setCalculation(null);
    setManualPrice('');
    priceEditedRef.current = false;
    onClose();
  };

  if (!subscription) return null;

  // #1741 Custom Date takes any day from the period start on: a day before the base day (the current end, or today once it
  // has passed) corrects the end back instead of extending it.
  const minEndKey = correctionMinKey(subscription.currentPeriodStart);
  const correction = extensionMode === 'custom' && isEndCorrection(newEndDate, subscription.currentPeriodEnd);
  const correctionDays = correction ? correctionDaysRemoved(newEndDate, subscription.currentPeriodEnd) : 0;
  const correctionInPast = correction && newEndDate < todayShopKey();

  // #1841 add-on rows (a correction does not touch add-ons: no box), their note and the formula steps
  const addonLines: AddonExtensionLine[] = !correction && calculation?.addonLines ? calculation.addonLines : [];
  const money = (n: number) => formatCurrency(n, (calculation?.currency || 'VND') as Parameters<typeof formatCurrency>[1]);
  const addonSteps = calculation
    ? addonFormulaSteps(
        addonLines,
        {
          planPrice: calculation.extensionPrice,
          addonPrice: calculation.addonPrice ?? 0,
          totalPrice: calculation.totalPrice ?? calculation.extensionPrice,
        },
        money
      )
    : null;
  const addonNote = addonLinesNote(addonLines);
  const statusNow = new Date();

  const renderCalculationDetails = () =>
    calculation?.formula ? (
      <div className="pt-1 border-t border-gray-200 space-y-1">
        <div className={`text-[10px] text-gray-600 font-medium ${detailsCls}`}>Calculation Details:</div>
        <div className={`text-[10px] text-gray-500 space-y-0.5 ${detailsCls}`}>
          {calculation.formula.step1 && <div>1. {calculation.formula.step1}</div>}
          {calculation.formula.step2 && <div>2. {calculation.formula.step2}</div>}
          {addonSteps ? (
            <>
              <div data-testid="extend-formula-addons">3. {addonSteps.addons}</div>
              <div className="font-semibold text-gray-700" data-testid="extend-formula-total">4. {addonSteps.total}</div>
            </>
          ) : (
            calculation.formula.step3 && (
              <div className="font-semibold text-gray-700">3. {calculation.formula.step3}</div>
            )
          )}
          {!calculation.formula.step1 && calculation.formula.calculation && (
            <div className="font-mono text-[10px]">{calculation.formula.calculation}</div>
          )}
          {!calculation.formula.step1 && calculation.formula.withRemaining && (
            <div className="font-medium text-[10px]">{calculation.formula.withRemaining}</div>
          )}
        </div>
        <DetailsToggle open={showDetails} onToggle={() => setShowDetails(v => !v)} />
      </div>
    ) : null;

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="ar-dialog w-full max-w-[calc(100vw-1rem)] md:max-w-lg max-h-[90vh] flex flex-col overflow-hidden max-md:h-[var(--ar-vvh,100dvh)] max-md:max-h-[var(--ar-vvh,100dvh)] max-md:max-w-full max-md:overflow-y-hidden max-md:rounded-none max-md:border-0 max-md:top-[var(--ar-vvt,0px)] max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:p-4 max-md:pb-0 max-md:gap-3 max-md:[&>button]:right-1.5 max-md:[&>button]:top-1.5 max-md:[&>button]:p-3.5">
        <DialogHeader className="shrink-0 max-md:pr-10">
          <DialogTitle className="text-lg font-semibold flex items-center gap-2">
            <Calendar className="h-5 w-5 text-ar-primary" />
            Extend Subscription
          </DialogTitle>
          <DialogDescription className="text-sm">
            {subscription.plan?.name} • Ends {subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : 'N/A'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 flex-1 min-h-0 overflow-y-auto">
          {/* Extension Mode Toggle */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExtensionMode('period')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors max-md:min-h-11 max-md:flex-1 ${
                extensionMode === 'period'
                  ? 'bg-action-primary text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Quick Extend
            </button>
            <button
              type="button"
              onClick={() => setExtensionMode('custom')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors max-md:min-h-11 max-md:flex-1 ${
                extensionMode === 'custom'
                  ? 'bg-action-primary text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Custom Date
            </button>
          </div>

          {/* Billing Period or Custom Date */}
          {extensionMode === 'period' ? (
            <div className="space-y-3 max-md:flex max-md:flex-col max-md:gap-3 max-md:space-y-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-md:contents">
                <div className="space-y-1.5 max-md:order-1">
                  <Label htmlFor="billingPeriod" className="text-xs font-medium">
                    Billing Period *
                  </Label>
                  <Select value={billingPeriod} onValueChange={(value) => setBillingPeriod(value as BillingInterval)}>
                    <SelectTrigger id="billingPeriod" className="w-full text-sm max-md:min-h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BILLING_CYCLES_ARRAY.map((cycle: BillingCycleConfig) => (
                        <SelectItem key={cycle.value} value={cycle.value}>
                          {cycle.label} {cycle.discount > 0 && `(${cycle.discount}% off)`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                
                {/* Extension Price - Editable */}
                <div className="space-y-1.5 max-md:order-3">
                  <Label htmlFor="extensionPrice" className="text-xs font-medium">
                    Extension Price *
                    {FREE_METHODS.includes(method) && (
                      <span className="ml-2 text-[10px] font-normal text-muted-foreground">Not charged</span>
                    )}
                  </Label>
                  {calculating ? (
                    <div className="flex items-center gap-2 h-10 max-md:min-h-11 text-muted-foreground text-sm border border-border rounded-md px-3">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Calculating...</span>
                    </div>
                  ) : calculation ? (
                    <div className="space-y-1">
                      <Input
                        id="extensionPrice"
                        type="number"
                        step="0.01"
                        min="0"
                        value={manualPrice}
                        onChange={(e) => editManualPrice(e.target.value)}
                        placeholder={(calculation.totalPrice || calculation.extensionPrice).toString()}
                        className="w-full text-sm max-md:min-h-11"
                      />
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">
                            Auto: {formatCurrency(calculation.totalPrice || calculation.extensionPrice, calculation.currency as any)}
                          </span>
                          <Badge variant="outline" className="text-xs">
                            {calculation.extensionDays} days
                          </Badge>
                        </div>
                        {renderCalculationDetails()}
                      </div>
                    </div>
                  ) : (
                    <div className="h-10 max-md:min-h-11 px-3 flex items-center text-sm text-muted-foreground border border-border rounded-md">
                      Select period to calculate
                    </div>
                  )}
                </div>
              </div>
              
              {/* Display Calculated End Date */}
              {newEndDate && (
                <div className="p-2 bg-gray-50 border border-gray-200 rounded-md max-md:order-2">
                  <div className="text-xs text-gray-600">New End Date:</div>
                  <div className="text-sm font-medium text-gray-900">
                    {formatDate(newEndDate)}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="newEndDate" className="text-xs font-medium">
                  New End Date *
                </Label>
                <Input
                  id="newEndDate"
                  type="date"
                  value={newEndDate}
                  onChange={(e) => setNewEndDate(e.target.value)}
                  min={minEndKey}
                  className="w-full text-sm max-md:min-h-11"
                />
              </div>
              
              {correction ? (
                <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="end-correction">
                  <div className="font-semibold">End date correction</div>
                  <div>
                    {subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : 'N/A'} → {formatDate(newEndDate)} · {correctionDays} day{correctionDays !== 1 ? 's' : ''} earlier
                  </div>
                  <div>No payment, no email. A history line is kept.</div>
                  {correctionInPast && (
                    <div className="font-medium text-red-700">This day has passed: the plan ends now.</div>
                  )}
                </div>
              ) : (
              /* Extension Price - Editable */
              <div className="space-y-1.5">
                <Label htmlFor="extensionPrice" className="text-xs font-medium">
                  Extension Price *
                  {FREE_METHODS.includes(method) && (
                    <span className="ml-2 text-[10px] font-normal text-muted-foreground">Not charged</span>
                  )}
                </Label>
                {calculating ? (
                  <div className="flex items-center gap-2 h-10 max-md:min-h-11 text-muted-foreground text-sm border border-border rounded-md px-3">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Calculating...</span>
                  </div>
                ) : calculation ? (
                  <div className="space-y-1">
                    <Input
                      id="extensionPrice"
                      type="number"
                      step="0.01"
                      min="0"
                      value={manualPrice}
                      onChange={(e) => editManualPrice(e.target.value)}
                      placeholder={calculation.extensionPrice.toString()}
                      className="w-full text-sm max-md:min-h-11"
                    />
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          Auto: {formatCurrency(calculation.totalPrice || calculation.extensionPrice, calculation.currency as any)}
                        </span>
                        <Badge variant="outline" className="text-xs">
                          {calculation.extensionDays} days
                        </Badge>
                      </div>
                      {renderCalculationDetails()}
                    </div>
                  </div>
                ) : (
                  <div className="h-10 max-md:min-h-11 px-3 flex items-center text-sm text-muted-foreground border border-border rounded-md">
                    Select date to calculate
                  </div>
                )}
              </div>
              )}
            </div>
          )}

          {/* #1841 Add-ons: price for this extension, renews or ends (date, reason) */}
          {addonLines.length > 0 && (
            <Card data-testid="extend-addons">
              <CardContent className="pt-4">
                <div className="flex items-center gap-2 mb-2">
                  <Package className="h-4 w-4 text-action-primary" />
                  <Label className="text-xs font-semibold">Add-ons ({addonLines.length})</Label>
                  <span className="ml-auto text-xs font-semibold text-gray-700">
                    + {money(calculation?.addonPrice ?? 0)}
                  </span>
                </div>
                <div className="space-y-2">
                  {addonLines.map((line) => {
                    const status = addonLineStatus(line, statusNow, (iso) => formatDate(iso));
                    return (
                      <div key={line.id} className="flex items-start justify-between gap-3 text-xs" data-testid="extend-addon-row">
                        <div className="min-w-0">
                          <div className="font-medium text-gray-900 break-words">{addonLineLabel(line)}</div>
                          <div className={status.renews ? 'text-green-700' : 'text-amber-700'}>{status.text}</div>
                        </div>
                        <div className="shrink-0 font-medium text-gray-900">{money(line.price)}</div>
                      </div>
                    );
                  })}
                  {addonNote && (
                    <div className="pt-1 border-t border-gray-200 text-xs text-gray-600" data-testid="extend-addons-note">
                      {addonNote}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Method, Note & Send Email - Compact Grid */}
          <div className="grid grid-cols-1 gap-3">
            {!correction && (
            <div className="space-y-1.5">
              <Label htmlFor="method" className="text-xs font-medium">Method</Label>
              <select
                id="method"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full p-2 text-sm max-md:min-h-11 border border-border rounded-md focus:ring-2 focus:ring-action-primary focus:border-transparent"
              >
                {EXTENSION_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] leading-snug text-muted-foreground">
                “Payment Received” and “Manual Extension” record the Extension Price as a payment (it counts in Plan revenue). “Admin Extension” and “Compensation” are free.
              </p>
            </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="description" className="text-xs font-medium">Note (Optional)</Label>
              <Input
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Reason..."
                className="w-full text-sm max-md:min-h-11"
              />
            </div>
            {!correction && (
            <div className="flex items-end">
              <Label htmlFor="sendEmail" className="flex items-center gap-2 w-full text-xs font-normal cursor-pointer max-md:min-h-11">
                <input
                  type="checkbox"
                  id="sendEmail"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                  className="h-4 w-4 text-action-primary focus:ring-action-primary border-border rounded"
                />
                Send email notification
              </Label>
            </div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <ResponsiveDialogFooter
          className="ar-dialog-footer md:border-t md:border-ar-line md:pt-3 max-md:-mx-4"
          summaryLabel="Extension Price"
          summaryAmount={
            !correction && calculation && manualPrice && Number.isFinite(parseFloat(manualPrice))
              ? formatCurrency(parseFloat(manualPrice), calculation.currency as any)
              : undefined
          }
          secondary={
            <Button variant="outline" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
          }
          primary={
            correction ? (
              <Button onClick={handleSubmit} disabled={loading || !newEndDate}>
                {loading ? 'Saving...' : 'Correct End Date'}
              </Button>
            ) : (
            <Button
              onClick={handleSubmit}
              disabled={loading || !newEndDate || !calculation || calculating || !manualPrice}
            >
              {loading ? 'Extending...' : 'Extend Subscription'}
            </Button>
            )
          }
        />
      </DialogContent>
    </Dialog>
  );
}
