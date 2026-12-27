'use client';

/**
 * Thêm / Sửa sản phẩm (#547): one form on the shell tokens for /products/add and /products/[id]/edit.
 * Same API calls as the shared ProductAddForm / ProductEdit it replaces (admin keeps those):
 * categoriesApi.getCategories, outletsApi.getOutletsByMerchant, productsApi.getProductById / createProduct /
 * updateProduct (multipart: JSON `data` + photo files) / syncProductEmbeddings / getProduct.
 * Rules and payload live in ./form-model (unit-tested).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useFormatCurrency, useToast } from '@rentalshop/ui';
import { useAuth, usePermissions } from '@rentalshop/hooks';
import { useWorkingUser } from '../../components/shell/use-outlet-choice';
import { categoriesApi, outletsApi, productsApi, type ProductGroupDetail } from '@rentalshop/utils';
import type { ProductCreateInput, ProductUpdateInput } from '@rentalshop/types';
import { ICONS, ShellIcon } from '../../components/shell/Icon';
import { cardClass, outlineBtn, primaryBtn, Skeleton, type T } from '../../orders/list/parts';
import { fieldClass } from '../../orders/create/parts';
import { BlockSetupDialog } from '../BlockSetupDialog';
import {
  MAX_PHOTOS,
  PHOTO_ACCEPT,
  buildPayload,
  defaultModeOf,
  branchShopHasSeveralBranches,
  canTickBranches,
  defaultListedOutletId,
  isBranchRole,
  sharedFieldsLockedFor,
  branchMayEditShared,
  roleMayCreateProducts,
  checkPhotos,
  emptyForm,
  firstError,
  formFromProduct,
  generateBarcode,
  imageSearchState,
  listingChanges,
  listingReminder,
  parseCount,
  removedAllSavedPhotos,
  saveBlockTable,
  turnOffBlock,
  setOutletListed,
  setOutletStock,
  setTotalStock,
  validateForm,
  type ErrorCode,
  type FieldKey,
  type FormState,
  type OutletLite,
  type ProductSource,
} from './form-model';
import { useProductsListHref } from '../list/useProductsListHref';
import { useProductVariantsEnabled } from '../variants/useProductVariantsEnabled';
import { VariantsCard } from './VariantsCard';
import {
  addVariant,
  cloneDrafts,
  createVariants,
  diffVariants,
  draftsFromGroup,
  removeUnsaved,
  sharedPriceTargets,
  syncMainStock,
  validateVariants,
  priceKey,
  variantsPriceBody,
  type VariantDraft,
  type VariantErrorCode,
} from './variants-form';
import { Modal } from '../../orders/create/parts';

const UPLOAD_ICON = 'M12 20V9M7 14l5-5 5 5M5 4h14';
const REFRESH_ICON = 'M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4';

const inputClass = `${fieldClass} font-normal`;
const errorBorder = 'border-ar-danger focus:border-ar-danger';
const labelText = 'text-sm font-semibold text-ar-ink-2';

type Category = { id: number; name: string };

interface Loaded {
  categories: Category[];
  outlets: OutletLite[];
  product: (ProductSource & { id: number; name: string; groupId?: number | null; ownPrice?: boolean | null }) | null;
  /** #1305 the main product of the edited loại (flag on); null for a plain product */
  group: ProductGroupDetail | null;
}

type LoadState = { kind: 'loading' } | { kind: 'failed' } | { kind: 'notFound' } | { kind: 'ready'; data: Loaded };

function useFormData(productId: number | null, merchantId: number | null, nonce: number, variantsOn: boolean | null): LoadState {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  useEffect(() => {
    // #1305 the form waits for the answer of the `productVariants` flag (a loại opens as a main product only when it is on)
    if (!merchantId || variantsOn === null) return;
    let cancelled = false;
    setState({ kind: 'loading' });
    Promise.all([
      categoriesApi.getCategories(),
      outletsApi.getOutletsByMerchant(merchantId),
      productId ? productsApi.getProductById(productId) : Promise.resolve(null),
    ])
      .then(async ([cats, outs, prod]) => {
        if (cancelled) return;
        if (productId && (!prod || !prod.success || !prod.data)) return setState({ kind: 'notFound' });
        if (!cats.success || !outs.success) return setState({ kind: 'failed' });
        const groupId = variantsOn ? (prod?.data as unknown as { groupId?: number | null } | undefined)?.groupId ?? null : null;
        const groupRes = groupId ? await productsApi.getProductGroup(groupId) : null;
        if (cancelled) return;
        if (groupId && (!groupRes || !groupRes.success || !groupRes.data)) return setState({ kind: 'failed' });
        const outletList = ((outs.data as { outlets?: OutletLite[] } | undefined)?.outlets || []).map((o) => ({
          id: o.id,
          name: o.name,
          address: o.address ?? null,
          isDefault: o.isDefault ?? null,
          isActive: o.isActive ?? null,
        }));
        setState({
          kind: 'ready',
          data: {
            categories: ((cats.data as Category[] | undefined) || []).map((c) => ({ id: c.id, name: c.name })),
            outlets: outletList,
            product: prod?.data ? (prod.data as unknown as Loaded['product']) : null,
            group: groupRes?.data ?? null,
          },
        });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [productId, merchantId, nonce, variantsOn]);
  return state;
}

// ----------------------------------------------------------------------------
// Small parts
// ----------------------------------------------------------------------------

function Card({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className={`${cardClass} flex flex-col gap-4 px-5 py-[18px]`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-bold text-ar-ink">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Field({
  id,
  label,
  required,
  hint,
  error,
  children,
}: {
  id?: string;
  label: string;
  required?: string;
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={labelText}>
        {label} {required && <span className="font-normal text-ar-danger">{required}</span>}
      </label>
      {children}
      {error ? (
        <span id={id ? `${id}-error` : undefined} className="text-sm text-ar-danger">
          {error}
        </span>
      ) : (
        hint && <span className="text-xs text-ar-muted">{hint}</span>
      )}
    </div>
  );
}

const group = (n: number) => {
  const [int, dec] = String(n).split('.');
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? `,${dec}` : '');
};

/** Money: digits only, shown with thousands dots (same as the Tạo đơn screen). */
function AmountInput({ id, value, onChange, invalid }: { id: string; value: number; onChange: (n: number) => void; invalid?: boolean }) {
  return (
    <input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      value={value ? group(value) : ''}
      placeholder="0"
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${id}-error` : undefined}
      onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
      className={`${inputClass} tabular-nums ${invalid ? errorBorder : ''}`}
    />
  );
}

/** #951: a price box. Empty = no price (null); "0" is a 0đ price and stays visible. */
function PriceInput({ id, value, onChange, invalid, unit }: { id: string; value: number | null; onChange: (n: number | null) => void; invalid?: boolean; unit?: string }) {
  const input = (
    <input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      value={value == null ? '' : group(value)}
      placeholder="—"
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${id}-error` : undefined}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '');
        onChange(digits ? Number(digits) : null);
      }}
      className={`${inputClass} tabular-nums ${unit ? 'pr-20' : ''} ${invalid ? errorBorder : ''}`}
    />
  );
  if (!unit) return input;
  return (
    <span className="relative block">
      {input}
      <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ar-faint">{unit}</span>
    </span>
  );
}

function CountInput({ id, value, onChange, invalid, label, disabled }: { id: string; value: number; onChange: (n: number) => void; invalid?: boolean; label?: string; disabled?: boolean }) {
  return (
    <input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      aria-label={label}
      disabled={disabled}
      value={value ? String(value) : ''}
      placeholder="0"
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(parseCount(e.target.value))}
      className={`${inputClass} w-full tabular-nums sm:w-28 ${invalid ? errorBorder : ''}`}
    />
  );
}

function Notice({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className={`${cardClass} flex flex-col items-start gap-3 px-5 py-6`}>
      <p className="m-0 text-[15px] text-ar-ink">{text}</p>
      {action}
    </div>
  );
}

function FormSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]" aria-busy="true">
      <div className="flex flex-col gap-4">
        {['h-36', 'h-40', 'h-56', 'h-28'].map((h) => (
          <Skeleton key={h} className={`w-full rounded-2xl ${h}`} />
        ))}
      </div>
      <Skeleton className="h-48 w-full rounded-2xl" />
    </div>
  );
}

// ----------------------------------------------------------------------------
// Photos
// ----------------------------------------------------------------------------

function Photos({
  kept,
  files,
  savedCount,
  onRemoveKept,
  onRemoveFile,
  onAdd,
  problems,
  t,
}: {
  kept: string[];
  files: File[];
  savedCount: number;
  onRemoveKept: (i: number) => void;
  onRemoveFile: (i: number) => void;
  onAdd: (list: FileList | null) => void;
  problems: string[];
  t: T;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  const count = kept.length + files.length;
  const full = count >= MAX_PHOTOS;
  const tiles = [...kept.map((src) => ({ src, isNew: false })), ...previews.map((src) => ({ src, isNew: true }))];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3">
        {tiles.map((tile, i) => (
          <div key={tile.src} className="relative h-[104px] w-[104px] overflow-hidden rounded-xl border border-ar-line bg-ar-subtle">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={tile.src} alt={t('form.photos.alt', { n: i + 1 })} className="h-full w-full object-cover" />
            {tile.isNew && (
              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-ar-primary px-1.5 py-0.5 text-xs font-semibold text-ar-on-primary">{t('form.photos.new')}</span>
            )}
            <button
              type="button"
              aria-label={t('form.photos.remove', { n: i + 1 })}
              onClick={() => (tile.isNew ? onRemoveFile(i - kept.length) : onRemoveKept(i))}
              className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/75"
            >
              <ShellIcon d={ICONS.close} size={14} />
            </button>
          </div>
        ))}
        {!full && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              onAdd(e.dataTransfer.files);
            }}
            className={`flex min-h-[104px] min-w-[220px] flex-1 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-3 text-center ${
              over ? 'border-ar-primary bg-ar-primary-soft' : 'border-ar-line bg-ar-surface-muted'
            }`}
          >
            <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-ar-ink-2">
              <ShellIcon d={UPLOAD_ICON} size={18} className="text-ar-muted" />
              {t('form.photos.drop')}
              <button type="button" onClick={() => inputRef.current?.click()} className="h-9 rounded-[10px] border border-ar-line-strong bg-ar-surface px-3 text-sm font-semibold text-ar-ink hover:bg-ar-subtle">
                {t('form.photos.pick')}
              </button>
            </span>
            <span className="text-xs text-ar-muted">{t('form.photos.hint')}</span>
          </div>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          onAdd(e.target.files);
          e.target.value = '';
        }}
      />
      <span className="text-sm tabular-nums text-ar-muted">{full ? t('form.photos.full') : t('form.photos.count', { count })}</span>
      {problems.length > 0 && (
        <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-ar-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {removedAllSavedPhotos(savedCount, kept.length, files.length) && <p className="m-0 text-sm text-ar-unprepared">{t('form.photos.keepNote')}</p>}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Image search (edit, products.manage) — was the strip under the old edit form
// ----------------------------------------------------------------------------

function ImageSearchCard({ productId, initialIndexedAt, disabled, t }: { productId: number; initialIndexedAt: unknown; disabled: boolean; t: T }) {
  const { toastSuccess, toastError } = useToast();
  const [indexedAt, setIndexedAt] = useState<unknown>(initialIndexedAt ?? null);
  const [queued, setQueued] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = queued ? 'updating' : imageSearchState(indexedAt, busy);

  const sync = async () => {
    setBusy(true);
    try {
      const res = await productsApi.syncProductEmbeddings(productId);
      if (!res.success) throw new Error('sync');
      const fresh = await productsApi.getProduct(productId);
      const next = (fresh.success ? (fresh.data as { embeddingGeneratedAt?: unknown })?.embeddingGeneratedAt : null) ?? (res.data as { embeddingGeneratedAt?: unknown } | undefined)?.embeddingGeneratedAt ?? null;
      setIndexedAt(next);
      setQueued(!next);
      toastSuccess(t('form.imageSearch.title'), next ? t('form.imageSearch.readyToast') : t('form.imageSearch.queuedToast'));
    } catch {
      toastError(t('form.imageSearch.title'), t('form.imageSearch.failed'));
    } finally {
      setBusy(false);
    }
  };

  const pill =
    state === 'ready' ? 'bg-ar-done-bg text-ar-done' : state === 'updating' ? 'bg-ar-primary-soft text-ar-primary-ink' : 'bg-ar-subtle text-ar-muted';
  return (
    <Card title={t('form.imageSearch.title')} aside={<span className={`rounded-full px-2.5 py-1 text-xs font-bold ${pill}`}>{t(`form.imageSearch.${state}`)}</span>}>
      <p className="m-0 text-sm text-ar-muted">{t('form.imageSearch.hint')}</p>
      <button type="button" onClick={sync} disabled={busy || disabled} className={`${outlineBtn} self-start`}>
        <ShellIcon d={REFRESH_ICON} size={16} />
        {t('form.imageSearch.update')}
      </button>
    </Card>
  );
}

// ----------------------------------------------------------------------------
// Page
// ----------------------------------------------------------------------------

export function ProductFormPage({ productId }: { productId: number | null }) {
  const isEdit = productId != null;
  const router = useRouter();
  const t = useTranslations('products.web') as unknown as T;
  const { toastSuccess, toastError } = useToast();
  const { user } = useAuth();
  const { hasPermission, canCreateProducts, canUpdateProducts, canManageProducts } = usePermissions();
  const typedUser = useWorkingUser(user) as unknown as { role?: string; merchantId?: number; merchant?: { id?: number }; outletId?: number; outlet?: { id?: number } } | null;
  const merchantId = Number(typedUser?.merchant?.id || typedUser?.merchantId) || null;
  // Prices only with products.manage and never for OUTLET_STAFF (same as iOS ProductAccess.showsPriceFields, #460)
  const canEditPricing = hasPermission('products.manage') && typedUser?.role !== 'OUTLET_STAFF';
  const allowed = isEdit ? canUpdateProducts : canCreateProducts && roleMayCreateProducts(typedUser?.role);
  // #825: a branch role saves stock only at its own outlet; OUTLET_STAFF also cannot change the shared fields
  const branchOutletId = isBranchRole(typedUser?.role) ? Number(typedUser?.outletId ?? typedUser?.outlet?.id) || undefined : undefined;
  const sharedLocked = isEdit && sharedFieldsLockedFor(typedUser?.role);

  // #1341: the branch chosen in the product list (?outlet=) is ticked on a new product
  const searchParams = useSearchParams();
  const preferredOutletId = Number(searchParams?.get('outlet')) || undefined;
  const canTick = canTickBranches(typedUser?.role);

  const [nonce, setNonce] = useState(0);
  // #1305 flag on: the form has the "Sản phẩm con" block; off: the form is exactly as before
  const variantsOn = useProductVariantsEnabled();
  const load = useFormData(allowed ? productId : null, allowed ? merchantId : null, nonce, variantsOn);
  const data = load.kind === 'ready' ? load.data : null;

  const [form, setForm] = useState<FormState | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, ErrorCode>>>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const money = useFormatCurrency();
  // #1305 loại: the drafts being edited, the loại as loaded (what Save compares with), and the shared price as loaded
  const [drafts, setDrafts] = useState<VariantDraft[]>([]);
  const savedDrafts = useRef<VariantDraft[]>([]);
  const savedPrice = useRef('');
  const [variantErrors, setVariantErrors] = useState<Record<string, VariantErrorCode>>({});
  const [removing, setRemoving] = useState<VariantDraft | null>(null);

  useEffect(() => {
    if (!data) return;
    const group = data.group && data.product ? data.group : null;
    let next: FormState;
    let loaded: VariantDraft[] = [];
    if (group && data.product) {
      // #1305 a loại: the form is its main product: the group name, the shared part from this loại, the shared price from a
      // loại that follows it (one without "Giá riêng"), the quantity from the sum of the loại
      const priceFrom: ProductSource = data.product.ownPrice ? ((group.variants.find((v) => !v.ownPrice) as unknown as ProductSource | undefined) ?? data.product) : data.product;
      const base = formFromProduct(
        { ...data.product, rentPrice: priceFrom.rentPrice, salePrice: priceFrom.salePrice, pricingType: priceFrom.pricingType, pricingOptions: priceFrom.pricingOptions },
        data.outlets,
        data.categories,
      );
      loaded = draftsFromGroup(group.variants, data.outlets.map((o) => o.id));
      next = syncMainStock({ ...base, name: group.name }, loaded);
    } else {
      next = data.product ? formFromProduct(data.product, data.outlets, data.categories) : emptyForm(data.outlets, data.categories, generateBarcode(), preferredOutletId);
    }
    savedDrafts.current = cloneDrafts(loaded);
    savedPrice.current = priceKey(next);
    setDrafts(loaded);
    setVariantErrors({});
    setForm(next);
    setFiles([]);
    setErrors({});
  }, [data, preferredOutletId]);

  /** #1305 the loại changed: the form's quantity follows (main quantity = the sum) */
  const changeDrafts = useCallback((next: VariantDraft[], nextForm?: FormState) => {
    setDrafts(next);
    setForm((f) => (f ? syncMainStock(nextForm ?? f, next) : f));
    setVariantErrors({});
    setFailed(false);
    setErrors((e) => (e.totalStock || e.outletStock ? { ...e, totalStock: undefined, outletStock: undefined } : e));
  }, []);

  const patch = useCallback((next: Partial<FormState> | ((f: FormState) => FormState), clear?: FieldKey[]) => {
    setForm((f) => (f ? (typeof next === 'function' ? next(f) : { ...f, ...next }) : f));
    if (clear) setErrors((e) => (clear.some((k) => e[k]) ? Object.fromEntries(Object.entries(e).filter(([k]) => !clear.includes(k as FieldKey))) : e));
    setFailed(false);
  }, []);

  // #1627 the add form goes back to the list with the filters and page it had (edit goes back to the product)
  const listHref = useProductsListHref();
  const back = isEdit ? `/products/${productId}` : listHref;
  const title = isEdit ? t('form.titleEdit') : t('form.titleAdd');
  const backLabel = isEdit && data?.product ? data.product.name : t('form.back');

  const header = (
    <div className="flex flex-col gap-1">
      <Link href={back} className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-ar-muted no-underline hover:text-ar-ink">
        <ShellIcon d={ICONS.chevronLeft} size={16} />
        <span className="max-w-[60vw] truncate">{backLabel}</span>
      </Link>
      <h1 className="m-0 text-2xl font-bold text-ar-ink">{title}</h1>
    </div>
  );
  const wrap = (body: React.ReactNode) => (
    <div className="mx-auto box-border flex w-full max-w-[1280px] flex-col gap-4 px-4 pt-6 text-ar-ink sm:px-8">
      {header}
      {body}
    </div>
  );

  if (!allowed) {
    return wrap(<Notice text={isEdit ? t('form.noEdit') : t('form.noCreate')} action={<Link href={back} className={outlineBtn}>{t('form.back')}</Link>} />);
  }
  if (load.kind === 'notFound') return wrap(<Notice text={t('form.notFound')} action={<Link href={listHref} className={outlineBtn}>{t('form.back')}</Link>} />);
  if (load.kind === 'failed') {
    return wrap(
      <Notice
        text={t('form.loadFailed')}
        action={
          <button type="button" onClick={() => setNonce((n) => n + 1)} className={outlineBtn}>
            {t('form.retry')}
          </button>
        }
      />,
    );
  }
  if (!data || !form) return wrap(<FormSkeleton />);
  if (data.categories.length === 0) return wrap(<Notice text={t('form.needCategory')} action={<Link href="/categories" className={outlineBtn}>{t('form.goCategories')}</Link>} />);
  if (data.outlets.length === 0) return wrap(<Notice text={t('form.needOutlet')} action={<Link href="/outlets" className={outlineBtn}>{t('form.goOutlets')}</Link>} />);

  // #1249: a saved day table; leaving "Theo ngày" for "Theo lần" must tell the API to drop it
  const err = (k: FieldKey) => (errors[k] ? t(`form.errors.${errors[k]}`) : undefined);
  // #1305 the product has loại (flag on): the main quantity is their sum and the code lives on each loại
  const hasLoai = variantsOn === true && drafts.length > 0;
  const savedPhotos = data.product ? formFromProduct(data.product, [], []).keptImages.length : 0;
  // #1341: a branch role is only given its own branch by the outlet list, so the product tells whether the shop has several
  const branchSeesSeveral = branchOutletId != null && isEdit && branchShopHasSeveralBranches(data.product);
  const multiOutlet = data.outlets.length > 1 || branchSeesSeveral;
  // the "Hiện ở chi nhánh" tick shows when the shop has two or more open branches (a one-branch shop never sees it)
  const showTicks = data.outlets.filter((o) => o.isActive !== false).length > 1 || branchSeesSeveral;
  // a branch role sees its own row only (mockup B3f); the owner sees every branch
  const shownOutlets = branchOutletId != null ? data.outlets.filter((o) => o.id === branchOutletId) : data.outlets;
  const currentOutletId = defaultListedOutletId(data.outlets, preferredOutletId);
  // units on rent per branch (saved rows) for the reminder under an unticked branch
  const rentingOf: Record<number, number> = {};
  for (const row of data.product?.outletStock || []) {
    const id = row?.outlet?.id ?? row?.outletId;
    if (typeof id === 'number') rentingOf[id] = Number(row.renting) || 0;
  }
  // #825: OUTLET_ADMIN / kho change shared fields only of a product their outlet holds (the API refuses the others)
  const locked = sharedLocked || (isEdit && branchOutletId != null && !!data.product && !branchMayEditShared(data.product, branchOutletId));

  const addFiles = (list: FileList | null) => {
    if (!list || locked) return;
    const { accepted, rejected } = checkPhotos(form.keptImages.length + files.length, Array.from(list));
    setFiles((f) => [...f, ...accepted]);
    setProblems(rejected.map((r) => t(`form.photos.problem${r.problem[0].toUpperCase()}${r.problem.slice(1)}`, { name: r.name })));
    setFailed(false);
  };

  /**
   * The calls of one save. A plain product is saved as it always was (create / PUT). #1305 with loại: create sends
   * `variants`; a plain product with its first loại is saved, then POST /variants; a main product writes the loại that
   * changed (see ./variants-form). `partial` = something was written before a call failed.
   */
  const save = async (): Promise<{ ok: boolean; partial?: boolean; id?: number }> => {
    const basePayload = (f: FormState) =>
      buildPayload(f, { canEditPricing, productId: productId ?? undefined, merchantId: merchantId ?? undefined, branchOutletId, stockOnly: locked });
    const withLoai = variantsOn === true && drafts.length > 0;

    if (!withLoai) {
      const payload = basePayload(form);
      const res = isEdit
        ? await productsApi.updateProduct(productId, payload as unknown as ProductUpdateInput, files)
        : await productsApi.createProduct(payload as unknown as ProductCreateInput, files);
      return { ok: !!res.success, id: (res.data as { id?: number } | undefined)?.id };
    }

    const stockOnly = locked;
    const ticks = !isEdit && branchOutletId == null && form.outletStock.length > 1 ? form.listed : undefined;
    if (!isEdit) {
      const payload = { ...basePayload(form), variants: createVariants(drafts, { canEditPricing, branchOutletId, ticks }) };
      const res = await productsApi.createProduct(payload as unknown as ProductCreateInput, files);
      return { ok: !!res.success, id: (res.data as { id?: number } | undefined)?.id };
    }

    const diff = diffVariants(savedDrafts.current, drafts, { canEditPricing, branchOutletId, stockOnly, ownPriceMode: data.product ? defaultModeOf(data.product) : 'FIXED' });
    let wrote = false;
    const put = async (id: number, body: Record<string, unknown>, photos?: File[]) => {
      const res = await productsApi.updateProduct(id, body as unknown as ProductUpdateInput, photos);
      if (res.success) wrote = true;
      return !!res.success;
    };

    if (data.group) {
      // a main product: this loại carries the shared part (and the photos), the others only what changed
      const anchor = drafts.find((d) => d.id === productId);
      const priceChanged = canEditPricing && !stockOnly && priceKey(form) !== savedPrice.current;
      const priceBody = priceChanged ? variantsPriceBody(form) : {};
      const followers = new Set(sharedPriceTargets(drafts));
      const updates = new Map(diff.updates.map((u) => [u.id, u.body]));
      for (const id of followers) if (priceChanged) updates.set(id, { id, ...(updates.get(id) ?? {}), ...priceBody });
      const shared = stockOnly ? {} : { description: form.description, categoryId: form.categoryId, deposit: form.deposit, images: form.keptImages };
      const anchorBody = { id: productId, ...shared, ...(updates.get(productId) ?? {}) };
      updates.delete(productId);
      if (anchor && (!stockOnly || Object.keys(anchorBody).length > 1 || files.length > 0)) {
        if (!(await put(productId, anchorBody, files))) return { ok: false, partial: wrote };
      }
      for (const [id, body] of updates) if (!(await put(id, body))) return { ok: false, partial: wrote };
      if (!stockOnly && form.name.trim() !== data.group.name) {
        const renamed = await productsApi.updateProductGroup(data.group.id, { name: form.name.trim() });
        if (!renamed.success) return { ok: false, partial: wrote };
        wrote = true;
      }
      if (diff.adds.length > 0) {
        const added = await productsApi.addVariants(productId, { variants: diff.adds as never });
        if (!added.success) return { ok: false, partial: wrote };
        wrote = true;
      }
      for (const id of diff.removes) {
        const gone = await productsApi.deleteProduct(id);
        if (!gone.success) return { ok: false, partial: wrote };
        wrote = true;
      }
      return { ok: true, id: productId };
    }

    // a plain product gets its first loại: it keeps its quantity and code (the first loại), then the others are added
    const first = drafts[0];
    const asProduct: FormState = { ...form, barcode: first.barcode, outletStock: first.stock.map((r) => ({ ...r })), totalStock: first.stock.reduce((n, r) => n + r.stock, 0) };
    const res = await productsApi.updateProduct(productId, basePayload(asProduct) as unknown as ProductUpdateInput, files);
    if (!res.success) return { ok: false };
    const added = await productsApi.addVariants(productId, { variantName: first.name.trim(), variants: diff.adds as never });
    if (!added.success) return { ok: false, partial: true };
    return { ok: true, id: productId };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // #1603 the owner keeps one open branch ticked at least
    const openOutletIds = data.outlets.filter((o) => o.isActive !== false).map((o) => o.id);
    const requireBranchAmong = showTicks && canTick && branchOutletId == null ? openOutletIds : undefined;
    const found = validateForm(form, { canEditPricing, requireBranchAmong, isEdit });
    setErrors(found);
    const first = firstError(found);
    if (first) {
      const target = first === 'listed' ? `pf-listed-${openOutletIds[0]}` : `pf-${first}`;
      (document.getElementById(target) || document.getElementById('pf-totalStock'))?.focus();
      return;
    }
    // #1305 each loại has a name, no two the same
    const loaiErrors = variantsOn === true && drafts.length > 0 ? validateVariants(drafts) : {};
    setVariantErrors(loaiErrors);
    if (Object.keys(loaiErrors).length > 0) {
      document.querySelector<HTMLElement>('[data-testid="variants-card"] [aria-invalid="true"]')?.focus();
      return;
    }
    setSaving(true);
    setFailed(false);
    try {
      const res = await save();
      // A refused save comes back as success=false; the global error handler shows the API message.
      if (!res.ok) {
        setFailed(true);
        // part of the loại may be saved already: show what the server has
        if (res.partial) setNonce((n) => n + 1);
        return;
      }
      // #1341: the ticks have their own route (PUT /api/products/listing), only the owner calls it, one call per branch.
      // It never refuses an untick; if a call fails the product is saved and the form stays to try again.
      if (isEdit && canTick) {
        for (const change of listingChanges(form)) {
          const done = await productsApi.setBranchListing({ outletId: change.outletId, productIds: [productId], isListed: change.isListed });
          if (!done.success) {
            toastError(t('form.listing.saveFailed'));
            setNonce((n) => n + 1);
            return;
          }
        }
      }
      const id = isEdit ? productId : res.id;
      toastSuccess(isEdit ? t('form.saved') : t('form.created'));
      router.push(id ? `/products/${id}` : listHref);
    } catch (error) {
      setFailed(true);
      toastError(isEdit ? t('form.saveFailed') : t('form.createFailed'), error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const blockSummary = form.block
    ? t(form.block.extraMode === 'EXTRA_PER_DAY' ? 'form.block.summaryExtra' : 'form.block.summaryHold', { count: form.block.tiers.length, extra: money(form.block.extraPrice ?? 0) })
    : '';
  const blockPrices = form.block
    ? [0, form.block.tiers.length - 1]
        .filter((i, k, a) => a.indexOf(i) === k)
        .map((i) => `${t('detail.block.dayRow', { n: form.block!.startDay + i })} ${money(form.block!.tiers[i] ?? 0)}`)
        .join(' · ')
    : '';

  return wrap(
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {locked && <p className="m-0 rounded-xl border border-ar-line bg-ar-surface-muted px-4 py-3 text-sm text-ar-ink-2">{t(sharedLocked ? 'form.branchLocked' : 'form.branchNotHeld')}</p>}
          <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <Card title={t('form.sections.info')}>
            <Field id="pf-name" label={t('form.name')} required={t('form.required')} error={err('name')}>
              <input
                id="pf-name"
                value={form.name}
                maxLength={200}
                placeholder={t('form.namePlaceholder')}
                aria-invalid={!!errors.name || undefined}
                onChange={(e) => patch({ name: e.target.value }, ['name'])}
                className={`${inputClass} ${errors.name ? errorBorder : ''}`}
              />
            </Field>
            <Field id="pf-description" label={t('form.description')}>
              <textarea
                id="pf-description"
                rows={3}
                value={form.description}
                placeholder={t('form.descriptionPlaceholder')}
                onChange={(e) => patch({ description: e.target.value })}
                className={`${inputClass} h-auto resize-y py-2.5`}
              />
            </Field>
          </Card>

          <Card title={t('form.sections.photos')}>
            <Photos
              kept={form.keptImages}
              files={files}
              savedCount={savedPhotos}
              onRemoveKept={(i) => patch((f) => ({ ...f, keptImages: f.keptImages.filter((_, j) => j !== i) }))}
              onRemoveFile={(i) => setFiles((list) => list.filter((_, j) => j !== i))}
              onAdd={addFiles}
              problems={problems}
              t={t}
            />
          </Card>

          <Card title={t('form.sections.pricing')}>
            {canEditPricing ? (
              <>
                <Field id="pf-perRental" label={t('form.perRental')} error={err('perRental')}>
                  <PriceInput id="pf-perRental" value={form.perRental} invalid={!!errors.perRental} unit={t('form.unitOnce')} onChange={(n) => patch({ perRental: n }, ['perRental'])} />
                </Field>
                <Field id="pf-perDay" label={t('form.perDay')} error={err('perRental')}>
                  <PriceInput id="pf-perDay" value={form.perDay} unit={t('form.unitDay')} onChange={(n) => patch({ perDay: n }, ['perRental'])} />
                </Field>
                <div className="flex flex-col gap-1.5" data-block-row>
                  <span className={labelText}>{t('form.blockRow')}</span>
                  <button type="button" onClick={() => setSetupOpen(true)} aria-label={t('form.block.edit')} data-block-summary className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-ar-line-strong px-4 py-2 text-left hover:bg-ar-subtle">
                    {form.block ? (
                      <span className="flex min-w-0 flex-col">
                        <span className="text-[15px] font-semibold text-ar-ink">{blockSummary}</span>
                        <span className="text-xs text-ar-muted">{blockPrices}</span>
                      </span>
                    ) : (
                      <span className="text-[15px] text-ar-muted">{t('form.blockNotSet')}</span>
                    )}
                    <span aria-hidden className="text-xl text-ar-muted">›</span>
                  </button>
                </div>
                <div className="grid gap-4 border-t border-ar-subtle pt-4 sm:grid-cols-3">
                  <Field id="pf-deposit" label={t('form.deposit')} error={err('deposit')}>
                    <AmountInput id="pf-deposit" value={form.deposit} invalid={!!errors.deposit} onChange={(n) => patch({ deposit: n }, ['deposit'])} />
                  </Field>
                  <Field id="pf-salePrice" label={t('form.salePrice')} error={err('salePrice')}>
                    <PriceInput id="pf-salePrice" value={form.salePrice} invalid={!!errors.salePrice} onChange={(n) => patch({ salePrice: n }, ['salePrice'])} />
                  </Field>
                  <Field id="pf-costPrice" label={t('form.costPrice')} hint={t('form.costHint')}>
                    <AmountInput id="pf-costPrice" value={form.costPrice} onChange={(n) => patch({ costPrice: n })} />
                  </Field>
                </div>
              </>
            ) : (
              <>
                <p className="m-0 text-sm text-ar-muted">{t('form.staffPrices')}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="pf-deposit" label={t('form.deposit')} error={err('deposit')}>
                    <AmountInput id="pf-deposit" value={form.deposit} invalid={!!errors.deposit} onChange={(n) => patch({ deposit: n }, ['deposit'])} />
                  </Field>
                </div>
              </>
            )}
          </Card>
          </fieldset>

          <Card
            title={t(showTicks ? 'form.sections.stockListing' : 'form.sections.stock')}
            aside={multiOutlet && branchOutletId == null ? <span className="text-sm font-semibold tabular-nums text-ar-ink-2">{t('form.sum', { count: form.totalStock })}</span> : undefined}
          >
            {multiOutlet ? (
              <div className="flex flex-col gap-1.5">
                <span className={labelText}>
                  {t('form.perOutlet')} <span className="font-normal text-ar-danger">{t('form.required')}</span>
                </span>
                {errors.listed && (
                  <p role="alert" data-testid="pf-listed-error" className="m-0 rounded-lg border border-ar-danger px-3 py-2 text-sm text-ar-danger">
                    {err('listed')}
                  </p>
                )}
                {showTicks && (
                  <div aria-hidden className="grid grid-cols-[minmax(0,1fr)_7rem_8.5rem] items-center gap-x-4 text-xs font-bold uppercase tracking-[0.06em] text-ar-muted max-sm:hidden">
                    <span>{t('form.listing.branch')}</span>
                    <span>{t('form.listing.stock')}</span>
                    <span>{t('form.listing.column')}</span>
                  </div>
                )}
                <ul className="m-0 flex list-none flex-col p-0">
                  {shownOutlets.map((o, i) => {
                    const row = form.outletStock.find((r) => r.outletId === o.id);
                    const ticked = form.listed[o.id] === true;
                    const open = o.isActive !== false;
                    const reminder = showTicks && open ? listingReminder({ isListed: ticked, stock: row?.stock ?? 0, renting: rentingOf[o.id] ?? 0 }) : null;
                    return (
                      <li key={o.id} data-testid={`pf-branch-${o.id}`} className="flex flex-col gap-1.5 border-t border-ar-subtle py-2.5 first:border-t-0">
                        <div className={`grid items-center gap-x-4 gap-y-2 ${showTicks ? 'sm:grid-cols-[minmax(0,1fr)_7rem_8.5rem]' : 'sm:grid-cols-[minmax(0,1fr)_auto]'}`}>
                          <span className="flex min-w-0 flex-col">
                            <span className="font-semibold text-ar-ink">{o.name}</span>
                            {o.address && <span className="truncate text-sm text-ar-muted">{o.address}</span>}
                          </span>
                          <CountInput
                            id={i === 0 ? 'pf-totalStock' : `pf-outlet-${o.id}`}
                            label={t('form.quantityOf', { outlet: o.name })}
                            value={row?.stock ?? 0}
                            invalid={!!errors.totalStock}
                            disabled={(branchOutletId != null && o.id !== branchOutletId) || hasLoai}
                            onChange={(n) => patch((f) => setOutletStock(f, o.id, n), ['totalStock', 'outletStock'])}
                          />
                          {showTicks && (
                            <span className={`flex flex-col gap-0.5 ${canTick ? '' : 'opacity-60'}`}>
                              {open ? (
                                <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ar-ink">
                                  <input
                                    type="checkbox"
                                    id={`pf-listed-${o.id}`}
                                    checked={ticked}
                                    disabled={!canTick}
                                    aria-label={t('form.listing.tickOf', { outlet: o.name })}
                                    onChange={(e) => patch((f) => setOutletListed(f, o.id, e.target.checked), ['listed'])}
                                    className="h-[18px] w-[18px] cursor-pointer accent-ar-primary disabled:cursor-not-allowed"
                                  />
                                  {!isEdit && ticked && o.id === currentOutletId ? <span className="text-xs text-ar-muted">{t('form.listing.current')}</span> : null}
                                </label>
                              ) : (
                                <span className="text-sm text-ar-faint">—</span>
                              )}
                              {!canTick && open && <span className="text-xs text-ar-muted">{t('form.listing.ownerOnly')}</span>}
                            </span>
                          )}
                        </div>
                        {reminder && (
                          <p role="note" data-testid={`pf-reminder-${o.id}`} className="m-0 rounded-lg bg-ar-surface-muted px-3 py-2 text-sm text-ar-ink-2">
                            {reminder.renting > 0
                              ? t('form.listing.reminder', { stock: reminder.stock, renting: reminder.renting })
                              : t('form.listing.reminderNoRent', { stock: reminder.stock })}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {(errors.totalStock || errors.outletStock) && <span className="text-sm text-ar-danger">{err('totalStock') || err('outletStock')}</span>}
                {hasLoai && <span className="text-xs text-ar-muted">{t('variants.mainLocked')}</span>}
              </div>
            ) : (
              // #1610: one branch: no branch name under the quantity
              <Field id="pf-totalStock" label={t('form.quantity')} required={t('form.required')} error={err('totalStock') || err('outletStock')} hint={hasLoai ? t('variants.mainLocked') : undefined}>
                <CountInput id="pf-totalStock" value={form.totalStock} invalid={!!errors.totalStock} disabled={hasLoai} onChange={(n) => patch((f) => setTotalStock(f, n), ['totalStock', 'outletStock'])} />
              </Field>
            )}
          </Card>

          {/* #1305 "Sản phẩm con": below the quantity (flag on) */}
          {variantsOn === true && (hasLoai || !locked) && (
            <VariantsCard
              drafts={drafts}
              outlets={shownOutlets.map((o) => ({ id: o.id, name: o.name }))}
              branchOutletId={branchOutletId}
              canEditPricing={canEditPricing}
              stockOnly={locked}
              editingPlain={isEdit && !data.group}
              errors={variantErrors}
              onAdd={() => changeDrafts(addVariant(drafts, form))}
              onPatch={(key, change) => changeDrafts(drafts.map((d) => (d.key === key ? { ...d, ...change } : d)))}
              onSetStock={(key, outletId, stock) =>
                changeDrafts(drafts.map((d) => (d.key === key ? { ...d, stock: d.stock.map((r) => (r.outletId === outletId ? { ...r, stock: Math.max(0, stock) } : r)) } : d)))
              }
              onRemoveUnsaved={(key) => {
                const r = removeUnsaved(drafts, key, form);
                changeDrafts(r.drafts, r.form);
              }}
              onRemoveSaved={(d) => setRemoving(d)}
              t={t}
            />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <Card title={t('form.sections.organise')}>
            <Field id="pf-categoryId" label={t('form.category')} required={t('form.required')} error={err('categoryId')}>
              <select
                id="pf-categoryId"
                value={form.categoryId || ''}
                onChange={(e) => patch({ categoryId: Number(e.target.value) || 0 }, ['categoryId'])}
                className={`${inputClass} cursor-pointer ${errors.categoryId ? errorBorder : ''}`}
              >
                {!form.categoryId && <option value="">—</option>}
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            {!hasLoai && (
            <Field id="pf-barcode" label={t('form.barcode')} hint={t('form.barcodeHint')}>
              <div className="flex gap-2">
                <input
                  id="pf-barcode"
                  value={form.barcode}
                  maxLength={64}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => patch({ barcode: e.target.value })}
                  className={`${inputClass} min-w-0 flex-1 font-mono tabular-nums`}
                />
                <button
                  type="button"
                  onClick={() => patch({ barcode: generateBarcode() })}
                  className={`${outlineBtn} h-11 w-11 shrink-0 rounded-xl px-0`}
                  aria-label={t('form.generate')}
                  title={t('form.generate')}
                >
                  <ShellIcon d={REFRESH_ICON} size={18} />
                </button>
              </div>
            </Field>
            )}
          </Card>
          </fieldset>
          {isEdit && canManageProducts && data.product && (
            <ImageSearchCard productId={data.product.id} initialIndexedAt={data.product.embeddingGeneratedAt} disabled={saving} t={t} />
          )}
        </div>
      </div>

      <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-ar-line bg-ar-page/95 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        {failed && (
          <span role="alert" className="mr-auto text-sm text-ar-danger">
            {isEdit ? t('form.saveFailed') : t('form.createFailed')}
          </span>
        )}
        <Link href={back} className={`${outlineBtn} h-11 rounded-xl px-[18px]`} aria-disabled={saving || undefined}>
          {t('form.cancel')}
        </Link>
        <button type="submit" disabled={saving} className={`${primaryBtn} h-11 rounded-xl px-[22px]`}>
          {!isEdit && !saving && <ShellIcon d={ICONS.plus} size={18} />}
          {saving ? (isEdit ? t('form.saving') : t('form.creating')) : isEdit ? t('form.save') : t('form.create')}
        </button>
      </div>
      {/* #1305 delete a saved loại: sent with Save (refused while it has an open order) */}
      <Modal
        open={removing != null}
        title={t('variants.removeTitle')}
        onClose={() => setRemoving(null)}
        closeLabel={t('close')}
        footer={
          <>
            <button type="button" onClick={() => setRemoving(null)} className={outlineBtn}>
              {t('variants.removeCancel')}
            </button>
            <button
              type="button"
              data-testid="variant-remove-confirm"
              onClick={() => {
                if (removing) changeDrafts(drafts.filter((d) => d.key !== removing.key));
                setRemoving(null);
              }}
              className="inline-flex h-10 items-center rounded-[10px] bg-ar-danger px-4 text-[15px] font-semibold text-white hover:opacity-95"
            >
              {t('variants.removeConfirm')}
            </button>
          </>
        }
      >
        <p className="m-0 text-[15px] text-ar-ink">{t('variants.removeText', { name: removing?.name ?? '' })}</p>
      </Modal>
      {setupOpen && (
        <BlockSetupDialog
          initial={form.block}
          canTurnOff
          excludeProductId={productId ?? undefined}
          onClose={() => setSetupOpen(false)}
          onSave={(block) => {
            patch((f) => saveBlockTable(f, block));
            setSetupOpen(false);
          }}
          onTurnOff={() => {
            patch((f) => turnOffBlock(f));
            setSetupOpen(false);
          }}
        />
      )}
    </form>,
  );
}

