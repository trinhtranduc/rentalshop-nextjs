'use client';

/**
 * Tab row of the Sản phẩm page: "Tất cả sản phẩm · N" and "Danh mục · N" (a link to /categories). #1756: the
 * "Vốn hàng" tab (#1745) is gone; its numbers are tiles above the list.
 */
import React from 'react';
import Link from 'next/link';
import type { T } from '../../orders/list/parts';

const onTab = '-mb-px flex h-11 shrink-0 items-center border-b-2 border-ar-primary text-[15px] font-bold text-ar-ink';
const offTab =
  '-mb-px flex h-11 shrink-0 items-center border-b-2 border-transparent text-[15px] font-medium text-ar-ink-2 no-underline hover:text-ar-ink';

export function ProductsTabs({
  allCount = null,
  categoryCount = null,
  t,
}: {
  allCount?: number | null;
  categoryCount?: number | null;
  t: T;
}) {
  return (
    <div role="tablist" aria-label={t('tabs.label')} className="flex gap-6 overflow-x-auto border-b border-ar-line">
      <span role="tab" aria-selected="true" className={onTab}>
        {t('tabs.all')}
        {allCount !== null && <span className="font-normal tabular-nums text-ar-muted">&nbsp;· {allCount}</span>}
      </span>
      <Link role="tab" aria-selected="false" href="/categories" className={offTab}>
        {t('tabs.categories')}
        {categoryCount !== null && <span className="tabular-nums">&nbsp;· {categoryCount}</span>}
      </Link>
    </div>
  );
}
