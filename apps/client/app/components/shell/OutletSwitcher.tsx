'use client';

/**
 * #1829 The outlet a staff / kho user works in. Shown only when the merchant granted them two or more outlets (the profile
 * lists them in `managedOutlets`); the choice is kept per user and sent as `X-Active-Outlet-Id` on every call, so products,
 * stock, orders and the calendar are those of the picked outlet. A switch reloads the page so every list is read again,
 * and clears the drafts of the create-order page (they belong to the outlet they were started in).
 */
import React, { useEffect, useState } from 'react';
import { useCommonTranslations } from '@rentalshop/hooks';
import {
  clearActiveOutlet,
  getStoredUser,
  isWorkingRole,
  pickableOutlets,
  profileApi,
  readActiveOutlet,
  saveActiveOutlet,
  selectedOutletId,
} from '@rentalshop/utils';
import { readManagedOutlets } from '../../users/staff-form-model';
import { storageKey } from '../../orders/create/cart-store';

type Option = { id: number; name: string };

export function OutletSwitcher() {
  const t = useCommonTranslations();
  const [userId, setUserId] = useState<number | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    const user = getStoredUser();
    if (!user || !isWorkingRole(user.role)) return;
    let live = true;
    profileApi
      .getProfile()
      .then((res) => {
        if (!live || !res.success || !res.data) return;
        const outlets = pickableOutlets(readManagedOutlets(res.data));
        if (outlets.length === 0) return;
        const home = (res.data as { outlet?: { id?: number } }).outlet?.id ?? user.outletId ?? null;
        setUserId(user.id);
        setOptions(outlets);
        setSelected(selectedOutletId(outlets, home, readActiveOutlet(), user.id));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (options.length < 2 || userId === null) return null;

  const change = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = Number(e.target.value);
    if (!next || next === selected) return;
    const draftKey = storageKey(userId);
    let hasDraft = false;
    try {
      hasDraft = !!window.localStorage.getItem(draftKey);
    } catch {
      hasDraft = false;
    }
    if (hasDraft && !window.confirm(t('shell.outletSwitchConfirm'))) {
      e.target.value = String(selected);
      return;
    }
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // storage unavailable: nothing saved to drop
    }
    const home = getStoredUser()?.outletId ?? null;
    if (next === home) clearActiveOutlet();
    else saveActiveOutlet(userId, next);
    window.location.reload();
  };

  return (
    <select
      value={selected ?? ''}
      onChange={change}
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
