'use client';

/**
 * Chi tiết sản phẩm (#547) on the shell tokens. Same API calls as the old page (productsApi.getProductById,
 * productsApi.deleteProduct); prices by kind come from ../list/list-model, the default mode from ../form/form-model.
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useFormatCurrency, useToast } from '@rentalshop/ui';
import { useAuth, useOutletsData, usePermissions } from '@rentalshop/hooks';
import { useWorkingUser } from '../../components/shell/use-outlet-choice';
import { productsApi, SHOP_TIMEZONE, type ProductGroupDetail } from '@rentalshop/utils';
import { ICONS, ShellIcon } from '../../components/shell/Icon';
import { cardClass, outlineBtn, primaryBtn, Skeleton, type T } from '../../orders/list/parts';
import { Modal } from '../../orders/create/parts';
import { PRODUCT_ICON } from '../list/parts';
import { BARCODE_ICON } from '../labels/LabelSheet';
import { ownStockRows, productPrices, type ProductLike } from '../list/list-model';
import { useProductsListHref } from '../list/useProductsListHref';
import { draftFromProduct, savedBlock } from '../block-model';
import { publicPriceModeFlag, showPublicPriceFlag } from '../../settings/settings-model';
import { shopPageStatus, type PriceKindsSource, type ShopPageStatus } from '../../[tenantKey]/products/lib/public-price';
import { defaultModeOf, imagesOf, sharedFieldsLockedFor, type ProductSource } from '../form/form-model';
import { useProductVariantsEnabled } from '../variants/useProductVariantsEnabled';
import { VariantCalendar } from '../variants/VariantCalendar';
import { mainOutletRows, sumLines, variantLines } from '../variants/detail-model';

const CHECK_ICON = 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11';
const LIST_ICON = 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01';
const EDIT_ICON = 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z';
const TRASH_ICON = 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6';

type Product = ProductLike &
  ProductSource & {
    id: number;
    name: string;
    description?: string | null;
    costPrice?: number | null;
    deposit?: number | null;
    createdAt?: string | null;
    updatedAt?: string | null;
    outletStock?: Array<{ stock?: number; available?: number; renting?: number; isListed?: boolean | null; outlet?: { id?: number | null; name?: string | null } | null }> | null;
  };

/** #1305 the main product of a loại (flag on): its loại with their stock per branch; null = plain product or not loaded */
function useGroup(groupId: number | null, enabled: boolean | null, nonce: number): ProductGroupDetail | null {
  const [group, setGroup] = useState<ProductGroupDetail | null>(null);
  useEffect(() => {
    if (!groupId || !enabled) {
      setGroup(null);
      return;
    }
    let live = true;
    productsApi
      .getProductGroup(groupId)
      .then((res) => live && setGroup(res.success && res.data ? res.data : null))
      .catch(() => live && setGroup(null));
    return () => {
      live = false;
    };
  }, [groupId, enabled, nonce]);
  return group;
}

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'notFound' } | { kind: 'ready'; product: Product };

function useProduct(id: number, nonce: number): State {
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    let cancelled = false;
    if (!(id > 0)) {
      setState({ kind: 'notFound' });
      return;
    }
    setState((s) => (s.kind === 'ready' ? s : { kind: 'loading' }));
    productsApi
      .getProductById(id)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) setState({ kind: 'ready', product: res.data as unknown as Product });
        else setState({ kind: res.code === 'PRODUCT_NOT_FOUND' || res.code === 'NOT_FOUND' ? 'notFound' : 'failed' });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [id, nonce]);
  return state;
}

const stamp = new Intl.DateTimeFormat('vi-VN', {
  timeZone: SHOP_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const fmtStamp = (v?: string | null) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : stamp.format(d);
};

function Card({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`${cardClass} flex flex-col gap-3 px-5 py-[18px] ${className}`}>
      <h2 className="m-0 text-lg font-bold text-ar-ink">{title}</h2>
      {children}
    </section>
  );
}

/** #1710: one step of the day-block table, under the "Giá theo khối ngày" row (was the separate "Bảng giá theo ngày" card) */
function TierRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 pl-4 text-sm">
      <dt className="text-ar-muted">{label}</dt>
      <dd className="m-0 whitespace-nowrap tabular-nums text-ar-ink-2">{value}</dd>
    </div>
  );
}

/** #1710 "Trang shop đang hiện: …" — what the public shop page shows for this product */
function ShopPageLine({ status, t, money }: { status: ShopPageStatus; t: T; money: (n: number) => string }) {
  const value =
    status.shows === 'contact'
      ? t('detail.publicPage.contact')
      : status.shows === 'once'
        ? t('detail.publicPage.once', { price: money(status.amount) })
        : status.shows === 'block'
          ? t('detail.publicPage.block', { price: money(status.from) })
          : t('detail.publicPage.daily', { price: money(status.perDay) });
  const ok = status.tone === 'ok';
  return (
    <div
      className={`flex gap-2 rounded-xl px-3 py-2.5 text-sm ${ok ? 'bg-ar-done-bg' : 'bg-ar-late-bg'}`}
      data-shop-page-status={status.tone}
    >
      <span aria-hidden className={ok ? 'text-ar-done' : 'text-ar-late'}>
        ●
      </span>
      <span className="flex flex-col gap-0.5">
        <b className="font-semibold text-ar-ink">
          {t('detail.publicPage.title')}: {value}
        </b>
        <span className="text-ar-ink-2">
          {status.tone === 'warn' && `${t(`detail.publicPage.${status.reason}`)} `}
          {t('detail.publicPage.where')}
        </span>
      </span>
    </div>
  );
}

function PriceRow({ label, value, badge }: { label: string; value: React.ReactNode; badge?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-ar-subtle py-2.5 first:border-t-0">
      <dt className="flex items-center gap-2 text-[15px] text-ar-ink-2">
        {label}
        {badge && <span className="rounded-md bg-ar-primary-soft px-1.5 py-0.5 text-xs font-semibold text-ar-primary-ink">{badge}</span>}
      </dt>
      <dd className="m-0 whitespace-nowrap text-[15px] font-semibold tabular-nums text-ar-ink">{value}</dd>
    </div>
  );
}

export default function ProductDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = Number(params.id);
  const t = useTranslations('products.web') as unknown as T;
  const money = useFormatCurrency();
  const { toastSuccess } = useToast();
  const { canManageProducts, canUpdateProducts } = usePermissions();
  const { user, refreshUser } = useAuth();
  // #1831 the picked branch, not the stored one (the stock table and the branch rows follow it)
  const workingUser = useWorkingUser(user);
  // #825: OUTLET_STAFF does not delete products (a product is shared by every branch)
  const canDeleteProducts = canManageProducts && !sharedFieldsLockedFor((user as unknown as { role?: string } | null)?.role);
  const [nonce, setNonce] = useState(0);
  const state = useProduct(id, nonce);
  // #1305 flag on: a loại opens as its main product ("Sản phẩm con (N)", the free calendar)
  const variantsOn = useProductVariantsEnabled();
  const group = useGroup(state.kind === 'ready' ? ((state.product as { groupId?: number | null }).groupId ?? null) : null, variantsOn, nonce);
  const { outlets: shopOutlets } = useOutletsData();
  // #1189: the price table is edited by roles that may edit prices (not OUTLET_STAFF; the API refuses them too)
  const canEditPrices = canManageProducts && canUpdateProducts && (user as unknown as { role?: string } | null)?.role !== 'OUTLET_STAFF';

  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // #1627 back to the list with the filters and page it had
  const listHref = useProductsListHref();
  // #1710 "Trang shop đang hiện": showPublicPrice / publicPriceMode come with the profile, not the login; load it once
  const shopMerchant = (user as unknown as { merchant?: { showPublicPrice?: unknown; publicPriceMode?: unknown } } | null)?.merchant;
  const pricesShown = showPublicPriceFlag(shopMerchant);
  const priceModeFlag = publicPriceModeFlag(shopMerchant);
  const profileAsked = useRef(false);
  useEffect(() => {
    if (!shopMerchant || profileAsked.current || (user as unknown as { role?: string } | null)?.role === 'OUTLET_STAFF') return;
    if (pricesShown !== null && priceModeFlag !== undefined) return;
    profileAsked.current = true;
    void refreshUser?.();
  }, [shopMerchant, pricesShown, priceModeFlag, refreshUser, user]);

  const container = 'mx-auto box-border flex w-full max-w-[1280px] flex-col gap-4 px-4 pb-12 pt-6 text-ar-ink sm:px-8';
  const backLink = (
    <Link href={listHref} className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-ar-muted no-underline hover:text-ar-ink">
      <ShellIcon d={ICONS.chevronLeft} size={16} />
      {t('detail.back')}
    </Link>
  );

  if (state.kind === 'loading') {
    return (
      <div className={container} aria-busy="true">
        {backLink}
        <Skeleton className="h-8 w-72" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-48 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </div>
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      </div>
    );
  }
  if (state.kind !== 'ready') {
    return (
      <div className={container}>
        {backLink}
        <div role="alert" className={`${cardClass} flex flex-wrap items-center gap-3 px-5 py-6 text-[15px] text-ar-ink`}>
          <span>{state.kind === 'notFound' ? t('detail.notFound') : t('detail.loadFailed')}</span>
          {state.kind === 'failed' && (
            <button type="button" onClick={() => setNonce((n) => n + 1)} className={outlineBtn}>
              {t('detail.retry')}
            </button>
          )}
        </div>
      </div>
    );
  }

  const p = state.product;
  const prices = productPrices(p);
  const mode = defaultModeOf(p);
  const both = prices.once != null && prices.day != null;
  const images = imagesOf(p.images).slice(0, 3);
  // #830: a branch user's table shows its own outlet; OUTLET_ADMIN / kho get the others below (otherOutlets)
  const typedUser = workingUser as unknown as { role?: string; outletId?: number; outlet?: { id?: number } } | null;
  const ownRows = ownStockRows(p.outletStock, typedUser ? { role: typedUser.role, outletId: typedUser.outletId ?? typedUser.outlet?.id } : null);
  // #1305 a main product: the branch table adds every loại up
  const rows = group ? mainOutletRows(ownRows, group.variants) : ownRows;
  const ownOutletIds = ownRows.length > 0 && ownRows.length < (p.outletStock?.length ?? 0) ? ownRows.map((r) => Number(r.outlet?.id)).filter(Boolean) : null;
  const lines = group ? variantLines(group.variants, ownOutletIds) : [];
  const lineSum = sumLines(lines);
  const ownOutletId = typedUser && ['OUTLET_ADMIN', 'OUTLET_STAFF', 'OUTLET_INVENTORY'].includes(typedUser.role || '') ? typedUser.outletId ?? typedUser.outlet?.id ?? null : null;
  const others = (p.otherOutlets || []).filter(Boolean);
  const sum = rows.reduce<{ stock: number; available: number; renting: number }>(
    (acc, r) => ({ stock: acc.stock + (Number(r.stock) || 0), available: acc.available + (Number(r.available) || 0), renting: acc.renting + (Number(r.renting) || 0) }),
    { stock: 0, available: 0, renting: 0 },
  );
  const cost = Number(p.costPrice) || 0;
  const block = savedBlock(p);
  const lastBlockDay = block ? block.startDay + block.tiers.length - 1 : 0;
  // Same roles as the app (ProductAccess.showsPriceFields): never OUTLET_STAFF
  const seesShopPage = (user as unknown as { role?: string } | null)?.role !== 'OUTLET_STAFF';
  const pageStatus =
    seesShopPage && shopMerchant && pricesShown !== null && priceModeFlag !== undefined
      ? shopPageStatus(p as unknown as PriceKindsSource, pricesShown, priceModeFlag)
      : null;

  const runDelete = async () => {
    setDeleting(true);
    try {
      // #1305 a main product goes with all its loại (refused while one is on an open order)
      const res = group ? await productsApi.deleteProductGroup(group.id) : await productsApi.deleteProduct(p.id);
      // A refused delete (e.g. PRODUCT_HAS_OPEN_ORDERS, #389) is shown by the global error handler; stay here.
      if (!res.success) {
        setConfirm(false);
        return;
      }
      toastSuccess(t('delete.done', { count: 1 }));
      router.push(listHref);
    } catch {
      setConfirm(false);
    } finally {
      setDeleting(false);
    }
  };

  const th = 'px-2 py-2 text-xs font-bold uppercase tracking-[0.06em] text-ar-muted';
  return (
    <div className={container}>
      {backLink}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 break-words text-2xl font-bold text-ar-ink">{group ? group.name : p.name}</h1>
          {!group && p.barcode && <p className="m-0 mt-1 font-mono text-sm tabular-nums text-ar-muted">{p.barcode}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/availability?productId=${p.id}`} className={outlineBtn}>
            <ShellIcon d={CHECK_ICON} size={18} />
            {t('detail.checkStock')}
          </Link>
          <Link href={`/products/${p.id}/orders`} className={outlineBtn}>
            <ShellIcon d={LIST_ICON} size={18} />
            {t('detail.orders')}
          </Link>
          <Link href={`/products/labels?ids=${p.id}`} className={outlineBtn}>
            <ShellIcon d={BARCODE_ICON} size={18} />
            {t('labels.open')}
          </Link>
          {canUpdateProducts && (
            <Link href={`/products/${p.id}/edit`} className={primaryBtn}>
              <ShellIcon d={EDIT_ICON} size={18} />
              {t('detail.edit')}
            </Link>
          )}
          {canDeleteProducts && (
            <button type="button" onClick={() => setConfirm(true)} className={`${outlineBtn} text-ar-danger`}>
              <ShellIcon d={TRASH_ICON} size={18} />
              {t('detail.delete')}
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={t('detail.photos')}>
            {images.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {images.map((src, i) => (
                  <a
                    key={src}
                    href={src}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('detail.openPhoto', { n: i + 1 })}
                    className="block h-[132px] w-[132px] overflow-hidden rounded-xl border border-ar-line bg-ar-subtle sm:h-40 sm:w-40"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="h-full w-full object-cover" />
                  </a>
                ))}
              </div>
            ) : (
              <div className="flex h-28 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-ar-line bg-ar-surface-muted text-sm text-ar-muted">
                <ShellIcon d={PRODUCT_ICON} size={22} />
                {t('detail.noPhoto')}
              </div>
            )}
          </Card>

          <Card title={t('detail.prices')}>
            <dl className="m-0">
              <PriceRow label={t('detail.once')} value={prices.once != null ? money(prices.once) : '—'} badge={both && mode === 'FIXED' ? t('detail.default') : undefined} />
              <PriceRow
                label={t('detail.day')}
                value={prices.day != null ? t('detail.perDay', { price: money(prices.day) }) : '—'}
                badge={both && mode === 'DAILY' ? t('detail.default') : undefined}
              />
              {prices.block != null && <PriceRow label={t('detail.block.modeBlock')} value={t('price.blockFrom', { price: money(prices.block) })} badge={draftFromProduct(p).mode === 'BLOCK' ? t('detail.default') : undefined} />}
              {prices.block != null && block && (
                <div className="-mt-1 pb-2" data-block-tiers>
                  {block.tiers.map((price, i) => (
                    <TierRow key={i} label={t('detail.block.dayRow', { n: block.startDay + i })} value={price == null ? '—' : money(price)} />
                  ))}
                  <TierRow
                    label={t('detail.block.beyond', { n: lastBlockDay })}
                    value={
                      block.extraMode === 'EXTRA_PER_DAY'
                        ? t('detail.block.extraEachDay', { price: money(block.extraPrice ?? 0) })
                        : t('detail.block.holdLast')
                    }
                  />
                  {canEditPrices && (
                    <div className="pl-4 pt-1">
                      <Link href={`/products/${p.id}/edit`} className="text-sm font-semibold text-ar-primary-ink no-underline hover:underline">
                        {t('detail.block.edit')}
                      </Link>
                    </div>
                  )}
                </div>
              )}
              {prices.hour != null && <PriceRow label={t('detail.hour')} value={t('detail.perHour', { price: money(prices.hour) })} />}
              <PriceRow label={t('detail.deposit')} value={money(Number(p.deposit) || 0)} />
              <PriceRow label={t('detail.sale')} value={prices.sale != null ? money(prices.sale) : '—'} />
              {canManageProducts && cost > 0 && <PriceRow label={t('detail.cost')} value={money(cost)} />}
            </dl>
            {pageStatus && <ShopPageLine status={pageStatus} t={t} money={money} />}
          </Card>

          <Card title={t('detail.description')}>
            <p className={`m-0 whitespace-pre-wrap text-[15px] ${p.description ? 'text-ar-ink' : 'text-ar-muted'}`}>{p.description || t('detail.noDescription')}</p>
          </Card>

          <section className={`${cardClass} overflow-hidden`}>
            <h2 className="m-0 px-5 pb-2 pt-[18px] text-lg font-bold text-ar-ink">{t('detail.stock')}</h2>
            {rows.length === 0 ? (
              <p className="m-0 px-5 pb-5 text-[15px] text-ar-muted">{t('detail.noStock')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[15px]">
                  <thead>
                    <tr className="bg-ar-surface-muted text-left">
                      <th scope="col" className={`${th} pl-5`}>{t('detail.outlet')}</th>
                      <th scope="col" className={`${th} text-right`}>{t('detail.total')}</th>
                      <th scope="col" className={`${th} text-right`}>{t('detail.available')}</th>
                      <th scope="col" className={`${th} pr-5 text-right`}>{t('detail.renting')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.outlet?.id ?? i} className="border-t border-ar-subtle">
                        <td className="py-2.5 pl-5 pr-2 text-ar-ink">
                          {r.outlet?.name || '—'}
                          {/* #1341: a branch that does not list this product (still counted in the sum; only the owner ticks it, in the edit form) */}
                          {rows.length > 1 && r.isListed === false && <span className="ml-2 rounded-full bg-ar-subtle px-2 py-0.5 text-xs font-medium text-ar-muted">{t('listing.hidden')}</span>}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink">{Number(r.stock) || 0}</td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-ar-done">{Number(r.available) || 0}</td>
                        <td className="py-2.5 pl-2 pr-5 text-right tabular-nums text-ar-ink-2">{Number(r.renting) || 0}</td>
                      </tr>
                    ))}
                    {rows.length > 1 && (
                      <tr className="border-t border-ar-line bg-ar-surface-muted font-bold">
                        <td className="py-2.5 pl-5 pr-2 text-ar-ink">{t('detail.sum')}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink">{sum.stock}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-ar-done">{sum.available}</td>
                        <td className="py-2.5 pl-2 pr-5 text-right tabular-nums text-ar-ink-2">{sum.renting}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {group && (
            <>
              <section className={`${cardClass} overflow-hidden`} aria-labelledby="variants-title" data-testid="variants-section">
                <h2 id="variants-title" className="m-0 px-5 pb-2 pt-[18px] text-lg font-bold text-ar-ink">{t('variants.sectionCount', { count: lines.length })}</h2>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[15px]">
                    <thead>
                      <tr className="bg-ar-surface-muted text-left">
                        <th scope="col" className={`${th} pl-5`}>{t('variants.name')}</th>
                        <th scope="col" className={`${th} text-right`}>{t('variants.quantity')}</th>
                        <th scope="col" className={`${th} text-right`}>{t('variants.renting')}</th>
                        <th scope="col" className={th}>{t('variants.barcode')}</th>
                        <th scope="col" className={`${th} pr-5 text-right`}>{t('detail.available')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => (
                        <tr key={l.id} className={`border-t border-ar-subtle ${l.id === p.id ? 'bg-ar-primary-soft/40' : ''}`} data-testid={`variant-line-${l.id}`}>
                          <td className="py-2.5 pl-5 pr-2 font-semibold text-ar-ink">
                            <Link href={`/products/${l.id}`} className="text-inherit no-underline hover:text-ar-primary-ink">{l.name}</Link>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink">{l.total}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink-2">{l.renting}</td>
                          <td className="px-2 py-2.5 font-mono tabular-nums text-ar-ink-2">{l.barcode || '—'}</td>
                          <td className={`py-2.5 pl-2 pr-5 text-right font-semibold tabular-nums ${l.available > 0 ? 'text-ar-done' : 'text-ar-danger'}`}>{l.available}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-ar-line bg-ar-surface-muted font-bold">
                        <td className="py-2.5 pl-5 pr-2 text-ar-ink">{t('detail.sum')}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink">{lineSum.total}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink-2">{lineSum.renting}</td>
                        <td />
                        <td className="py-2.5 pl-2 pr-5 text-right tabular-nums text-ar-done">{lineSum.available}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
              <VariantCalendar
                variants={lines.map((l) => ({ id: l.id, name: l.name }))}
                outlets={shopOutlets as Array<{ id: number; name: string; isDefault?: boolean | null; isActive?: boolean | null }>}
                ownOutletId={ownOutletId}
                t={t}
              />
            </>
          )}

          {others.length > 0 && (
            <section className={`${cardClass} overflow-hidden`} aria-labelledby="other-outlets-title">
              <h2 id="other-outlets-title" className="m-0 px-5 pt-[18px] text-lg font-bold text-ar-ink">{t('detail.otherOutletsTitle')}</h2>
              <p className="m-0 px-5 pb-2 pt-1 text-sm text-ar-muted">{t('detail.otherOutletsHint')}</p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[15px]">
                  <thead>
                    <tr className="bg-ar-surface-muted text-left">
                      <th scope="col" className={`${th} pl-5`}>{t('detail.outlet')}</th>
                      <th scope="col" className={`${th} text-right`}>{t('detail.total')}</th>
                      <th scope="col" className={`${th} text-right`}>{t('detail.available')}</th>
                      <th scope="col" className={`${th} pr-5 text-right`}>{t('detail.renting')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {others.map((o) => (
                      <tr key={o.outletId} className="border-t border-ar-subtle">
                        <td className="py-2.5 pl-5 pr-2 text-ar-ink">{o.outletName || '—'}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-ar-ink">{Number(o.stock) || 0}</td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-ar-done">{Number(o.available) || 0}</td>
                        <td className="py-2.5 pl-2 pr-5 text-right tabular-nums text-ar-ink-2">{Number(o.renting) || 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <Card title={t('detail.organise')}>
          <dl className="m-0 flex flex-col gap-3 text-[15px]">
            <div>
              <dt className="text-sm text-ar-muted">{t('detail.category')}</dt>
              <dd className="m-0 font-semibold text-ar-ink">{p.category?.name || '—'}</dd>
            </div>
            {!group && (
              <div>
                <dt className="text-sm text-ar-muted">{t('detail.barcode')}</dt>
                <dd className="m-0 break-all font-mono tabular-nums text-ar-ink">{p.barcode || '—'}</dd>
              </div>
            )}
            <div className="border-t border-ar-subtle pt-3">
              <dt className="text-sm text-ar-muted">{t('detail.created')}</dt>
              <dd className="m-0 tabular-nums text-ar-ink-2">{fmtStamp(p.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-sm text-ar-muted">{t('detail.updated')}</dt>
              <dd className="m-0 tabular-nums text-ar-ink-2">{fmtStamp(p.updatedAt)}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Modal
        open={confirm}
        title={t('delete.title')}
        onClose={() => !deleting && setConfirm(false)}
        closeLabel={t('close')}
        footer={
          <>
            <button type="button" onClick={() => setConfirm(false)} disabled={deleting} className={outlineBtn}>
              {t('delete.cancel')}
            </button>
            <button
              type="button"
              onClick={runDelete}
              disabled={deleting}
              className="inline-flex h-10 items-center rounded-[10px] bg-ar-danger px-4 text-[15px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {deleting ? t('delete.deleting') : t('delete.confirm')}
            </button>
          </>
        }
      >
        <p className="m-0 text-[15px] text-ar-ink">{t('delete.one', { name: group ? group.name : p.name })}</p>
      </Modal>
    </div>
  );
}
