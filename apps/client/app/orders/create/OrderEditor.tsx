'use client';

/**
 * Tạo đơn / Sửa đơn on the shop web (#523), board `Tao-don`: rental days first, a product grid
 * with the units still free for those days ("Còn n/m"), the cart on the right. Money and the saved
 * payload come from ./create-model (unit-tested); the calls are the ones the old form used.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { BUSINESS } from '@rentalshop/constants';
import { useCurrency, useFormatCurrency, useToast } from '@rentalshop/ui';
import { ReceiptPreviewModal } from '../receipt/ReceiptDialog';
import { useAuth, useOrderTranslations } from '@rentalshop/hooks';
import { bookingRequestsApi, compressImage, currencyMinorUnit, getLocalDateKey, ordersApi, outletsApi, productsApi, profileApi, SHOP_TIMEZONE } from '@rentalshop/utils';
import { draftFromBooking } from '../online/online-model';
import { reorderLines, reorderStart } from './reorder-model';
import { useShopToday } from '../../hooks/useShopToday';
import { useOutletChoice, useWorkingOutletId } from '../../components/shell/use-outlet-choice';
import { ICONS, ShellIcon } from '../../components/shell/Icon';
import { formatDayLabel } from '../orders-model';
import { cardClass, outlineBtn, primaryBtn, type T } from '../list/parts';
import {
  addProduct,
  buildPayload,
  cardPrices,
  chunk,
  computeTotals,
  discountExceeds,
  dayRangeIso,
  draftFromOrder,
  planInstantFor,
  pickOutlet,
  findByBarcode,
  lineFromProduct,
  firstMissing,
  hydrateLines,
  imagesOf,
  lineTotal,
  rentalDays,
  repriceLines,
  selectMode,
  setLinePrice,
  needsPrice,
  productQuantity,
  setQuantity,
  stockOf,
  type CartLine,
  type OrderLike,
  type OrderType,
  type ProductLike,
  setLineNote,
  syncBlockPrices,
  refreshBlockOptions,
  minPickupDay,
  rentedAvailabilityStart,
  rentedEditLocks,
  rentedEditMoney,
} from './create-model';
import {
  allowsOverlap,
  conflictFromResult,
  ctaState,
  dayRangeText,
  orderListText,
  saleAvailableOf,
  saleHeldProducts,
  saleStock,
  type BatchResultLike,
  type LineConflict,
} from './schedule-model';
import { asksOtherOutlets, otherOutletsKey, otherOutletsRequest, otherOutletsText, shortProductIds, type OtherOutlet } from './other-outlets-model';
import { CartLineRow, CustomerDialog, DaysDialog, Modal, MoneyInput, ProductCard, fieldClass, type LineStatus, type StockView } from './parts';
import { useLoyalty } from './useLoyalty';
import { confirmView } from './confirm-model';
import { CreateConfirmDialog } from './ConfirmDialog';
import { MAX_NOTE_IMAGES } from '../detail/actions-model';
import { CartTabs } from './CartTabs';
import { useDraftCarts } from './useDraftCarts';
import { blankCart, type DraftCart } from './cart-store';
import { StagePlanPanel } from '../../installments/StagePlanPanel';
import { useDepositSettings } from '../../installments/useDepositSettings';
import { useOrderSettings } from '../../settings/useOrderSettings';
import { useProductVariantsEnabled } from '../../products/variants/useProductVariantsEnabled';
import { VariantPicker } from './VariantPicker';
import { findLoaiByBarcode, gridProductIds, isMainProduct, loaiOf, sumFree, type GridRow } from './variants-model';
import {
  buildPaymentPlan,
  defaultTemplateOf,
  draftsFromTemplate,
  firstStageToCollect,
  isStagedMode,
  newReference,
  percentSum,
  previewStages,
  templatesOf,
  isStaffRole,
} from '../../installments/installments-model';

const PAGE_SIZE = 60;

type GridProduct = GridRow;
type OutletLite = {
  id: number;
  name: string;
  isDefault?: boolean;
  printNote?: string | null;
  printBankQr?: boolean | null;
};
type ReceiptProps = React.ComponentProps<typeof ReceiptPreviewModal>;
type CreateInput = Parameters<typeof ordersApi.createOrder>[0];
type UpdateInput = Parameters<typeof ordersApi.updateOrder>[1];

const listOf = <X,>(data: unknown, key: string): X[] => {
  if (Array.isArray(data)) return data as X[];
  const inner = data && typeof data === 'object' ? (data as Record<string, unknown>)[key] : null;
  return Array.isArray(inner) ? (inner as X[]) : [];
};

// ----------------------------------------------------------------------------
// Data
// ----------------------------------------------------------------------------

function useProductGrid(q: string, outletId: number | null, grouped: boolean | null) {
  const [products, setProducts] = useState<GridProduct[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => setPage(1), [q, outletId, grouped]);

  useEffect(() => {
    // #1305 wait for the `productVariants` flag: on = one card per main product, off = every product as before
    if (grouped === null) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    productsApi
      .searchProducts({
        search: q || undefined,
        outletId: outletId ?? undefined,
        // #1341 "Hiện ở chi nhánh": a new order only offers the products the branch of the order lists
        listed: true,
        page,
        limit: PAGE_SIZE,
        sortBy: 'name',
        sortOrder: 'asc',
        ...(grouped ? { grouped: true } : {}),
      } as Parameters<typeof productsApi.searchProducts>[0])
      .then((res) => {
        if (!live) return;
        if (!res.success) throw new Error(res.error || 'PRODUCTS');
        const rows = listOf<GridProduct>(res.data, 'products');
        const more = !!(res.data && typeof res.data === 'object' && (res.data as { hasMore?: boolean }).hasMore);
        setProducts((prev) => (page === 1 ? rows : [...prev, ...rows.filter((r) => !prev.some((p) => p.id === r.id))]));
        setHasMore(more);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [q, outletId, page, reload, grouped]);

  return {
    products,
    loading,
    failed,
    hasMore,
    more: () => setPage((p) => p + 1),
    retry: () => setReload((n) => n + 1),
  };
}

/**
 * Free units per product for the chosen days and outlet, fetched for what is on screen. The raw answers are kept:
 * the cart reads other orders holding a product from them (#556). An answer for older days or outlet is dropped.
 */
function useAvailability(ids: number[], orderType: OrderType, pickup: string, ret: string, outletId: number | null, excludeOrderId?: number) {
  const [nonce, setNonce] = useState(0);
  const ready = !!outletId && (orderType === 'SALE' || (!!pickup && !!ret));
  const key = ready ? `${orderType}|${pickup}|${ret}|${outletId}|${nonce}` : '';
  const [store, setStore] = useState<{
    key: string;
    map: Map<number, BatchResultLike | null>;
  }>({ key: '', map: new Map() });
  const asked = useRef<{ key: string; ids: Set<number> }>({
    key: '',
    ids: new Set(),
  });

  useEffect(() => {
    if (!key) return;
    if (asked.current.key !== key) asked.current = { key, ids: new Set() };
    const missing = ids.filter((id) => !asked.current.ids.has(id));
    if (!missing.length) return;
    missing.forEach((id) => asked.current.ids.add(id));
    const range = orderType === 'RENT' ? dayRangeIso(pickup, ret) : {};
    const save = (part: number[], results: BatchResultLike[] | null) => {
      // Days or outlet changed while this call was out: its answer no longer applies
      if (asked.current.key !== key) return;
      setStore((prev) => {
        const map = new Map(prev.key === key ? prev.map : []);
        part.forEach((id) => map.set(id, results ? results.find((r) => r.productId === id) || null : null));
        return { key, map };
      });
    };
    chunk(missing, 100).forEach((part) => {
      productsApi
        .checkBatchProductAvailability({
          products: part.map((productId) => ({ productId, quantity: 1 })),
          orderType,
          ...range,
          timeZone: SHOP_TIMEZONE,
          outletId: outletId as number,
          ...(excludeOrderId ? { excludeOrderId } : {}),
          // #1856: a sale may only take the units rentals booked for today or later do not need (saleAvailable)
          ...(orderType === 'SALE' ? { forSale: true } : {}),
        } as Parameters<typeof productsApi.checkBatchProductAvailability>[0])
        .then((res) => save(part, ((res.success && res.data?.results) || []) as unknown as BatchResultLike[]))
        .catch(() => save(part, null));
    });
  }, [key, ids, orderType, pickup, ret, outletId, excludeOrderId]);

  const view = useCallback(
    (id: number): StockView => {
      if (!ready) return orderType === 'RENT' ? { kind: 'noDays' } : { kind: 'unknown' };
      if (store.key !== key || !store.map.has(id)) return { kind: 'loading' };
      const answer = store.map.get(id) || undefined;
      const s = stockOf(answer, outletId);
      if (!s) return { kind: 'unknown' };
      // #1856 a sale shows what it may take when rentals hold the product, else today's stock as before
      return { kind: 'stock', stock: orderType === 'SALE' ? saleStock(s, saleAvailableOf(answer)) : s };
    },
    [ready, orderType, store, key, outletId],
  );
  const result = useCallback((id: number): BatchResultLike | undefined => (store.key === key ? store.map.get(id) || undefined : undefined), [store, key]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return { view, result, refresh };
}

/**
 * "Chi nhánh khác còn N" (#1347): for the lines that are short at the order's branch, the other branches that still
 * have them on the same days. Asked only when `enabled` (owner, manager, stock keeper); an answer for other days,
 * branch or products is dropped, and a failed call just shows nothing.
 */
function useOtherOutlets(input: { productIds: number[]; orderType: OrderType; pickup: string; ret: string; outletId: number | null }, enabled: boolean) {
  const key = enabled ? otherOutletsKey(input) : '';
  const [answer, setAnswer] = useState<{ key: string; map: Map<number, OtherOutlet[]> }>({ key: '', map: new Map() });
  useEffect(() => {
    if (!key) return;
    const body = otherOutletsRequest(input);
    if (!body) return;
    let live = true;
    productsApi
      .checkOtherOutletsAvailability(body)
      .then((res) => {
        if (!live || !res.success || !res.data?.results) return;
        setAnswer({ key, map: new Map(res.data.results.map((r) => [r.productId, r.outlets || []])) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // `input` is only read through `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useCallback((productId: number): OtherOutlet[] => (key && answer.key === key ? answer.map.get(productId) || [] : []), [key, answer]);
}

/** "Cho tạo đơn khi trùng lịch" (#518): the signed-in shop's value, re-read from the profile like iOS. */
function useOverlapSetting(merchant: unknown) {
  const cached = allowsOverlap(merchant as { allowOverlappingOrders?: boolean | null } | null);
  const [fresh, setFresh] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    profileApi
      .getProfile()
      .then((res) => {
        if (live && res.success && res.data) setFresh(allowsOverlap((res.data as { merchant?: { allowOverlappingOrders?: boolean | null } | null }).merchant));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return { allowed: fresh ?? cached, set: setFresh };
}

// ----------------------------------------------------------------------------
// Screen
// ----------------------------------------------------------------------------

export function OrderEditor({ order }: { order?: OrderLike & { id: number; orderNumber: string } }) {
  const editing = !!order;
  const router = useRouter();
  const t = useTranslations('orders.web') as unknown as T;
  const to = useOrderTranslations();
  const money = useFormatCurrency();
  const { toastSuccess, toastError, toastWarning } = useToast();
  const { user } = useAuth();
  const weekdays = useMemo(() => t('weekdays').split(','), [t]);
  const todayKey = useShopToday();
  const merchantId = (user?.merchant?.id ?? (user as { merchantId?: number } | null)?.merchantId ?? null) as number | null;

  const draft = useMemo(() => (order ? draftFromOrder(order, getLocalDateKey) : null), [order]);
  // #1762 an order that is out: edited like a booked one, with the pickup day, the deposit and the order type locked
  const locks = useMemo(() => (order ? rentedEditLocks(order) : null), [order]);

  // The carts (#1293): every part of the order that used to be its own state lives in the cart in use.
  // Editing an order is one cart that is never saved.
  const userId = ((user as { id?: number } | null)?.id ?? null) as number | null;
  const firstCart = useMemo(
    () =>
      draft
        ? blankCart(1, {
            ...draft,
            discountOpen: !!draft.discountValue,
            notesOpen: !!draft.notes,
          })
        : undefined,
    [draft],
  );
  const store = useDraftCarts({ persist: !editing, userId, first: firstCart });
  const cart = store.active;
  const cartId = cart.id;
  const field =
    <K extends keyof DraftCart>(key: K) =>
    (next: SetStateAction<DraftCart[K]>) =>
      store.patch(cartId, (c) => ({ [key]: typeof next === 'function' ? (next as (prev: DraftCart[K]) => DraftCart[K])(c[key]) : next }) as Partial<DraftCart>);

  // Order
  const { orderType, pickup, ret, customer, lines: rawLines, discountType, discountValue, discountOpen, depositAmount, notes, notesOpen, bookingRequestId, photos, outletId, templatePick, planEdits, collectChoice } = cart;
  const setOrderType = field('orderType');
  const setPickup = field('pickup');
  const setRet = field('ret');
  const setCustomer = field('customer');
  const setLines = field('lines');
  const setDiscountType = field('discountType');
  const setDiscountValue = field('discountValue');
  const setDiscountOpen = field('discountOpen');
  const setDepositAmount = field('depositAmount');
  const setNotes = field('notes');
  const setNotesOpen = field('notesOpen');
  const setPhotos = field('photos');
  const setOutletId = field('outletId');
  const setTemplatePick = field('templatePick');
  const setPlanEdits = field('planEdits');
  const setCollectChoice = field('collectChoice');
  // #1189: a day-block line costs what its table says for the order's days; synced here so every use below agrees
  const { currency: shopCurrencyCode } = useCurrency();
  const minorUnit = currencyMinorUnit(shopCurrencyCode);
  const days = orderType === 'RENT' ? rentalDays(pickup, ret) : 0;
  const lines = useMemo(() => syncBlockPrices(rawLines, orderType, days, minorUnit), [rawLines, orderType, days, minorUnit]);
  // Kept as the order already has it (edit); never typed here (#614).
  const [securityDeposit] = useState(draft?.securityDeposit ?? 0);
  // #1199 "Thu cọc theo giai đoạn": a new rental of a shop in staged mode shows the stages in place of "Cọc"
  const { settings: depositSettings } = useDepositSettings(!editing);
  // #1767: read when editing too (the pickup day of an edited rental is held to the same rule)
  const { settings: orderSettings } = useOrderSettings();
  const staged = !editing && orderType === 'RENT' && isStagedMode(depositSettings);
  const planTemplates = useMemo(() => templatesOf(depositSettings), [depositSettings]);
  const firstReference = useRef(newReference());
  const planTemplate = planTemplates.find((x) => x.id === templatePick) ?? defaultTemplateOf(depositSettings);
  const planItems = useMemo(() => planEdits ?? draftsFromTemplate(planTemplate), [planEdits, planTemplate]);
  const canEditStages = !isStaffRole(user?.role);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptProps['order'] | null>(null);

  // Dialogs: a new rental starts with its days
  const [daysOpen, setDaysOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);

  // Outlet: the list; each cart keeps its own choice
  const [outlets, setOutlets] = useState<OutletLite[]>([]);
  // #1831 a branch admin / staff / kho who picked another outlet creates orders in it: the API refuses an outlet that is not the one the request runs in
  const workOutletId = useWorkingOutletId(user);
  const outletChoice = useOutletChoice();
  const workOutletName = outletChoice.options.find((o) => o.id === workOutletId)?.name ?? null;
  useEffect(() => {
    if (user?.outletId && user.outlet) {
      const home = workOutletId == null || workOutletId === user.outletId;
      setOutlets([
        {
          id: home ? user.outletId : (workOutletId as number),
          name: home ? user.outlet.name : workOutletName || '',
          printNote: home ? (user.outlet as { printNote?: string | null }).printNote ?? null : null,
        },
      ]);
      return;
    }
    if (!merchantId) return;
    let live = true;
    outletsApi
      .getOutletsByMerchant(Number(merchantId))
      .then((res) => {
        if (!live || !res.success) return;
        const list = listOf<OutletLite>(res.data, 'outlets').map((o) => ({
          id: o.id,
          name: o.name,
          isDefault: o.isDefault,
          printNote: o.printNote ?? null,
          printBankQr: o.printBankQr,
        }));
        setOutlets(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [merchantId, user?.outletId, user?.outlet, workOutletId, workOutletName]);
  // The cart in use gets a valid outlet: its own, else the user's, else the shop's default (also after the user or list loads)
  const { patch: patchCart } = store;
  useEffect(() => {
    const next = pickOutlet(outletId, workOutletId ?? user?.outletId ?? null, outlets);
    if (next !== outletId) patchCart(cartId, { outletId: next });
  }, [outlets, outletId, cartId, user?.outletId, workOutletId, patchCart]);

  // Products
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  // #1305 flag on: the grid has one card per main product and "+" opens "Chọn loại"
  const variantsOn = useProductVariantsEnabled();
  const grid = useProductGrid(q, outletId, variantsOn);

  // Saved items have no pricing options: load them once from their products
  // Kiểm tra còn hàng → "Tạo đơn với lịch này": ?pickup=&return=&productId=&outletId= prefill a new order
  const prefilled = useRef(false);
  useEffect(() => {
    if (editing || prefilled.current || !store.loaded) return;
    prefilled.current = true;
    const params = new URLSearchParams(window.location.search);
    const key = /^\d{4}-\d{2}-\d{2}$/;
    const from = params.get('pickup') || '';
    const to = params.get('return') || '';
    const hasDays = key.test(from) && key.test(to) && to >= from;
    const outlet = Number(params.get('outletId'));
    const booking = Number(params.get('bookingRequestId'));
    const productId = Number(params.get('productId'));
    // #1515 Chi tiết đơn > Đặt lại: ?reorder=<order number> starts a cart from that order
    const reorderNo = (params.get('reorder') || '').trim();
    if (reorderNo) {
      window.history.replaceState(window.history.state, '', window.location.pathname);
      void (async () => {
        try {
          const res = await ordersApi.getOrderByNumber(reorderNo);
          if (!res.success || !res.data) {
            toastError(t('editor.reorder.failed'));
            router.replace('/orders');
            return;
          }
          const start = reorderStart(res.data as unknown as OrderLike, getLocalDateKey);
          const loaded = await Promise.all(
            start.items.map((i) =>
              productsApi
                .getProduct(i.productId)
                .then((r) => (r.success && r.data ? (r.data as unknown as ProductLike) : null))
                .catch(() => null),
            ),
          );
          const { lines, skipped } = reorderLines(start.items, loaded, start.orderType);
          if (lines.length === 0) {
            toastError(t('editor.reorder.empty'));
            router.replace(`/orders/${reorderNo}`); // nothing to cart: back to the order, not an empty editor
            return;
          }
          // like a booking link (#1293): the cart in use when it is empty, else a new cart (none at the limit)
          const open = store.active;
          const target = open.lines.length > 0 ? store.add() : open.id;
          if (!target) {
            toastError(t('editor.reorder.limit'));
            return;
          }
          store.patch(target, {
            orderType: start.orderType,
            pickup: '',
            ret: '',
            customer: start.customer,
            lines,
            notes: start.notes,
            notesOpen: start.notes !== '',
            bookingRequestId: null,
            // an owner sees every branch: the new order stays in the old order's branch (a branch user keeps their own)
            ...(start.outletId && !user?.outletId ? { outletId: start.outletId } : {}),
          });
          if (start.orderType === 'RENT') setDaysOpen(true);
          const left = skipped + start.unreadable;
          if (left > 0) toastWarning(t('editor.reorder.skipped', { count: left }));
        } catch {
          toastError(t('editor.reorder.failed'));
          router.replace('/orders');
        }
      })();
      return;
    }
    const fromLink = hasDays || booking > 0 || productId > 0;
    // #1293: a link opens in the cart in use when it is empty, else in a new cart (none at the limit: leave the page as it is)
    const current = store.active;
    const target = !fromLink ? current.id : current.lines.length > 0 ? store.add() : current.id;
    if (fromLink) window.history.replaceState(window.history.state, '', window.location.pathname);
    if (!target) return;
    const fill = (patch: Partial<DraftCart> | ((c: DraftCart) => Partial<DraftCart>)) => store.patch(target, patch);
    const hasDaysAlready = target === current.id && !!current.pickup && !!current.ret;
    if (!hasDays && !hasDaysAlready) setDaysOpen(true);
    if (hasDays) fill({ pickup: from, ret: to });
    if (outlet > 0 && !user?.outletId) fill({ outletId: outlet });
    if (booking > 0) {
      bookingRequestsApi
        .prepare(booking)
        .then(async (res) => {
          if (!res.success || !res.data) return;
          const d = draftFromBooking(res.data, getLocalDateKey);
          setDaysOpen(false);
          fill({
            bookingRequestId: d.bookingRequestId,
            pickup: d.pickup,
            ret: d.ret,
            ...(!user?.outletId ? { outletId: d.outletId } : {}),
            ...(d.customer ? { customer: d.customer } : {}),
            ...(d.notes ? { notes: d.notes, notesOpen: true } : {}),
          });
          const products = await Promise.all(d.items.map((i) => productsApi.getProduct(i.productId).catch(() => null)));
          fill((c) => ({
            lines: d.items.reduce((acc, item, i) => {
              const p = products[i];
              if (!p || !p.success || !p.data) return acc;
              const added = addProduct(acc, p.data as unknown as ProductLike, 'RENT');
              return setQuantity(added, added[added.length - 1].key, item.quantity);
            }, c.lines),
          }));
        })
        .catch(() => undefined);
    }
    if (productId > 0) {
      productsApi
        .getProduct(productId)
        .then((res) => {
          if (res.success && res.data) fill((c) => (c.lines.length ? {} : { lines: addProduct(c.lines, res.data as unknown as ProductLike, 'RENT') }));
        })
        .catch(() => undefined);
    }
  }, [editing, user?.outletId, store, t, toastError, toastWarning, router]);

  const hydrated = useRef(false);
  useEffect(() => {
    if (!editing || hydrated.current || !draft?.lines.length) return;
    hydrated.current = true;
    Promise.all(draft.lines.map((l) => productsApi.getProduct(l.productId).catch(() => null)))
      .then((res) => {
        const products = res.flatMap((r) => (r && r.success && r.data ? [r.data as unknown as ProductLike] : []));
        patchCart(cartId, (c) => ({ lines: hydrateLines(c.lines, products) }));
      })
      .catch(() => undefined);
  }, [editing, draft, patchCart, cartId]);

  // Stock
  const ids = useMemo(() => {
    const set = new Set<number>(gridProductIds(grid.products));
    lines.forEach((l) => set.add(l.productId));
    return Array.from(set);
  }, [grid.products, lines]);
  // #1762 / Q4: an item added to an order that is out is checked from today (Vietnam day) to the return day, not from the past pickup;
  // a late order (return before today) is checked on its return day
  const availabilityFrom = locks && pickup && ret ? (rentedAvailabilityStart(todayKey, pickup) < ret ? rentedAvailabilityStart(todayKey, pickup) : ret) : pickup;
  const availability = useAvailability(ids, orderType, availabilityFrom, ret, outletId, order?.id);
  const { view: stockView, result: resultOf } = availability;
  const overlap = useOverlapSetting(user?.merchant);

  // Trùng lịch (#556): rent lines other orders hold on some of the chosen days, from the same answers
  const conflicts = useMemo(() => {
    const map = new Map<number, LineConflict>();
    if (orderType !== 'RENT' || !pickup || !ret) return map;
    lines.forEach((l) => {
      const c = conflictFromResult(resultOf(l.productId), {
        outletId,
        productName: l.name,
        requested: productQuantity(lines, l.productId), // #951: one product may sit on several lines
        pickupKey: pickup,
        returnKey: ret,
      });
      if (c) map.set(l.productId, c);
    });
    return map;
  }, [resultOf, lines, orderType, pickup, ret, outletId]);
  const cta = ctaState(orderType === 'RENT', conflicts.size, overlap.allowed);
  // #1856 sale lines that rentals booked for today or later need: "Tạo đơn" / "Lưu" is locked in every shop
  // (the overlap setting is about rentals). An edit only checks a product raised above what the saved sale has.
  const savedUnits = useMemo(() => {
    if (!draft) return null;
    const map = new Map<number, number>();
    draft.lines.forEach((l) => map.set(l.productId, (map.get(l.productId) ?? 0) + l.quantity));
    return map;
  }, [draft]);
  const saleHeld = useMemo(
    () =>
      saleHeldProducts({
        checked: orderType === 'SALE' && (!editing || order?.status === 'COMPLETED'),
        lines,
        saleAvailable: (id) => saleAvailableOf(resultOf(id)),
        saved: savedUnits,
      }),
    [orderType, editing, order?.status, lines, resultOf, savedUnits],
  );
  const saleBlocked = saleHeld.size > 0;
  // #1856 a sale refused with 409 ORDER_SCHEDULE_CONFLICT: the app-wide toast (useGlobalErrorHandler) would show the
  // rental sentence of errors.json, so it is held back while a sale is being saved and submit() shows the sale one.
  // A capture listener on window runs before the app-wide (bubble) one.
  const holdScheduleToast = useRef(false);
  useEffect(() => {
    const hold = (e: Event) => {
      if (holdScheduleToast.current && (e as CustomEvent<{ code?: string }>).detail?.code === 'ORDER_SCHEDULE_CONFLICT') e.stopImmediatePropagation();
    };
    window.addEventListener('api-error', hold, true);
    return () => window.removeEventListener('api-error', hold, true);
  }, []);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const statusOf = (l: Pick<CartLine, 'productId'>): LineStatus => {
    if (saleHeld.has(l.productId)) return { kind: 'conflict', text: t('editor.overlap.saleTag') };
    const c = conflicts.get(l.productId);
    if (c) {
      const range = dayRangeText(c.dayKeys);
      return {
        kind: 'conflict',
        text: c.orderNumbers.length
          ? t('editor.overlap.tag', { days: range, orders: orderListText(c.orderNumbers) })
          : t('editor.overlap.tagNoOrders', { days: range }),
      };
    }
    const s = stockView(l.productId);
    if (s.kind !== 'stock') return null;
    const free = s.stock.free;
    if (productQuantity(lines, l.productId) > free) return { kind: 'short', text: free > 0 ? t('editor.cart.onlyLeft', { free }) : t('editor.cart.noneLeft') };
    return { kind: 'ok', text: orderType === 'RENT' ? t('editor.cart.fits', { free }) : t('editor.cart.inStock', { free }) };
  };

  // "Chi nhánh khác còn N" (#1347): only for the lines that are short here, never for staff
  const shortIds = shortProductIds(lines, (id) => statusOf({ productId: id })?.kind ?? null);
  const othersOf = useOtherOutlets(
    { productIds: shortIds, orderType, pickup, ret, outletId },
    asksOtherOutlets(user?.role, outlets.length, !!user?.outletId),
  );

  // Money
  const base = computeTotals({
    lines,
    orderType,
    days,
    discountType,
    discountValue,
    depositAmount,
    securityDeposit,
  });
  const loyalty = useLoyalty({
    customerId: customer?.id ?? null,
    orderType,
    total: base.totalAmount,
    enabled: !editing && !staged,
  });
  const totals = computeTotals({
    lines,
    orderType,
    days,
    discountType,
    discountValue,
    depositAmount,
    securityDeposit,
    loyaltyDiscount: loyalty.discount,
  });
  const stageTotal = totals.totalAmount - totals.loyaltyDiscount;
  // #1762 the return row of an order that is out: what Nhận trả will collect / give back with this total (replaces "Còn thu khi giao")
  const rentedMoney = locks && order ? rentedEditMoney(order, totals.totalAmount) : null;
  const stages = useMemo(
    () =>
      staged
        ? previewStages({
            total: stageTotal,
            items: planItems,
            pickupPlanAt: pickup ? planInstantFor(pickup) : null,
            returnPlanAt: ret ? planInstantFor(ret) : null,
            currency: shopCurrencyCode,
          })
        : [],
    [staged, stageTotal, planItems, pickup, ret, shopCurrencyCode],
  );
  const stagesOver = staged && percentSum(planItems) > 100;
  const firstAmount = staged ? (firstStageToCollect(stages)?.plannedAmount ?? 0) : 0;
  const collectAmount = collectChoice !== 'NONE' ? firstAmount : 0;
  // #1067: a discount above the rent / goods (or 100%) is refused with a red line and blocks the submit
  const discountTooHigh = discountExceeds(discountType, discountValue, totals.subtotal)
    ? t('editor.money.discountTooHigh', { limit: discountType === 'percentage' ? '100%' : money(totals.subtotal) })
    : null;
  // #1684: a rental cannot start before today (Vietnam day); #1698: a shop that allows past days (to enter old orders)
  // has no minimum. #1767: the same when editing, but the pickup day the edited order already has stays pickable.
  const minDay = minPickupDay(todayKey, orderSettings?.allowPastDates);
  const keepDay = editing ? draft?.pickup || undefined : undefined;
  const missing = firstMissing({
    orderType,
    pickup,
    ret,
    customerId: customer?.id ?? null,
    outletId,
    lines,
    minDay,
    keepDay,
  });
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);

  const switchType = (next: OrderType) => {
    if (editing || next === orderType) return;
    setOrderType(next);
    setLines((cur) => repriceLines(cur, next));
    if (next === 'RENT' && (!pickup || !ret)) setDaysOpen(true);
  };

  const add = (p: GridProduct) => setLines((cur) => addProduct(cur, p, orderType));
  // #1305 "Chọn loại": the main product being picked from; the loại picked go into the cart with their counts
  const [picking, setPicking] = useState<GridProduct | null>(null);
  const addLoai = (items: Array<{ product: ProductLike; quantity: number }>) =>
    setLines((cur) => [...cur, ...items.map((it) => ({ ...lineFromProduct(it.product, orderType), quantity: it.quantity }))]);
  const freeOfLoai = (id: number): number | null => {
    const s = stockView(id);
    return s.kind === 'stock' ? s.stock.free : null;
  };

  const onSearchEnter = async () => {
    const text = search.trim();
    if (!text) return;
    // #1305 a loại code adds that loại directly (no picker)
    let hit: ProductLike | null = findLoaiByBarcode(grid.products, text) ?? findByBarcode(grid.products, text);
    if (!hit) {
      const res = await productsApi
        .searchProducts({
          search: text,
          outletId: outletId ?? undefined,
          listed: true,
          limit: 5,
        } as Parameters<typeof productsApi.searchProducts>[0])
        .catch(() => null);
      hit = res?.success ? findByBarcode(listOf<GridProduct>(res.data, 'products'), text) : null;
    }
    if (hit) {
      add(hit);
      setSearch('');
      return;
    }
    // #1341: a code of a product the shop has but this branch does not list: say so (no button to list it here)
    const any = await productsApi
      .searchProducts({ search: text, limit: 5 } as Parameters<typeof productsApi.searchProducts>[0])
      .catch(() => null);
    if (any?.success && findByBarcode(listOf<GridProduct>(any.data, 'products'), text)) toastError(t('editor.notListed'));
  };

  const addPhotos = async (files: File[]) => {
    const room = MAX_NOTE_IMAGES - photos.length;
    if (room <= 0 || !files.length) return;
    setCompressing(true);
    try {
      const done = await Promise.all(files.slice(0, room).map((f) => compressImage(f, { maxSizeMB: 0.18, maxWidthOrHeight: 1920 }).catch(() => f)));
      setPhotos((p) => [...p, ...done]);
    } finally {
      setCompressing(false);
    }
  };

  // The body sent, and the source of every amount in the confirm dialog (#569)
  const payloadNow = () =>
    customer && outletId
      ? withStagePlan(buildPayload({
          mode: editing ? 'edit' : 'create',
          orderType,
          customerId: customer.id,
          outletId,
          pickup,
          ret,
          lines,
          discountType,
          discountValue,
          depositAmount,
          securityDeposit,
          notes,
          bookingRequestId,
          loyaltyPoints: loyalty.redeemPoints,
          minorUnit,
          original: order ? { pickupPlanAt: order.pickupPlanAt, returnPlanAt: order.returnPlanAt } : null,
        }))
      : null;
  // The server collects stage 1 itself (collectFirstNow) and keeps depositAmount from the payments
  const withStagePlan = <P extends { depositAmount: number }>(payload: P) =>
    staged
      ? {
          ...payload,
          depositAmount: 0,
          paymentPlan: buildPaymentPlan({
            templateId: planTemplate?.id ?? null,
            items: planItems,
            edited: planEdits != null,
            collectNow: collectAmount > 0 && collectChoice !== 'NONE' ? { method: collectChoice, reference: firstReference.current } : null,
          }),
        }
      : payload;

  const overlapLines = Array.from(conflicts.values()).map((c) => {
    const range = dayRangeText(c.dayKeys);
    return c.orderNumbers.length
      ? t('editor.overlap.line', { name: c.productName, count: c.shortBy, days: range, orders: orderListText(c.orderNumbers) })
      : t('editor.overlap.lineNoOrders', { name: c.productName, count: c.shortBy, days: range });
  });

  const confirmPayload = confirmOpen && !editing ? payloadNow() : null;
  const confirmData = confirmPayload
    ? confirmView({
        payload: staged ? { ...confirmPayload, depositAmount: collectAmount } : confirmPayload,
        totals,
        names: Object.fromEntries(lines.map((l) => [l.productId, l.name])),
        customer,
        pickup,
        ret,
        days,
        weekdays,
        warnings: cta === 'warn' ? overlapLines : [],
      })
    : null;

  const submit = async (confirmed = false) => {
    if (missing || submitting || !customer || !outletId) {
      if (missing === 'days') setDaysOpen(true);
      if (missing === 'customer') setCustomerOpen(true);
      return;
    }
    if (cta === 'blocked' || saleBlocked || discountTooHigh || stagesOver) return;
    // A new order is confirmed first (iOS CreateOrderConfirmSheet, #569); an edit only on a schedule overlap
    if (!confirmed && (!editing || cta === 'warn')) {
      setConfirmOpen(true);
      return;
    }
    if (editing) setConfirmOpen(false);
    const payload = payloadNow();
    if (!payload) return;
    setSubmitting(true);
    holdScheduleToast.current = orderType === 'SALE';
    try {
      if (order) {
        const res = await ordersApi.updateOrder(order.id, {
          ...payload,
          id: order.id,
        } as unknown as UpdateInput);
        if (!res.success) throw scheduleError(res);
        toastSuccess(to('messages.updateSuccess'));
        router.push(`/orders/${order.orderNumber}`);
      } else {
        const res = await ordersApi.createOrder(payload as unknown as CreateInput, photos.length ? { notesImages: photos } : undefined);
        if (!res.success || !res.data) throw scheduleError(res);
        setConfirmOpen(false);
        firstReference.current = newReference();
        // #1293: the cart that made the order is done: closed (the only one is emptied), so coming back finds no old items
        store.remove(cartId);
        toastSuccess(to('messages.createSuccess'));
        setReceipt(res.data as ReceiptProps['order']);
      }
    } catch (e) {
      // The global handler shows the API error (errors.json). The shop turned "trùng lịch" off: show it here too
      // Any other error keeps the confirm open for a retry
      if (e instanceof Error && e.message === 'ORDER_SCHEDULE_CONFLICT') {
        setConfirmOpen(false);
        // #1856 a sale is refused because rentals hold the units (every shop): its own sentence, not the rental one,
        // and the shop's overlap setting is left as it is
        if (orderType === 'SALE') toastError(t('editor.overlap.saleBlocked'));
        else overlap.set(false);
        availability.refresh();
      }
      // #1189: the day-block price list changed: reload the products and price the lines again (the message is shown above)
      if (e instanceof Error && e.message === 'BLOCK_PRICE_MISMATCH') {
        setConfirmOpen(false);
        const ids = Array.from(new Set(rawLines.map((l) => l.productId)));
        Promise.all(ids.map((id) => productsApi.getProduct(id).catch(() => null)))
          .then((res) => {
            const products = res.flatMap((r) => (r && r.success && r.data ? [r.data as unknown as ProductLike] : []));
            setLines((cur) => refreshBlockOptions(cur, products));
          })
          .catch(() => undefined);
      }
    } finally {
      holdScheduleToast.current = false;
      setSubmitting(false);
    }
  };

  const daysLabel =
    pickup && ret
      ? t('editor.daysButton', {
          from: formatDayLabel(pickup, weekdays),
          to: formatDayLabel(ret, weekdays),
          days,
        })
      : t('editor.pickDays');

  const submitLabel = submitting
    ? t('editor.saving')
    : editing
      ? t('editor.submit.save')
      : staged
        ? collectAmount > 0
          ? t('installments.createAndCollect', { amount: money(collectAmount) })
          : t('editor.submit.create')
        : orderType === 'RENT' && totals.depositAmount > 0
        ? t('editor.submit.withDeposit', {
            amount: money(totals.depositAmount),
          })
        : t('editor.submit.create');

  const showOutletSelect = outlets.length > 1 && !user?.outletId && !editing;
  const cartRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // #1668 the rent / sale switch sits on the cart tab bar when creating (more room in the cart column); at the top of the cart when editing
  const typeSwitch = (compact: boolean) => (
    <div
      role="tablist"
      aria-label={t('editor.cart.type')}
      data-testid="cart-type"
      className={compact ? 'grid w-[136px] grid-cols-2 rounded-xl border border-ar-line bg-ar-surface p-0.5 sm:w-[220px]' : 'grid grid-cols-2 rounded-xl bg-ar-subtle p-1'}
    >
      {(['RENT', 'SALE'] as const).map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={orderType === k}
          disabled={submitting || (editing && orderType !== k)}
          onClick={() => switchType(k)}
          className={`${compact ? 'h-8 rounded-[9px] text-[13px] sm:text-sm' : 'h-10 rounded-[9px] text-[15px]'} ${
            orderType === k ? `${compact ? 'bg-ar-subtle' : 'bg-ar-surface shadow-ar'} font-bold text-ar-ink` : 'font-medium text-ar-muted disabled:opacity-50'
          }`}
        >
          {t(`editor.cart.${k}`)}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-full flex-col text-ar-ink">
      {/* #1293: one tab per cart across both columns; Sửa đơn has no carts */}
      {!editing && (
        <CartTabs
          carts={store.carts}
          activeId={cartId}
          canAdd={store.canAdd}
          disabled={submitting}
          minorUnit={minorUnit}
          onSwitch={store.switchTo}
          onAdd={() => {
            if (store.add()) setDaysOpen(true);
          }}
          onRemove={store.remove}
          t={t}
          money={money}
          trailing={typeSwitch(true)}
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col min-[1100px]:flex-row">
        {/* Products */}
        <div className="box-border flex min-w-0 flex-1 flex-col gap-3.5 px-4 pb-10 pt-5 sm:px-8 min-[1100px]:pl-8 min-[1100px]:pr-6">
          {editing && (
            <Link
              href={`/orders/${order.orderNumber}`}
              className="flex w-fit items-center gap-1 text-sm font-semibold text-ar-primary-ink no-underline hover:underline"
            >
              <ShellIcon d={ICONS.chevronLeft} size={16} />
              {t('editor.backToOrder', { number: order.orderNumber })}
            </Link>
          )}
          {!editing && bookingRequestId != null && (
            <Link
              href={`/orders/online/${bookingRequestId}`}
              data-booking-banner
              className="flex w-fit items-center gap-1 text-sm font-semibold text-ar-primary-ink no-underline hover:underline"
            >
              <ShellIcon d={ICONS.chevronLeft} size={16} />
              {t('online.fromRequest')}
            </Link>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="m-0 text-2xl font-bold">{editing ? t('editor.editTitle', { number: order.orderNumber }) : t('editor.title')}</h1>
            <div className="flex flex-wrap items-center gap-2">
              {showOutletSelect && (
                <select
                  value={outletId ?? ''}
                  onChange={(e) => setOutletId(Number(e.target.value) || null)}
                  aria-label={t('editor.outlet')}
                  className="h-10 cursor-pointer rounded-[10px] border border-ar-line-strong bg-ar-surface px-3 text-[15px] font-semibold text-ar-ink"
                >
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              )}
              {orderType === 'RENT' && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setDaysOpen(true)}
                  className={`flex h-10 items-center gap-2 min-[1100px]:hidden rounded-[10px] border px-3 text-[15px] font-semibold ${
                    pickup && ret ? 'border-ar-line-strong bg-ar-surface text-ar-ink' : 'border-ar-primary bg-ar-primary-soft text-ar-primary-ink'
                  }`}
                >
                  <ShellIcon d="M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4" size={18} />
                  {daysLabel}
                </button>
              )}
            </div>
          </div>

          <label className="flex h-11 items-center gap-2 rounded-xl border border-ar-line-strong bg-ar-surface px-3 text-ar-muted focus-within:border-ar-primary">
            <ShellIcon d={ICONS.search} size={18} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void onSearchEnter();
                }
              }}
              aria-label={t('editor.grid.searchLabel')}
              placeholder={t('editor.grid.search')}
              className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ar-ink outline-none placeholder:text-ar-faint"
            />
          </label>

          <span className="text-sm text-ar-muted">{orderType === 'RENT' ? t('editor.grid.helpRent') : t('editor.grid.helpSale')}</span>

          {grid.failed && grid.products.length === 0 ? (
            <div className={`${cardClass} flex flex-wrap items-center justify-between gap-3 p-4`} role="alert">
              <span className="text-[15px]">{t('editor.grid.failed')}</span>
              <button type="button" className={outlineBtn} onClick={grid.retry}>
                {t('editor.retry')}
              </button>
            </div>
          ) : (
            <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(180px,1fr))] max-sm:[grid-template-columns:repeat(2,minmax(0,1fr))]">
              {grid.products.map((p) => {
                const loai = loaiOf(p);
                return isMainProduct(p) ? (
                  <ProductCard
                    key={p.id}
                    name={p.group?.name || p.name}
                    badge={t('editor.variants.count', { count: loai.length })}
                    image={imagesOf(p.images)[0] || null}
                    prices={cardPrices(p, orderType)}
                    stock={sumFree(loai.map((v) => stockView(v.id)))}
                    inCart={lines.some((l) => loai.some((v) => v.id === l.productId))}
                    onAdd={() => setPicking(p)}
                    t={t}
                    money={money}
                  />
                ) : (
                  <ProductCard
                    key={p.id}
                    name={p.name}
                    image={imagesOf(p.images)[0] || null}
                    prices={cardPrices(p, orderType)}
                    stock={stockView(p.id)}
                    inCart={lines.some((l) => l.productId === p.id)}
                    onAdd={() => add(p)}
                    t={t}
                    money={money}
                  />
                );
              })}
              {grid.loading &&
                Array.from({ length: grid.products.length ? 3 : 9 }, (_, i) => (
                  <span key={`s${i}`} aria-hidden="true" className="block h-[236px] animate-pulse rounded-[14px] bg-ar-subtle" />
                ))}
            </div>
          )}
          {!grid.loading && !grid.failed && grid.products.length === 0 && (
            <p className="m-0 py-6 text-center text-[15px] text-ar-muted">{q ? t('editor.grid.noMatch', { q }) : t('editor.grid.empty')}</p>
          )}
          {grid.hasMore && !grid.loading && (
            <button type="button" className={`${outlineBtn} self-center`} onClick={grid.more}>
              {t('editor.grid.more')}
            </button>
          )}
        </div>

        {/* Cart */}
        <aside
          ref={cartRef}
          aria-label={t('editor.cart.label')}
          className={`w-full border-t border-ar-line bg-ar-surface min-[1100px]:w-[400px] min-[1100px]:flex-none min-[1100px]:border-l min-[1100px]:border-t-0 ${editing ? '' : 'scroll-mt-12'}`}
        >
          {/* Wide screens: the cart stays in view while the grid scrolls (65px = top bar, 48px more for the cart tabs).
              #1668: the whole column scrolls (nothing is pinned, so the items get all the room); no block shrinks, so the submit
              button keeps its 52px. */}
          <div
            className={`box-border flex flex-col gap-4 px-5 pb-24 pt-5 min-[1100px]:sticky min-[1100px]:overflow-y-auto min-[1100px]:pb-6 ${
              editing ? 'min-[1100px]:top-0 min-[1100px]:max-h-[calc(100vh-65px)]' : 'min-[1100px]:top-12 min-[1100px]:max-h-[calc(100vh-65px-48px)]'
            }`}
          >
            {editing && typeSwitch(false)}
            {orderType === 'RENT' && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setDaysOpen(true)}
                data-testid="cart-days"
                className={`hidden min-h-14 items-center gap-3 rounded-xl border px-3 py-2 text-left min-[1100px]:flex ${
                  pickup && ret ? 'border-ar-line-strong bg-ar-surface text-ar-ink' : 'border-dashed border-ar-primary bg-ar-primary-soft text-ar-primary-ink'
                }`}
              >
                <ShellIcon d="M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4" size={18} />
                <span className="min-w-0 flex-1 text-sm font-semibold">{daysLabel}</span>
                <span className="text-sm font-semibold text-ar-primary-ink">{pickup && ret ? t('editor.cart.change') : t('editor.cart.choose')}</span>
              </button>
            )}

            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setCustomerOpen(true)}
              disabled={!!locks?.customer}
              className={`flex min-h-14 items-center gap-3 rounded-xl border px-3 py-2 text-left ${
                locks?.customer ? 'cursor-not-allowed border-ar-line bg-ar-subtle' : `bg-ar-surface ${customer ? 'border-ar-line-strong' : 'border-dashed border-ar-line-strong'}`
              }`}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm text-ar-muted">{t('editor.cart.customer')}</span>
                <span className={`truncate text-[15px] font-semibold ${customer ? 'text-ar-ink' : 'text-ar-faint'}`}>
                  {customer ? [customer.name, customer.phone].filter(Boolean).join(' · ') : t('editor.cart.pickCustomer')}
                </span>
              </span>
              {!locks?.customer && <span className="text-sm font-semibold text-ar-primary-ink">{customer ? t('editor.cart.change') : t('editor.cart.choose')}</span>}
            </button>

            {loyalty.canUse && (
              <div className="flex flex-col gap-2 rounded-xl bg-ar-subtle px-3 py-2.5 text-sm">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={loyalty.usePoints}
                    onChange={(e) => loyalty.setUsePoints(e.target.checked)}
                    className="h-4 w-4 accent-ar-primary"
                  />
                  <span>
                    {t('editor.loyalty.use', {
                      points: loyalty.summary?.points ?? 0,
                    })}
                  </span>
                </label>
                {loyalty.usePoints && (
                  <span className="flex items-center gap-2">
                    <MoneyInput
                      value={loyalty.points}
                      onChange={(n) => loyalty.setPoints(Math.min(n, loyalty.max))}
                      label={t('editor.loyalty.points')}
                      className="flex-1"
                    />
                    <span className="text-ar-muted">{t('editor.loyalty.max', { max: loyalty.max })}</span>
                  </span>
                )}
                {loyalty.invalid && <span className="text-ar-danger">{t('editor.loyalty.invalid')}</span>}
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              <span className="text-xs font-bold uppercase tracking-[.06em] text-ar-muted">
                {t(orderType === 'RENT' ? 'editor.cart.rentItems' : 'editor.cart.saleItems', { count: itemCount })}
              </span>
              {lines.length === 0 ? (
                <p className="m-0 border-t border-ar-line-soft py-4 text-[15px] text-ar-muted">{t('editor.cart.empty')}</p>
              ) : (
                lines.map((l) => (
                  <CartLineRow
                    key={l.key}
                    line={l}
                    orderType={orderType}
                    total={lineTotal(l, orderType, days)}
                    minorUnit={minorUnit}
                    days={days}
                    status={statusOf(l)}
                    others={otherOutletsText(othersOf(l.productId))}
                    onQuantity={(n) => setLines((cur) => setQuantity(cur, l.key, n))}
                    onMode={(mode) => setLines((cur) => selectMode(cur, l.key, mode))}
                    onPrice={(price) => setLines((cur) => setLinePrice(cur, l.key, price, orderType))}
                    onNote={(note) => setLines((cur) => setLineNote(cur, l.key, note))}
                    t={t}
                    money={money}
                  />
                ))
              )}
            </div>

            {notesOpen ? (
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1.5 text-sm text-ar-muted">
                  {t('editor.notes.label')}
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t('editor.notes.placeholder')}
                    className={`${fieldClass} h-auto py-2.5 leading-[22px]`}
                  />
                </label>
                {editing ? (
                  <span className="text-xs text-ar-muted">{t('editor.notes.photosOnOrder')}</span>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {photos.map((f, i) => (
                      <PhotoThumb
                        key={`${f.name}-${i}`}
                        file={f}
                        label={t('editor.notes.removePhoto')}
                        onRemove={() => setPhotos((p) => p.filter((_, j) => j !== i))}
                      />
                    ))}
                    {photos.length < MAX_NOTE_IMAGES && (
                      <button
                        type="button"
                        disabled={compressing}
                        onClick={() => fileRef.current?.click()}
                        className="flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-[10px] border border-dashed border-ar-line-strong text-xs text-ar-muted hover:bg-ar-subtle disabled:opacity-60"
                      >
                        <ShellIcon d={ICONS.plus} size={16} />
                        {compressing
                          ? '…'
                          : t('editor.notes.addPhoto', {
                              count: photos.length,
                              max: MAX_NOTE_IMAGES,
                            })}
                      </button>
                    )}
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const files = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        void addPhotos(files);
                      }}
                    />
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setNotesOpen(true)}
                className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-ar-line-strong bg-ar-surface px-3 text-[15px] text-ar-ink-2 hover:bg-ar-subtle"
              >
                <ShellIcon d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={18} />
                {editing ? t('editor.notes.openEdit') : t('editor.notes.open')}
              </button>
            )}

            <div data-testid="cart-payment" className="flex flex-none flex-col gap-3 rounded-xl bg-ar-subtle p-4">
            <span className="text-xs font-bold uppercase tracking-[.06em] text-ar-muted">{t('editor.cart.payment')}</span>
            <div className="flex flex-col gap-2">
              <div className="flex justify-between text-[15px]">
                <span>{t(orderType === 'RENT' ? 'editor.money.rent' : 'editor.money.goods')}</span>
                <span className="tabular-nums">{money(totals.subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[15px]">
                <span>{t('editor.money.discount')}</span>
                {discountOpen ? (
                  <span className="flex items-center gap-1.5">
                    <MoneyInput
                      value={discountValue}
                      onChange={setDiscountValue}
                      label={t('editor.money.discount')}
                      suffix={discountType === 'percentage' ? '%' : undefined}
                      className="w-[130px]"
                    />
                    <select
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value === 'percentage' ? 'percentage' : 'amount')}
                      aria-label={t('editor.money.discountType')}
                      className="h-11 cursor-pointer rounded-xl border border-ar-line-strong bg-ar-surface px-2 text-sm text-ar-ink"
                    >
                      <option value="amount">{t('editor.money.amount')}</option>
                      <option value="percentage">%</option>
                    </select>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDiscountOpen(true)}
                    className="h-8 rounded-lg border border-ar-line bg-ar-surface px-2.5 text-sm font-semibold text-ar-primary-ink hover:bg-ar-subtle"
                  >
                    {t('editor.money.add')}
                  </button>
                )}
              </div>
              {discountTooHigh && (
                <p className="m-0 text-right text-sm font-medium text-ar-danger" role="alert">
                  {discountTooHigh}
                </p>
              )}
              {totals.discountAmount > 0 && discountType === 'percentage' && (
                <div className="flex justify-between text-sm text-ar-muted">
                  <span />
                  <span className="tabular-nums">−{money(totals.discountAmount)}</span>
                </div>
              )}
              {totals.loyaltyDiscount > 0 && (
                <div className="flex justify-between text-[15px]">
                  <span>{t('editor.money.loyalty')}</span>
                  <span className="tabular-nums">−{money(totals.loyaltyDiscount)}</span>
                </div>
              )}
              <div className="flex items-baseline justify-between border-t border-ar-line pt-2.5 font-bold">
                <span className="text-[15px]">{t('editor.money.total')}</span>
                <span className="text-2xl tabular-nums">{money(totals.totalAmount - totals.loyaltyDiscount)}</span>
              </div>
            </div>

            {orderType === 'RENT' && (
              staged ? (
                <StagePlanPanel
                  td={(key, values) => t(`installments.${key}`, values)}
                  money={money}
                  stages={stages}
                  todayKey={todayKey}
                  templates={planTemplates}
                  templateId={planTemplate?.id ?? ''}
                  onTemplate={(id) => {
                    setTemplatePick(id);
                    setPlanEdits(null);
                  }}
                  items={planItems}
                  canEdit={canEditStages}
                  onPercent={(index, value) => setPlanEdits(planItems.map((item, i) => (i === index ? { ...item, value } : item)))}
                  over={stagesOver}
                  firstAmount={firstAmount}
                  collect={collectChoice}
                  onCollect={setCollectChoice}
                />
              ) : (
              <>
                {/* Thế chân is taken at hand-over (Giao đồ / Thế chấp & phí), not here (#614); an edited order keeps its stored value. */}
                <label className="flex flex-col gap-1.5 text-sm text-ar-muted">
                  {t('editor.money.deposit')}
                  <MoneyInput value={totals.depositAmount} onChange={setDepositAmount} label={t('editor.money.deposit')} locked={!!locks?.deposit} />
                </label>
                {rentedMoney ? (
                  <div className="flex justify-between text-[15px] text-ar-unprepared" data-testid="cart-at-return">
                    <span>
                      {t(rentedMoney.kind === 'refund' ? 'editor.refundAtReturn' : rentedMoney.kind === 'collect' ? 'editor.collectAtReturn' : 'editor.atReturnNothing')}
                    </span>
                    <span className="font-bold tabular-nums">{rentedMoney.kind === 'nothing' ? t('detail.dialog.result.nothing') : money(rentedMoney.amount)}</span>
                  </div>
                ) : (
                <div className="flex flex-col gap-0.5">
                  <div className="flex justify-between text-[15px] text-ar-unprepared">
                    <span>{t('editor.money.dueAtPickup')}</span>
                    <span className="font-bold tabular-nums">{money(totals.dueAtPickup)}</span>
                  </div>
                  {totals.securityDeposit > 0 && (
                    <span className="text-right text-xs text-ar-muted">
                      {t('editor.money.includesSecurity', {
                        amount: money(totals.securityDeposit),
                      })}
                    </span>
                  )}
                </div>
                )}
              </>
              )
            )}

            {missing && lines.length > 0 && (
              <p className="m-0 text-sm text-ar-muted" role="status">
                {missing === 'price'
                  ? t('editor.missing.price', { name: lines.find((l) => needsPrice(l, orderType))?.name ?? '' })
                  : t(`editor.missing.${missing}`)}
              </p>
            )}
            {cta === 'blocked' && (
              <p className="m-0 rounded-xl bg-ar-danger-soft px-3 py-2.5 text-sm font-medium text-ar-danger" role="alert">
                {t('editor.overlap.blocked')}
              </p>
            )}
            {saleBlocked && (
              <p className="m-0 rounded-xl bg-ar-danger-soft px-3 py-2.5 text-sm font-medium text-ar-danger" role="alert" data-testid="sale-held">
                {t('editor.overlap.saleBlocked')}
              </p>
            )}
            <button
              type="button"
              onClick={() => void submit()}
              disabled={
                submitting || compressing || cta === 'blocked' || saleBlocked || !!discountTooHigh || stagesOver || (!!missing && missing !== 'days' && missing !== 'customer')
              }
              className="h-[52px] flex-none shrink-0 rounded-[14px] bg-ar-primary text-base font-semibold text-ar-on-primary hover:opacity-95 disabled:opacity-50"
            >
              {submitLabel}
            </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Phones: a bar that jumps to the cart */}
      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-ar-line bg-ar-surface px-4 py-3 min-[1100px]:hidden">
          <button
            type="button"
            onClick={() =>
              cartRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
              })
            }
            className={`${primaryBtn} h-12 w-full justify-between rounded-[14px] px-4`}
          >
            <span>{t('editor.bar', { count: itemCount })}</span>
            <span className="tabular-nums">{money(totals.totalAmount - totals.loyaltyDiscount)}</span>
          </button>
        </div>
      )}

      <VariantPicker
        product={picking}
        variants={picking ? loaiOf(picking) : []}
        freeOf={freeOfLoai}
        allowOverlap={overlap.allowed}
        daysChosen={orderType === 'SALE' || (!!pickup && !!ret)}
        onClose={() => setPicking(null)}
        onAdd={addLoai}
        t={t}
      />
      <DaysDialog
        open={daysOpen}
        pickup={pickup}
        ret={ret}
        todayKey={todayKey}
        weekdays={weekdays}
        maxDays={BUSINESS.MAX_RENTAL_DAYS}
        minDay={minDay}
        keepDay={keepDay}
        lockedStart={locks ? pickup : undefined}
        keepRet={locks ? draft?.ret || undefined : undefined}
        onApply={(a, b) => {
          setPickup(a);
          setRet(b);
          setDaysOpen(false);
        }}
        onClose={() => setDaysOpen(false)}
        t={t}
      />
      {/* Sửa đơn: iOS edits go to its review screen, not the create confirm; only the overlap warning here */}
      <Modal
        open={confirmOpen && editing}
        title={t('editor.overlap.title')}
        onClose={() => setConfirmOpen(false)}
        closeLabel={t('editor.close')}
        footer={
          <>
            <button type="button" className={outlineBtn} onClick={() => setConfirmOpen(false)}>
              {t('editor.cancel')}
            </button>
            <button type="button" className={primaryBtn} onClick={() => void submit(true)} disabled={submitting}>
              {t('editor.overlap.saveAnyway')}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-2 rounded-xl bg-ar-unprepared-bg px-3 py-2.5 text-[15px] text-ar-ink">
          {overlapLines.map((line, i) => (
            <p key={`${i}-${line}`} className="m-0">
              {line}
            </p>
          ))}
        </div>
      </Modal>
      <CreateConfirmDialog
        open={confirmOpen && !editing}
        view={confirmData}
        busy={submitting}
        onConfirm={() => void submit(true)}
        onClose={() => setConfirmOpen(false)}
        t={t}
        money={money}
      />
      <CustomerDialog
        open={customerOpen}
        merchantId={merchantId}
        onPick={(c) => {
          setCustomer(c);
          setCustomerOpen(false);
        }}
        onClose={() => setCustomerOpen(false)}
        t={t}
      />
      <ReceiptPreviewModal
        isOpen={!!receipt}
        onClose={() => {
          const number = (receipt as { orderNumber?: string } | null)?.orderNumber;
          setReceipt(null);
          router.push(number ? `/orders/${number}` : '/orders');
        }}
        order={receipt}
        outlet={(outlets.find((o) => o.id === outletId) || null) as ReceiptProps['outlet']}
        merchant={(user?.merchant || null) as ReceiptProps['merchant']}
      />
    </div>
  );
}

/** The create / update call failed: carry the API code so the screen can react to a 409 "trùng lịch". */
function scheduleError(res: { code?: string; error?: unknown }): Error {
  if (res.code === 'BLOCK_PRICE_MISMATCH') return new Error('BLOCK_PRICE_MISMATCH');
  return new Error(res.code === 'ORDER_SCHEDULE_CONFLICT' ? 'ORDER_SCHEDULE_CONFLICT' : String(res.error || 'SAVE_FAILED'));
}

function PhotoThumb({ file, label, onRemove }: { file: File; label: string; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <span className="relative block h-16 w-16 overflow-hidden rounded-[10px] border border-ar-line bg-ar-subtle">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="" className="h-full w-full object-cover" />}
      <button
        type="button"
        onClick={onRemove}
        aria-label={label}
        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/75"
      >
        <ShellIcon d={ICONS.close} size={12} />
      </button>
    </span>
  );
}
