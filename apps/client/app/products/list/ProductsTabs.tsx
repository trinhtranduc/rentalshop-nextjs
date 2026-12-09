'use client';

/**
 * Tab row of the Sản phẩm pages: "Tất cả sản phẩm · N", "Danh mục · N" (a link to /categories) and, for the owner and
 * the branch manager, "Vốn hàng" (#1745, /products/value).
 */
import React from 'react';
import Link from 'next/link';
import type { T } from '../../orders/list/parts';

const onTab = '-mb-px flex h-11 shrink-0 items-center border-b-2 border-ar-primary text-[15px] font-bold text-ar-ink';
const offTab =
  '-mb-px flex h-11 shrink-0 items-center border-b-2 border-transparent text-[15px] font-medium text-ar-ink-2 no-underline hover:text-ar-ink';

export function ProductsTabs({
  current,
  allHref = '/products',
  allCount = null,
  categoryCount = null,
  showValue,
  t,
}: {
  current: 'all' | 'value';
  /** where "Tất cả sản phẩm" goes back to (the list keeps its filters, #1627) */
  allHref?: string;
  allCount?: number | null;
  categoryCount?: number | null;
  showValue: boolean;
  t: T;
}) {
  return (
    <div role="tablist" aria-label={t('tabs.label')} className="flex gap-6 overflow-x-auto border-b border-ar-line">
      {current === 'all' ? (
        <span role="tab" aria-selected="true" className={onTab}>
          {t('tabs.all')}
          {allCount !== null && <span className="font-normal tabular-nums text-ar-muted">&nbsp;· {allCount}</span>}
        </span>
      ) : (
        <Link role="tab" aria-selected="false" href={allHref} className={offTab}>
          {t('tabs.all')}
          {allCount !== null && <span className="tabular-nums">&nbsp;· {allCount}</span>}
        </Link>
      )}
      <Link role="tab" aria-selected="false" href="/categories" className={offTab}>
        {t('tabs.categories')}
        {categoryCount !== null && <span className="tabular-nums">&nbsp;· {categoryCount}</span>}
      </Link>
      {showValue &&
        (current === 'value' ? (
          <span role="tab" aria-selected="true" className={onTab}>
            {t('tabs.value')}
          </span>
        ) : (
          <Link role="tab" aria-selected="false" href="/products/value" className={offTab}>
            {t('tabs.value')}
          </Link>
        ))}
    </div>
  );
}
