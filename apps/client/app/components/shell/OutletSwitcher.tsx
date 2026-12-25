'use client';

/**
 * #1829 The outlet a branch-role user (staff, kho, and since #1831 the branch admin) works in. Shown only when they hold two
 * or more outlets (the profile lists them in `managedOutlets`); the choice is kept per user and sent as `X-Active-Outlet-Id`
 * on every call, so products, stock, orders and the calendar are those of the picked outlet. The switch itself lives in
 * `useOutletChoice` (shared with the branch filter of Sản phẩm).
 */
import React from 'react';
import { useCommonTranslations } from '@rentalshop/hooks';
import { useOutletChoice } from './use-outlet-choice';

export function OutletSwitcher() {
  const t = useCommonTranslations();
  const { options, selected, change } = useOutletChoice();

  if (options.length < 2) return null;

  return (
    <select
      value={selected ?? ''}
      onChange={(e) => {
        if (!change(Number(e.target.value))) e.target.value = String(selected ?? '');
      }}
      aria-label={t('shell.outletSwitch')}
      title={t('shell.outletSwitch')}
      className="h-10 max-w-[10rem] flex-none truncate rounded-[10px] border border-ar-line bg-ar-surface px-3 text-sm font-medium text-ar-ink hover:bg-ar-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-ar-primary sm:max-w-[16rem]"
    >
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}
