'use client';

import React, { useCallback, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { Category, Product } from '@rentalshop/types';
import { MerchantHeader, type PublicOutlet } from './MerchantHeader';
import { PublicProductGrid } from './PublicProductGrid';
import { orderOutlets, outletSearch, pickOutlet } from '../lib/outlet-picker';

type GridProps = React.ComponentProps<typeof PublicProductGrid>;

interface PublicShopProps {
  merchant: React.ComponentProps<typeof MerchantHeader>['merchant'] & { currency?: string | null };
  outlets: PublicOutlet[];
  /** `?outlet=` read by the server page (#1643) */
  initialOutletId: number | null;
  grid: Omit<GridProps, 'phone' | 'links' | 'outlets' | 'selectedOutletId' | 'onSelectOutlet' | 'outletFromUrl'>;
}

/**
 * #1643: the branch the visitor picked drives the header (name, address, phone, links) and the phone the product sheet
 * calls. The choice lives in the URL (`?outlet=`).
 * #1722: the same choice is the rental cart's branch; picking a branch in the cart switches the header too.
 * #1724: picking a branch reloads the list with that branch's products (`router.replace`, the server page asks the API
 * with `outletId`); the header switches at once, the old list stays dimmed until the new one arrives.
 */
export function PublicShop({ merchant, outlets, initialOutletId, grid }: PublicShopProps) {
  const ordered = orderOutlets(outlets);
  const [selectedId, setSelectedId] = useState<number | null>(pickOutlet(ordered, initialOutletId)?.id ?? null);
  const selected = pickOutlet(ordered, selectedId);
  const router = useRouter();
  const pathname = usePathname();
  const [loading, startTransition] = useTransition();

  const onSelect = useCallback(
    (outlet: PublicOutlet) => {
      if (outlet.id === selected?.id) return;
      setSelectedId(outlet.id);
      const url = `${pathname}${outletSearch(window.location.search, outlet)}${window.location.hash}`;
      startTransition(() => router.replace(url, { scroll: false }));
    },
    [router, pathname, selected?.id]
  );

  const phone = selected?.phone || merchant.phone || null;

  return (
    <>
      <MerchantHeader merchant={merchant} outlets={ordered} selected={selected} onSelect={onSelect} />
      <PublicProductGrid
        {...grid}
        phone={phone}
        links={selected?.links ?? null}
        outlets={outlets as GridProps['outlets']}
        selectedOutletId={selected?.id ?? null}
        onSelectOutlet={(id) => {
          const outlet = ordered.find((o) => o.id === id);
          if (outlet) onSelect(outlet);
        }}
        outletFromUrl={initialOutletId != null}
        loading={loading}
      />
    </>
  );
}

export type { Category, Product };
