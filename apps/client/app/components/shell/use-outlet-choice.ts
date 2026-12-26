'use client';

/**
 * #1829 / #1831 The outlets a branch-role user (admin, staff, kho) may work in, and the switch between them.
 * Used by the top-bar select and by the branch filter of Sản phẩm, so both show the same list and a switch from either
 * does the same: confirm when a draft cart exists, forget the draft, save the choice, reload so every list is read again.
 */
import { useEffect, useMemo, useState } from 'react';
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
  workingOutletId,
  asWorkingUser,
  type StoredActiveOutlet,
} from '@rentalshop/utils';
import { readManagedOutlets } from '../../users/staff-form-model';
import { storageKey } from '../../orders/create/cart-store';

export type OutletOption = { id: number; name: string };

export interface OutletChoice {
  /** Two or more outlets, else empty (nothing to pick) */
  options: OutletOption[];
  selected: number | null;
  /** Switch to `next`; returns false when the user declined the draft confirm (nothing changed) */
  change: (next: number) => boolean;
}

export function useOutletChoice(): OutletChoice {
  const t = useCommonTranslations();
  const [userId, setUserId] = useState<number | null>(null);
  const [options, setOptions] = useState<OutletOption[]>([]);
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

  const change = (next: number): boolean => {
    if (userId === null || !next || next === selected) return false;
    const draftKey = storageKey(userId);
    let hasDraft = false;
    try {
      hasDraft = !!window.localStorage.getItem(draftKey);
    } catch {
      hasDraft = false;
    }
    if (hasDraft && !window.confirm(t('shell.outletSwitchConfirm'))) return false;
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // storage unavailable: nothing saved to drop
    }
    const home = getStoredUser()?.outletId ?? null;
    if (next === home) clearActiveOutlet();
    else saveActiveOutlet(userId, next);
    window.location.reload();
    return true;
  };

  return { options: userId === null ? [] : options, selected, change };
}

/**
 * The outlet the screens of this user work in: the picked one, else the stored (home) outlet. Read from the saved choice, so
 * no profile call; the first render is the home outlet (storage is read after mount).
 */
export function useWorkingOutletId(user: { id?: number | null; role?: string | null; outletId?: number | null } | null | undefined): number | null {
  const [stored, setStored] = useState<StoredActiveOutlet | null>(null);
  useEffect(() => {
    setStored(readActiveOutlet());
  }, []);
  return workingOutletId(user, stored);
}

/** #1831 The signed-in user with the picked branch as its outlet (see `asWorkingUser`); the first render is the stored user. */
export function useWorkingUser<U extends { id?: number | null; role?: string | null; outletId?: number | null } | null | undefined>(user: U): U {
  const [stored, setStored] = useState<StoredActiveOutlet | null>(null);
  useEffect(() => {
    setStored(readActiveOutlet());
  }, []);
  return useMemo(() => asWorkingUser(user, stored), [user, stored]);
}
