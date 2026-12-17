'use client';

/**
 * Chi tiết đơn (#516). `[id]` is the order number. Data from GET /api/orders/by-number/[n]; the
 * receipt is the shared one from @rentalshop/ui. Giao đồ / Nhận trả / Huỷ / Xoá dialogs are ../detail/dialogs
 * (#560, iOS rows). Progress, next step, payment and history come from ../orders-model (unit-tested).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  COLLATERAL_CODES,
  collateralKey,
  useCurrency,
  useFormatCurrency,
  useToast,
} from '@rentalshop/ui';
import { useAuth, useCommonTranslations, useDedupedApi, useOrderTranslations, usePermissions } from '@rentalshop/hooks';
import { apiUrls, authenticatedFetch, blockLineText, blockSnapshotOf, getLocalDateKey, installmentsApi, ordersApi, type BlockSnapshotLike } from '@rentalshop/utils';
import { useShopToday } from '../../hooks/useShopToday';
import type { OrderWithDetails } from '@rentalshop/types';
import { ICONS, ShellIcon } from '../../components/shell/Icon';
import {
  attachHistoryActors,
  buildHistory,
  buildNextStep,
  buildPaySummary,
  buildProgress,
  customerNameOf,
  formatDayLabel,
  type HistoryEntryLike,
  type OrderDetailLike,
} from '../orders-model';
import { StatusTag, cardClass, outlineBtn, primaryBtn, type T } from '../list/parts';
import {
  ActionMenu,
  CustomerCard,
  DetailSkeleton,
  HistoryCard,
  ItemsCard,
  NextStepCard,
  NotesCard,
  PaymentCard,
  ProgressCard,
  createdLabel,
  type ItemView,
  type NoteView,
} from '../detail/sections';
import { SettingsEditor, SettingsSummary, type PendingFiles, type SettingsForm } from '../detail/settings';
import { ReceiptPreviewModal } from '../receipt/ReceiptDialog';
import { DangerDialog, HandOverDialog, ReturnDialog, type DialogItem } from '../detail/dialogs';
import {
  buildNoteViews,
  canAddPickupPhotos,
  canCancelOrder,
  decidePhotoSend,
  photoRoom,
  receiveBody,
  returnEditHref,
  returnSaveBody,
  scheduleRange,
  showPickupPhotosCard,
  uploadWarningCount,
  pickupPhotosForm,
} from '../detail/actions-model';
import { PhotoUploadWarning, PickupPhotosCard } from '../detail/photos';
import { canEditOrder, type OrderLike } from '../create/create-model';
import {
  isItemsReceived,
  opensSettleDialog,
  receivedByLine,
  receivedState,
  receivedStateText,
  returnDialogMode,
  type ItemsReceivedLike,
  type ReceivedView,
} from '../items-received-model';
import { consumesAct, rowActionDialog } from '../row-actions-model';
import { InstallmentsCard } from '../../installments/InstallmentsCard';
import { CancelOutcomeCard } from '../../installments/CancelOutcomeCard';
import { CancelWithKeptDialog, CollectDialog, EditPlanDialog, UnpaidStages } from '../../installments/InstallmentDialogs';
import { canEditPlan, cancelView, newReference, unpaidAtPickup, type OrderInstallment, type PlanOrderLike } from '../../installments/installments-model';

type AnyOrder = OrderWithDetails & { customerName?: string; customerPhone?: string };

interface ItemLike {
  id?: number;
  quantity?: number;
  unitPrice?: number;
  totalPrice?: number;
  rentalDays?: number;
  pricingType?: string;
  pricingSnapshot?: BlockSnapshotLike | null;
  productName?: string;
  barcode?: string;
  productImages?: unknown;
  product?: { name?: string; barcode?: string; images?: unknown } | null;
}

type UpdateInput = Parameters<typeof ordersApi.updateOrder>[1];
type ReceiptProps = React.ComponentProps<typeof ReceiptPreviewModal>;

/** #1420 photos on their way, in this tab only: closing it loses them, the order is not affected */
interface PhotoJob {
  files: File[];
  /** How many photos the order held when these were chosen */
  baseline: number;
  status: 'uploading' | 'failed';
}

const images = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

function settingsOf(order: AnyOrder): SettingsForm {
  return {
    damageFee: order.damageFee || 0,
    securityDeposit: order.securityDeposit || 0,
    collateralType: order.collateralType || 'Other',
    collateralDetails: order.collateralDetails || '',
    notes: order.notes || '',
    notesImages: images(order.notesImages),
  };
}

export default function OrderDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderNumber = String(params.id || '');
  const t = useTranslations('orders.web') as unknown as T;
  const to = useOrderTranslations();
  const tc = useCommonTranslations();
  const money = useFormatCurrency();
  const { toastSuccess, toastError } = useToast();
  const { user } = useAuth();
  const { canCreateOrders, canDeleteOrders, canManageOrders } = usePermissions();

  const td = useCallback((key: string, values?: Record<string, string | number>) => t(`installments.${key}`, values), [t]);
  const weekdays = useMemo(() => t('weekdays').split(','), [t]);
  const todayKey = useShopToday();

  const { data, loading, error, refetch } = useDedupedApi({
    filters: { orderNumber },
    fetchFn: async () => {
      const result = await ordersApi.getOrderByNumber(orderNumber);
      if (!result.success || !result.data) throw new Error(result.error || 'ORDER_NOT_FOUND');
      return result.data;
    },
    enabled: !!orderNumber,
    staleTime: 60000,
    cacheTime: 300000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });
  const order = (data || null) as AnyOrder | null;

  // Collateral, fees and notes; the dialogs read the saved values
  const settings = useMemo(() => (order ? settingsOf(order) : null), [order]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [busy, setBusy] = useState(false);
  const [handover, setHandover] = useState(false);
  const [takeBack, setTakeBack] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const [confirm, setConfirm] = useState<'cancel' | 'delete' | null>(null);
  // #1199 deposit stages: collect one, edit the plan, cancel a collection, pay the unpaid ones at hand-over
  const [collectStage, setCollectStage] = useState<OrderInstallment | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [voidStage, setVoidStage] = useState<OrderInstallment | null>(null);
  const handoverRefs = useRef<Record<string, string>>({});
  const { currency: shopCurrency } = useCurrency();
  const [ready, setReady] = useState<boolean | null>(null);
  const [readySaving, setReadySaving] = useState(false);
  useEffect(() => setReady(order ? !!order.isReadyToDeliver : null), [order]);

  // #670: who did each step, from the order's change timeline; the card shows without names until it loads
  const [changes, setChanges] = useState<HistoryEntryLike[]>([]);
  // #670: owners and outlet admins only; outlet staff never load or see it
  const canSeeHistory = ['ADMIN', 'OPS', 'MERCHANT', 'OUTLET_ADMIN'].includes(String(user?.role || '').toUpperCase());
  const orderId = canSeeHistory ? order?.id : undefined;
  const orderStamp = order ? `${order.status}|${String(order.updatedAt ?? '')}` : '';
  useEffect(() => {
    if (!orderId) return;
    let alive = true;
    ordersApi
      .getOrderChanges(orderId)
      .then((res) => {
        if (alive && res.success) setChanges(((res.data?.entries || []) as HistoryEntryLike[]));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [orderId, orderStamp]);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [photoJob, setPhotoJob] = useState<PhotoJob | null>(null);

  // #1744 Việc cần làm › "Trả tiền" opens the order with `?act=settle`, #1753 the row buttons with `?act=pickup|return`.
  // Once the order has loaded: open its dialog when the order allows it (the next-step button's rule), then drop the param,
  // also when nothing opened, so a later hand-over cannot open a stale `?act=return`
  const act = searchParams.get('act');
  useEffect(() => {
    if (!consumesAct(act) || !order || String(order.orderNumber) !== orderNumber) return;
    const dialog = opensSettleDialog(act, order as ItemsReceivedLike) ? 'return' : rowActionDialog(act, order);
    if (dialog === 'handover') setHandover(true);
    else if (dialog === 'return') setTakeBack(true);
    router.replace(`/orders/${encodeURIComponent(orderNumber)}`, { scroll: false });
  }, [act, order, orderNumber, router]);

  if (loading && !order) return <DetailSkeleton />;

  if (!order || !settings) {
    const notFound = !!error && /not.?found/i.test(error.message || '');
    return (
      <div className="mx-auto box-border flex w-full max-w-[640px] flex-col gap-4 px-4 pb-12 pt-10 text-ar-ink sm:px-8">
        <div className={`${cardClass} flex flex-col items-start gap-4 p-6`} role="alert">
          <h1 className="m-0 text-xl font-bold">{notFound || !error ? t('detail.notFound') : t('detail.loadFailed')}</h1>
          <div className="flex flex-wrap gap-2">
            <Link href="/orders" className={outlineBtn}>
              {t('detail.backToList')}
            </Link>
            {error && !notFound && (
              <button type="button" onClick={() => refetch()} className={primaryBtn}>
                {t('retry')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const detail = order as unknown as OrderDetailLike;
  const planOrder = order as unknown as PlanOrderLike & { id: number };
  const role = user?.role;
  const unpaid = unpaidAtPickup(planOrder);
  const cancelPlan = cancelView(planOrder, role, 0);
  const isRent = order.orderType === 'RENT';
  const status = order.status as string;
  const name = customerNameOf({ customerName: order.customerName, customer: order.customer });
  const by = (order.createdBy || {}) as { firstName?: string; lastName?: string; name?: string };
  const createdBy = by.name?.trim() || [by.firstName, by.lastName].filter(Boolean).join(' ').trim();
  const steps = buildProgress(detail, todayKey, getLocalDateKey);
  const next = buildNextStep(detail, todayKey, getLocalDateKey);
  const pay = buildPaySummary(detail);
  const history = attachHistoryActors(buildHistory(detail), changes);

  // #1744 "Nhận đồ, trả sau": items back, money not settled (never late, no Huỷ đơn, the next step is "Trả tiền")
  const itemsReceived = isItemsReceived(detail);
  const received: ReceivedView | null = itemsReceived
    ? {
        by: receivedByLine(detail, getLocalDateKey),
        state: receivedStateText(receivedState(detail), { complete: t('note.itemsComplete'), missing: t('note.itemsMissing') }),
        missing: receivedState(detail).missing,
      }
    : null;
  // #1762: a rented order too, for orders.manage only; a booked rental and a completed sale keep their rule
  const canEdit = canEditOrder(order as unknown as OrderLike, canManageOrders);
  const canCancel = canCancelOrder(order.orderType, status, canManageOrders, itemsReceived);
  const canDelete = canDeleteOrders && status === 'CANCELLED';
  const settingsOpen = isRent && status !== 'CANCELLED';

  const dialogItems: DialogItem[] = [];
  const items: ItemView[] = ((order.orderItems || []) as unknown as ItemLike[]).map((item, i) => {
    const itemName: string = item.product?.name || item.productName || '—';
    const qty = item.quantity || 1;
    const unit = item.unitPrice || 0;
    const pricing = String(item.pricingType || 'FIXED').toUpperCase();
    const days = Math.max(1, item.rentalDays || 1);
    const parts: string[] = [];
    if (qty > 1) parts.push(t('detail.items.qty', { count: qty }));
    const code = item.product?.barcode || item.barcode;
    if (code) parts.push(t('detail.items.code', { code }));
    if (isRent && pricing === 'DAILY') parts.push(t('detail.items.daily'), t('detail.items.perDay', { amount: money(unit), days }));
    else if (isRent && pricing === 'BLOCK') {
      // #1189: "Khối 3 ngày + 2 ngày thêm" and the formula from the snapshot the order was priced with
      const snap = blockSnapshotOf(item.pricingSnapshot);
      if (snap) {
        const text = blockLineText(snap, { block: t('detail.items.block', { n: '{n}' }), blockExtra: t('detail.items.blockExtra', { n: '{n}', m: '{m}' }), days: t('detail.items.blockDays', { n: '{n}' }) }, money);
        parts.push(text.label, text.formula);
      } else parts.push(t('detail.items.fixed'), money(unit));
    } else if (isRent) parts.push(t('detail.items.fixed'), money(unit));
    else if (qty > 1) parts.push(money(unit));
    const image = images(item.productImages)[0] || images(item.product?.images)[0] || null;
    dialogItems.push({ id: item.id ?? i, name: itemName, qty, image });
    return {
      id: item.id ?? i,
      name: itemName,
      image,
      sub: parts.join(' · '),
      total: item.totalPrice || qty * unit,
    };
  });

  const notes: NoteView[] = buildNoteViews(order, {
    notes: t('detail.notes.general'),
    pickup: t('detail.notes.pickup'),
    return: t('detail.notes.return'),
    damage: t('detail.notes.damage'),
  });
  const pickupPhotos = images(order.pickupNotesImages);

  const code = collateralKey(settings.collateralType);
  const collateralLabel = code && code !== 'OTHER' ? to(`detailSettings.collateral.${code}`) : '';
  // Papers for the dialogs: details that only repeat the type ("ID Card" next to CCCD) are not shown twice
  const papersDetails = collateralKey(settings.collateralDetails) === code ? '' : settings.collateralDetails.trim();
  const papers = [collateralLabel, papersDetails].filter(Boolean).join(' · ');
  const range = scheduleRange(detail, getLocalDateKey);
  const lateDays = next?.kind === 'return' ? next.lateDays : 0;
  // "T5 08/10" stays on one line
  const day = (key: string) => formatDayLabel(key, weekdays).replace(/ /g, ' ');
  const dialogSubtitle = (late: number) =>
    [
      name,
      `#${order.orderNumber}`,
      late > 0 ? t('detail.dialog.lateDays', { days: late }) : range ? `${day(range.from)} → ${day(range.to)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

  const done = async (ok: boolean) => {
    if (ok) {
      await refetch();
      toastSuccess(tc('messages.updateSuccess'), to('messages.updateSuccess'));
    }
  };

  const changeStatus = async (call: () => Promise<{ success: boolean }>) => {
    setBusy(true);
    try {
      const res = await call();
      await done(res.success);
    } catch {
      // useGlobalErrorHandler shows the API error
    } finally {
      setBusy(false);
    }
  };

  const pickup = async () => {
    const res = await ordersApi.pickupOrder(order.id);
    // The page was stale (another screen left a stage unpaid): load it again so the dialog lists the stages
    if (!res.success && (res as { code?: string }).code === 'INSTALLMENT_UNPAID_AT_PICKUP') await refetch();
    return res;
  };
  // Status first, photos after: a photo failure can never block the hand-over. No key on this PUT, so read before sending.
  const sendPhotos = async (files: File[], baseline: number) => {
    if (files.length === 0) return;
    setPhotoJob({ files, baseline, status: 'uploading' });
    try {
      const read = await authenticatedFetch(apiUrls.orders.getByNumber(orderNumber));
      if (!read.ok) throw new Error('read failed');
      const held = images(((await read.json()) as { data?: AnyOrder }).data?.pickupNotesImages).length;
      const decision = decidePhotoSend(held, baseline, files.length);
      if (decision.kind === 'send') {
        const sent = await authenticatedFetch(apiUrls.orders.update(order.id), { method: 'PUT', body: pickupPhotosForm(files.slice(0, decision.count)) });
        if (!sent.ok) throw new Error('upload failed');
      }
      setPhotoJob(null);
      await refetch();
    } catch {
      // PhotoUploadWarning says so, with Thử lại
      setPhotoJob({ files, baseline, status: 'failed' });
    }
  };

  const confirmPickup = async (photos: File[]) => {
    const baseline = pickupPhotos.length;
    if (unpaid.length === 0) {
      // The dialog stays open with its photos when the status did not change
      setBusy(true);
      try {
        const res = await pickup();
        await done(res.success);
        if (res.success) void sendPhotos(photos, baseline);
        return res.success;
      } catch {
        // A 5xx or a lost network throws without an api-error event, so no toast would say so
        toastError(to('messages.updateFailed'));
        return false;
      } finally {
        setBusy(false);
      }
    }
    // #1199: the stages nobody collected are collected first (same method), then the order is handed over
    setBusy(true);
    try {
      for (const stage of unpaid) {
        const ref = (handoverRefs.current[stage.key] ||= newReference('handover'));
        const res = await installmentsApi.collect(order.id, stage.key, { amount: stage.plannedAmount, method: 'CASH', reference: ref });
        if (!res.success) {
          await refetch();
          return false;
        }
      }
      const res = await pickup();
      if (!res.success) return false;
      handoverRefs.current = {};
      await done(true);
      void sendPhotos(photos, baseline);
    } catch {
      toastError(to('messages.updateFailed'));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const confirmReturn = (fees: { lateFee: number; damageFee: number }, note: string | null) =>
    changeStatus(async () => {
      // returnOrder only changes the status: like iOS, PUT both fees first when either was changed (#1744: and a new return note)
      const update = returnSaveBody(detail, fees, note);
      if (update) {
        // PUT /api/orders/[id] stores lateFee (db.orders.update whitelist); the client type does not list it
        const saved = await ordersApi.updateOrderSettings(order.id, update);
        if (!saved.success) return saved;
      }
      return ordersApi.returnOrder(order.id);
    });
  // #1744 "Nhận đồ, trả sau": PUT itemsReceived with the tick, the note and the surcharge; the order stays PICKUPED
  const receiveItems = async (input: { complete: boolean; note: string; fees: { lateFee: number; damageFee: number } }) => {
    setBusy(true);
    try {
      const res = await ordersApi.receiveItems(order.id, receiveBody(detail, input));
      await done(res.success);
      return res.success;
    } catch {
      toastError(to('messages.updateFailed'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggleReady = async (value: boolean) => {
    setReady(value);
    setReadySaving(true);
    try {
      const res = await ordersApi.updateOrder(order.id, { isReadyToDeliver: value } as UpdateInput);
      if (!res.success) throw new Error(res.error);
      await refetch();
    } catch {
      setReady(!value);
      toastError(t('detail.readyFailed'));
    } finally {
      setReadySaving(false);
    }
  };

  const saveSettings = async (s: SettingsForm, pending: PendingFiles) => {
    setSaving(true);
    try {
      const res = await ordersApi.updateOrderSettings(order.id, s);
      if (!res.success) throw new Error(res.error || 'save failed');
      if (pending.notesImages?.length) {
        const upload = await ordersApi.updateOrder(order.id, {} as UpdateInput, pending);
        if (!upload.success) throw new Error(upload.error || 'upload failed');
      }
      setEditing(false);
      await refetch();
      toastSuccess(to('detail.settingsSaved'), to('detail.settingsSavedMessage'));
    } catch {
      // useGlobalErrorHandler shows the API error
    } finally {
      setSaving(false);
    }
  };

  const editNotes = () => {
    setEditing(true);
    requestAnimationFrame(() => settingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const enabled = {
    damageFee: isRent && (status === 'PICKUPED' || status === 'RETURNED'),
    securityDeposit: isRent && ['RESERVED', 'PICKUPED', 'RETURNED'].includes(status),
    collateral: isRent && ['RESERVED', 'PICKUPED', 'RETURNED'].includes(status),
  };
  const collateralOptions = [...COLLATERAL_CODES, 'Other'].map((value) => ({
    value,
    label: to(`detailSettings.collateral.${value === 'Other' ? 'OTHER' : value}`),
  }));

  const menu = [
    // #1515 a new cart like this order; every status, anyone who may create orders
    ...(canCreateOrders ? [{ label: t('detail.reorder'), onSelect: () => router.push(`/orders/create?reorder=${encodeURIComponent(order.orderNumber)}`) }] : []),
    ...(canCancel ? [{ label: t('detail.cancel'), onSelect: () => setConfirm('cancel'), danger: true }] : []),
    ...(canDelete ? [{ label: t('detail.delete'), onSelect: () => setConfirm('delete'), danger: true }] : []),
  ];

  const subline = [
    `#${order.orderNumber}`,
    [t('detail.created', { time: createdLabel(order.createdAt, getLocalDateKey, weekdays) }), createdBy ? t('detail.by', { name: createdBy }) : '']
      .filter(Boolean)
      .join(' '),
    order.outlet?.name || '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="mx-auto box-border flex w-full max-w-[1280px] flex-col gap-4 px-4 pb-12 pt-6 text-ar-ink sm:px-8">
      <Link href="/orders" className="flex min-h-8 items-center gap-1 self-start text-sm font-semibold text-ar-primary-ink no-underline hover:underline">
        <ShellIcon d={ICONS.chevronLeft} size={16} />
        {t('detail.back')}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusTag status={status} t={t} />
            <h1 className="m-0 text-2xl font-bold text-ar-ink">{name || t('row.walkIn')}</h1>
            <span className="text-sm text-ar-muted">{t(isRent ? 'detail.rent' : 'detail.sale')}</span>
          </div>
          <span className="text-sm tabular-nums text-ar-muted">{subline}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setReceipt(true)} className={outlineBtn}>
            {t('detail.print')}
          </button>
          {canEdit && (
            <Link href={`/orders/${order.orderNumber}/edit`} className={outlineBtn}>
              {t('detail.edit')}
            </Link>
          )}
          <ActionMenu label={t('detail.more')} items={menu} />
        </div>
      </div>

      {uploadWarningCount(photoJob) !== null && photoJob && (
        <PhotoUploadWarning count={photoJob.files.length} onRetry={() => void sendPhotos(photoJob.files, photoJob.baseline)} t={t} />
      )}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[2_1_560px] flex-col gap-4">
          <ProgressCard steps={steps} weekdays={weekdays} t={t} />
          <ItemsCard
            title={t(isRent ? 'detail.items.rent' : 'detail.items.sale')}
            items={items}
            ready={isRent && status === 'RESERVED' ? ready : null}
            onReady={toggleReady}
            readySaving={readySaving}
            t={t}
            money={money}
          />
          {showPickupPhotosCard(pickupPhotos.length, photoJob?.files.length ?? 0) && (
            <PickupPhotosCard
              urls={pickupPhotos}
              waiting={photoJob?.files ?? []}
              uploading={photoJob?.status === 'uploading'}
              addRoom={canAddPickupPhotos(status, pickupPhotos.length, !!photoJob) ? photoRoom(pickupPhotos.length) : 0}
              onAddPhotos={(files) => void sendPhotos(files, pickupPhotos.length)}
              t={t}
            />
          )}
          {editing ? (
            <div ref={settingsRef} className="scroll-mt-4">
              <SettingsEditor
                initial={settings}
                enabled={enabled}
                collateralOptions={collateralOptions}
                saving={saving}
                onSave={saveSettings}
                onCancel={() => setEditing(false)}
                t={t}
                to={to as unknown as T}
              />
            </div>
          ) : (
            <NotesCard notes={notes} onEdit={settingsOpen ? editNotes : null} t={t} />
          )}
          {canSeeHistory && <HistoryCard events={history} toDayKey={getLocalDateKey} t={t} money={money} />}
        </div>

        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
          {next && (
            <NextStepCard
              next={next}
              received={received}
              busy={busy}
              onAct={() => (next.kind === 'pickup' ? setHandover(true) : setTakeBack(true))}
              weekdays={weekdays}
              t={t}
              money={money}
            />
          )}
          <InstallmentsCard
            order={planOrder}
            role={role}
            td={td}
            money={money}
            toDayKey={getLocalDateKey}
            onCollect={setCollectStage}
            onEdit={() => setPlanOpen(true)}
            onVoid={setVoidStage}
          />
          <CancelOutcomeCard order={planOrder} td={td} money={money} />
          <PaymentCard summary={pay} t={t} money={money} />
          {settingsOpen && (
            <SettingsSummary settings={settings} collateralLabel={collateralLabel} onEdit={editNotes} t={t} to={to as unknown as T} money={money} />
          )}
          <CustomerCard
            id={order.customer?.id ?? order.customerId ?? null}
            name={name}
            phone={order.customer?.phone || order.customerPhone || ''}
            email={order.customer?.email || ''}
            t={t}
          />
        </div>
      </div>

      <HandOverDialog
        open={handover}
        onClose={() => setHandover(false)}
        order={detail}
        subtitle={dialogSubtitle(0)}
        items={dialogItems}
        papers={papers}
        onConfirm={confirmPickup}
        extra={<UnpaidStages stages={unpaid} td={td} money={money} />}
        t={t}
        money={money}
      />
      <ReturnDialog
        open={takeBack}
        onClose={() => setTakeBack(false)}
        order={detail}
        subtitle={dialogSubtitle(lateDays)}
        items={dialogItems}
        papers={papers}
        lateDays={lateDays}
        pickupPhotos={pickupPhotos}
        onConfirm={confirmReturn}
        onReceive={returnDialogMode(detail) === 'receive' ? receiveItems : undefined}
        received={received}
        editHref={returnEditHref(detail as unknown as { orderType?: string; status?: string; orderNumber?: string }, canManageOrders)}
        t={t}
        money={money}
      />

      <CancelWithKeptDialog
        open={confirm === 'cancel' && cancelPlan.show}
        order={planOrder}
        role={role}
        message={t('detail.dialog.cancel.message', { number: `#${order.orderNumber}` })}
        td={td}
        money={money}
        closeLabel={t('detail.dialog.close')}
        keepLabel={t('detail.dialog.cancel.keep')}
        confirmLabel={t('detail.dialog.cancel.confirm')}
        onClose={() => setConfirm(null)}
        onDone={done.bind(null, true)}
      />
      <CollectDialog
        open={!!collectStage}
        order={planOrder}
        stage={collectStage}
        role={role}
        todayKey={todayKey}
        subtitle={dialogSubtitle(0)}
        td={td}
        money={money}
        closeLabel={t('detail.dialog.close')}
        onClose={() => setCollectStage(null)}
        onDone={done.bind(null, true)}
      />
      <EditPlanDialog
        open={planOpen}
        order={planOrder}
        canEdit={canEditPlan(planOrder, role)}
        currency={shopCurrency}
        td={td}
        money={money}
        closeLabel={t('detail.dialog.close')}
        onClose={() => setPlanOpen(false)}
        onDone={done.bind(null, true)}
      />
      <DangerDialog
        open={!!voidStage}
        title={td('voidTitle')}
        message={td('voidMessage', { label: voidStage?.label ?? '' })}
        keepLabel={td('cancel')}
        confirmLabel={td('voidConfirm')}
        closeLabel={t('detail.dialog.close')}
        busy={busy}
        onClose={() => setVoidStage(null)}
        onConfirm={async () => {
          if (!voidStage) return;
          setBusy(true);
          try {
            const res = await installmentsApi.voidStage(order.id, voidStage.key);
            if (res.success) await done(true);
          } catch {
            // useGlobalErrorHandler shows the API error
          } finally {
            setBusy(false);
            setVoidStage(null);
          }
        }}
      />
      <DangerDialog
        open={confirm === 'cancel' && !cancelPlan.show}
        title={t('detail.dialog.cancel.title')}
        message={t('detail.dialog.cancel.message', { number: `#${order.orderNumber}` })}
        keepLabel={t('detail.dialog.cancel.keep')}
        confirmLabel={t('detail.dialog.cancel.confirm')}
        closeLabel={t('detail.dialog.close')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          await changeStatus(() => ordersApi.cancelOrder(order.id));
          setConfirm(null);
        }}
      />
      <DangerDialog
        open={confirm === 'delete'}
        title={t('detail.dialog.delete.title')}
        message={t('detail.dialog.delete.message', { number: `#${order.orderNumber}` })}
        keepLabel={t('detail.dialog.delete.keep')}
        confirmLabel={t('detail.dialog.delete.confirm')}
        closeLabel={t('detail.dialog.close')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          setBusy(true);
          try {
            const res = await ordersApi.deleteOrder(order.id);
            if (res.success) {
              toastSuccess(tc('messages.deleteSuccess'), to('messages.deleteSuccess'));
              router.push('/orders');
            }
          } catch {
            // useGlobalErrorHandler shows the API error
          } finally {
            setBusy(false);
            setConfirm(null);
          }
        }}
      />

      <ReceiptPreviewModal
        isOpen={receipt}
        onClose={() => setReceipt(false)}
        order={order as unknown as ReceiptProps['order']}
        outlet={order.outlet as unknown as ReceiptProps['outlet']}
        merchant={(user?.merchant as unknown as ReceiptProps['merchant']) || null}
      />
    </div>
  );
}
