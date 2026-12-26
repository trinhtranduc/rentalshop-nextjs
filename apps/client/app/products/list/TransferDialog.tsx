'use client';

/**
 * #1823 "Chuyển kho": move stock of the selected products from one branch to another in one go
 * (POST /api/products/stock-transfer, all or nothing). Rules live in ./transfer-model (unit-tested); the server
 * checks them again. API errors are shown by the global error toast; the dialog stays open with the numbers typed.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { productsApi } from '@rentalshop/utils';
import { Modal } from '../../orders/create/parts';
import { outlineBtn, primaryBtn, type T } from '../../orders/list/parts';
import { Select, inputClass } from '../../attendance/parts';
import {
  buildItems,
  canSubmit,
  clearAboveTransferable,
  fillAllText,
  initialBranches,
  lineState,
  pickBranch,
  stockAt,
  toTransferProduct,
  transferTotals,
  transferableAt,
  type TransferBranch,
  type TransferProduct,
} from './transfer-model';

type ProductInput = Parameters<typeof toTransferProduct>[0];

/** Selected products: the ones already on the page, the rest (other pages) read one by one */
async function loadSelected(ids: number[], known: ProductInput[]): Promise<TransferProduct[]> {
  const byId = new Map<number, TransferProduct>(known.map((p) => [p.id, toTransferProduct(p)]));
  const missing = ids.filter((id) => !byId.has(id));
  for (let i = 0; i < missing.length; i += 8) {
    const results = await Promise.all(missing.slice(i, i + 8).map((id) => productsApi.getProductById(id)));
    results.forEach((res, k) => {
      if (!res.success || !res.data) throw new Error('load');
      byId.set(missing[i + k], toTransferProduct(res.data as unknown as ProductInput));
    });
  }
  return ids.map((id) => byId.get(id)).filter((p): p is TransferProduct => !!p);
}

export function TransferDialog({
  ids,
  known,
  branches,
  listOutletId,
  onClose,
  onDone,
  t,
}: {
  ids: number[];
  known: ProductInput[];
  branches: TransferBranch[];
  /** The branch the list is filtered to: it starts as the sending branch */
  listOutletId?: number | null;
  onClose: () => void;
  onDone: (transferred: number) => void;
  t: T;
}) {
  const start = useRef({ ids, known });
  const [products, setProducts] = useState<TransferProduct[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pick, setPick] = useState(() => initialBranches(branches, listOutletId));
  const [qty, setQty] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadSelected(start.current.ids, start.current.known)
      .then((list) => !cancelled && setProducts(list))
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const list = useMemo(() => products ?? [], [products]);
  const items = useMemo(() => buildItems(list, pick.fromId, qty), [list, pick.fromId, qty]);
  const totals = transferTotals(items);
  const ready = canSubmit(list, pick.fromId, pick.toId, qty);

  const choose = (which: 'from' | 'to', value: string) => {
    const next = pickBranch(which, value === '' ? null : Number(value), pick);
    setPick(next);
    if (which === 'from') setQty((q) => clearAboveTransferable(list, next.fromId, q));
  };

  const submit = async () => {
    if (!ready || busy || pick.fromId == null || pick.toId == null) return;
    setBusy(true);
    try {
      const res = await productsApi.transferStock({ fromOutletId: pick.fromId, toOutletId: pick.toId, items });
      if (res.success && res.data) onDone(res.data.transferred);
    } catch {
      /* the global error toast already told the user; the dialog stays open */
    } finally {
      setBusy(false);
    }
  };

  const branchSelect = (which: 'from' | 'to', label: string) => (
    <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-semibold text-ar-ink-2">
      {label}
      <Select wrapClassName="w-full" value={(which === 'from' ? pick.fromId : pick.toId) ?? ''} onChange={(e) => choose(which, e.target.value)} disabled={busy}>
        <option value="">{t('transfer.pick')}</option>
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </Select>
    </label>
  );

  return (
    <Modal
      open
      roomy
      title={t('transfer.title')}
      onClose={() => !busy && onClose()}
      closeLabel={t('close')}
      footer={
        <>
          {totals.products > 0 && <span className="mr-auto self-center text-sm font-semibold text-ar-ink-2">{t('transfer.total', { products: totals.products, units: totals.units })}</span>}
          <button type="button" onClick={onClose} disabled={busy} className={outlineBtn}>
            {t('transfer.cancel')}
          </button>
          <button type="button" onClick={submit} disabled={!ready || busy} className={primaryBtn}>
            {busy ? t('transfer.submitting') : t('transfer.submit')}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          {branchSelect('from', t('transfer.from'))}
          {branchSelect('to', t('transfer.to'))}
        </div>

        {loadFailed ? (
          <p role="alert" className="m-0 text-sm text-ar-danger">
            {t('transfer.loadFailed')}
          </p>
        ) : products === null ? (
          <p className="m-0 text-sm text-ar-muted">{t('transfer.loading')}</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-ar-line-soft">
            <div className="hidden grid-cols-[minmax(0,1fr)_92px_80px_92px] items-center gap-3 border-b border-ar-line-soft bg-ar-subtle px-3 py-2 text-xs font-semibold uppercase tracking-wide text-ar-muted sm:grid">
              <span>{t('transfer.product')}</span>
              <span className="text-right">{t('transfer.transferable')}</span>
              <span className="text-right">{t('transfer.quantity')}</span>
              <span />
            </div>
            <ul className="m-0 max-h-[46vh] list-none divide-y divide-ar-line-soft overflow-y-auto p-0">
              {products.map((p) => {
                const max = transferableAt(p, pick.fromId);
                const state = lineState(qty[p.id], max);
                return (
                  <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_80px_92px] items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_92px_80px_92px]">
                    <span className="col-span-3 min-w-0 sm:col-span-1">
                      <span className="block truncate text-[15px] font-medium text-ar-ink" title={p.name}>
                        {p.name}
                      </span>
                      {pick.fromId != null && (
                        <span className="block truncate text-xs text-ar-muted">{t('transfer.stockLine', { ...stockAt(p, pick.fromId) })}</span>
                      )}
                    </span>
                    <span className="text-[15px] text-ar-ink-2 sm:text-right">
                      <span className="mr-1.5 text-xs text-ar-muted sm:hidden">{t('transfer.transferable')}</span>
                      {pick.fromId == null ? '–' : max}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`${p.name} · ${t('transfer.quantity')}`}
                      aria-invalid={state === 'invalid'}
                      value={qty[p.id] ?? ''}
                      disabled={busy || pick.fromId == null || max === 0}
                      onChange={(e) => setQty((q) => ({ ...q, [p.id]: e.target.value }))}
                      className={`${inputClass} text-right ${state === 'invalid' ? '!border-ar-danger !text-ar-danger' : ''}`}
                    />
                    <button
                      type="button"
                      aria-label={`${p.name} · ${t('transfer.fillAll')}`}
                      disabled={busy || pick.fromId == null || max === 0}
                      onClick={() => setQty((q) => ({ ...q, [p.id]: fillAllText(p, pick.fromId) }))}
                      className="h-9 rounded-lg px-1 text-right text-sm font-semibold text-ar-primary hover:bg-ar-surface disabled:text-ar-muted disabled:hover:bg-transparent"
                    >
                      {t('transfer.fillAll')}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
