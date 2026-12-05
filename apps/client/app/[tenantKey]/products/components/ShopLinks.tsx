'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { OUTLET_LINK_BRAND_NAMES, type OutletLink } from '@rentalshop/utils';
import { LinkIcon } from './LinkIcon';

/**
 * #1643 the branch's own links (Zalo, Facebook, Instagram, web…) as chips. #1722: they replace the "Nhắn Zalo" button
 * made from the phone number, which shops without Zalo could not answer. Nothing when the branch has no link.
 */
export function ShopLinks({ links, className = '' }: { links?: OutletLink[] | null; className?: string }) {
  const t = useTranslations('products.public');
  if (!links?.length) return null;
  return (
    <ul className={`m-0 flex list-none flex-wrap gap-2 p-0 ${className}`} aria-label={t('links')} data-shop-links>
      {links.map((link) => (
        <li key={`${link.type}-${link.url}`}>
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-[34px] items-center gap-1.5 rounded-full border-[1.5px] border-slate-200 bg-white pl-2 pr-3 text-[13px] font-semibold text-slate-900 hover:bg-slate-50"
          >
            <LinkIcon type={link.type} />
            {link.type === 'other' && link.label ? link.label : OUTLET_LINK_BRAND_NAMES[link.type] ?? t(`linkTypes.${link.type}`)}
          </a>
        </li>
      ))}
    </ul>
  );
}
