'use client';

/**
 * #1305 "Chọn loại" (spec rule 18): the loại of a main product with the units free for the order's days and − / +.
 * "Thêm vào giỏ · N món" puts the picked loại in the cart. A loại with nothing free is dimmed unless the shop allows
 * overlapping orders.
 */
import React, { useEffect, useState } from 'react';
import { ICONS, ShellIcon } from '../../components/shell/Icon';
import { outlineBtn, primaryBtn, type T } from '../list/parts';
import { Modal } from './parts';
import { pickedCount, pickedItems, pickerRows, stepQty, type GridRow } from './variants-model';
import type { ProductLike } from './create-model';

const stepBtn = 'flex h-10 w-10 flex-none items-center justify-center rounded-[10px] border border-ar-line bg-ar-surface text-ar-ink hover:bg-ar-subtle disabled:cursor-not-allowed disabled:opacity-40';

export function VariantPicker({
  product,
  variants,
  freeOf,
  allowOverlap,
  daysChosen,
  onClose,
  onAdd,
  t,
}: {
  /** the main product being picked from (null = closed) */
  product: GridRow | null;
  variants: ProductLike[];
  /** free units of one loại for the order's days; null = not known */
  freeOf: (id: number) => number | null;
  allowOverlap: boolean;
  /** a rental needs its days before free counts exist */
  daysChosen: boolean;
  onClose: () => void;
  onAdd: (items: Array<{ product: ProductLike; quantity: number }>) => void;
  t: T;
}) {
  const [qtys, setQtys] = useState<Record<number, number>>({});
  useEffect(() => setQtys({}), [product?.id]);
  const rows = pickerRows(variants, freeOf, qtys, allowOverlap);
  const count = pickedCount(qtys);
  const name = (product?.group?.name || product?.name || '').trim();

  return (
    <Modal
      open={product != null}
      title={t('editor.variants.title')}
      onClose={onClose}
      closeLabel={t('editor.variants.close')}
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            {t('editor.variants.cancel')}
          </button>
          <button
            type="button"
            data-testid="variants-add-to-cart"
            disabled={count === 0}
            className={`${primaryBtn} disabled:opacity-50`}
            onClick={() => {
              onAdd(pickedItems(variants, qtys));
              onClose();
            }}
          >
            {t('editor.variants.addToCart', { count })}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3" data-testid="variants-picker">
        <p className="m-0 text-[15px] font-semibold text-ar-ink">{name}</p>
        {!daysChosen && <p className="m-0 rounded-lg bg-ar-surface-muted px-3 py-2 text-sm text-ar-ink-2">{t('editor.variants.pickDays')}</p>}
        <ul className="m-0 flex list-none flex-col p-0">
          {rows.map((r) => (
            <li
              key={r.id}
              data-testid={`variants-pick-${r.id}`}
              data-dim={r.dim || undefined}
              className={`flex items-center gap-3 border-t border-ar-subtle py-2.5 first:border-t-0 ${r.dim ? 'opacity-50' : ''}`}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[15px] font-semibold text-ar-ink">{r.name}</span>
                <span className={`text-sm ${r.free == null ? 'text-ar-faint' : r.free > 0 ? 'text-ar-done' : 'text-ar-danger'}`}>
                  {r.free == null ? '—' : r.free > 0 ? t('editor.variants.free', { free: r.free }) : t('editor.variants.out')}
                </span>
              </span>
              <button
                type="button"
                className={stepBtn}
                aria-label={t('editor.variants.less', { name: r.name })}
                disabled={r.qty === 0}
                onClick={() => setQtys((q) => stepQty(q, r, -1, allowOverlap))}
              >
                <span aria-hidden className="text-lg leading-none">−</span>
              </button>
              <span className="w-6 text-center text-[15px] font-semibold tabular-nums" aria-live="polite">{r.qty}</span>
              <button
                type="button"
                className={stepBtn}
                aria-label={t('editor.variants.more', { name: r.name })}
                disabled={!r.canAdd}
                onClick={() => setQtys((q) => stepQty(q, r, 1, allowOverlap))}
              >
                <ShellIcon d={ICONS.plus} size={16} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
