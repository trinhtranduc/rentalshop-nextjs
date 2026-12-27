'use client';

/**
 * #1305 "Sản phẩm con" block of the product form (spec rules 21, 22, 24): one row per loại with its name, quantity,
 * units on rent, code, "Giá riêng" and a delete button, and "+ Thêm loại". The state lives in ProductFormPage
 * (drafts from ./variants-form); this component only draws and reports edits.
 */
import React from 'react';
import { ICONS, ShellIcon } from '../../components/shell/Icon';
import { cardClass, outlineBtn, type T } from '../../orders/list/parts';
import { fieldClass } from '../../orders/create/parts';
import { Switch } from '../../users/permissions/parts';
import { MAX_VARIANTS, MAX_VARIANT_NAME, showsFirstNote, type VariantDraft, type VariantErrorCode } from './variants-form';
import { parseCount } from './form-model';

const input = `${fieldClass} font-normal`;
const errorBorder = 'border-ar-danger focus:border-ar-danger';
const TRASH_ICON = 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6';
const COLUMNS = 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_4.5rem_minmax(0,1.2fr)_minmax(0,1.5fr)_2.5rem]';

export interface VariantsCardProps {
  drafts: VariantDraft[];
  /** the branches whose quantity the owner / branch role edits (a branch role: its own) */
  outlets: Array<{ id: number; name: string }>;
  /** quantity inputs of another branch than this one are read only (branch role) */
  branchOutletId?: number;
  canEditPricing: boolean;
  /** only the quantity may change (OUTLET_STAFF, or a branch that does not hold the product) */
  stockOnly: boolean;
  /** an existing plain product is being turned into a main product: its row is the product itself (no ✕) and carries the note */
  editingPlain: boolean;
  errors: Record<string, VariantErrorCode>;
  onAdd: () => void;
  onPatch: (key: string, patch: Partial<VariantDraft>) => void;
  onSetStock: (key: string, outletId: number, stock: number) => void;
  /** ✕ on an unsaved loại */
  onRemoveUnsaved: (key: string) => void;
  /** trash on a saved loại (the page asks first, the delete is sent with Save) */
  onRemoveSaved: (draft: VariantDraft) => void;
  t: T;
}

function Label({ children }: { children: React.ReactNode }) {
  return <span className="text-xs font-semibold text-ar-muted md:hidden">{children}</span>;
}

export function VariantsCard(p: VariantsCardProps) {
  const { drafts, t } = p;
  const multi = p.outlets.length > 1;
  const canAdd = !p.stockOnly && drafts.length < MAX_VARIANTS;
  return (
    <section className={`${cardClass} flex flex-col gap-4 px-5 py-[18px]`} data-testid="variants-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-bold text-ar-ink">{drafts.length > 0 ? t('variants.sectionCount', { count: drafts.length }) : t('variants.section')}</h2>
        {canAdd && drafts.length === 0 && (
          <button type="button" onClick={p.onAdd} className={outlineBtn} data-testid="variants-add">
            {t('variants.add')}
          </button>
        )}
      </div>
      {drafts.length === 0 && <p className="m-0 text-sm text-ar-muted">{t('variants.hint')}</p>}
      {drafts.length > 0 && (
        <>
          {p.editingPlain && showsFirstNote(drafts) && (
            <p role="note" data-testid="variants-first-note" className="m-0 rounded-lg bg-ar-surface-muted px-3 py-2 text-sm text-ar-ink-2">
              {t('variants.firstNote')}
            </p>
          )}
          <div aria-hidden className={`hidden gap-x-3 text-xs font-bold uppercase tracking-[0.06em] text-ar-muted md:grid ${COLUMNS}`}>
            <span>{t('variants.name')}</span>
            <span>{t('variants.quantity')}</span>
            <span>{t('variants.renting')}</span>
            <span>{t('variants.barcode')}</span>
            <span>{p.canEditPricing ? t('variants.ownPriceShort') : ''}</span>
            <span />
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {drafts.map((d, i) => {
              const error = p.errors[d.key];
              const saved = d.id != null;
              const removable = !p.stockOnly && (saved ? drafts.length > 1 : !(d.existing && p.editingPlain));
              return (
                <li key={d.key} data-testid={`variant-row-${i}`} className={`grid gap-x-3 gap-y-2 border-t border-ar-subtle py-3 first:border-t-0 md:items-start ${multi ? 'md:grid-cols-[minmax(0,1.2fr)_4.5rem_minmax(0,1.2fr)_minmax(0,1.5fr)_2.5rem]' : 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_4.5rem_minmax(0,1.2fr)_minmax(0,1.5fr)_2.5rem]'}`}>
                  <div className="flex min-w-0 flex-col gap-1">
                    <Label>{t('variants.name')}</Label>
                    <input
                      value={d.name}
                      maxLength={MAX_VARIANT_NAME}
                      disabled={saved || p.stockOnly}
                      placeholder={t('variants.namePlaceholder')}
                      aria-label={t('variants.nameOf', { n: i + 1 })}
                      aria-invalid={!!error || undefined}
                      onChange={(e) => p.onPatch(d.key, { name: e.target.value })}
                      className={`${input} ${error ? errorBorder : ''}`}
                    />
                    {error && <span className="text-sm text-ar-danger">{t(`variants.errors.${error}`)}</span>}
                  </div>
                  <div className={`flex min-w-0 flex-col gap-1 ${multi ? 'md:order-last md:col-span-full' : ''}`}>
                    <Label>{t('variants.quantity')}</Label>
                    {multi ? (
                      <div className="flex flex-wrap gap-x-5 gap-y-2">
                        {p.outlets.map((o) => (
                          <label key={o.id} className="flex min-w-0 items-center gap-2 text-sm text-ar-ink-2">
                            <span className="min-w-0 max-w-[12rem] truncate">{o.name}</span>
                            <QuantityInput
                              value={d.stock.find((r) => r.outletId === o.id)?.stock ?? 0}
                              label={t('variants.quantityAt', { name: d.name || String(i + 1), outlet: o.name })}
                              disabled={p.branchOutletId != null && o.id !== p.branchOutletId}
                              onChange={(n) => p.onSetStock(d.key, o.id, n)}
                            />
                          </label>
                        ))}
                      </div>
                    ) : (
                      <QuantityInput
                        value={d.stock[0]?.stock ?? 0}
                        label={t('variants.quantityOf', { name: d.name || String(i + 1) })}
                        onChange={(n) => p.onSetStock(d.key, d.stock[0]?.outletId ?? 0, n)}
                      />
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>{t('variants.renting')}</Label>
                    <span className="flex h-11 items-center text-[15px] tabular-nums text-ar-ink-2">{saved ? d.renting : '—'}</span>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <Label>{t('variants.barcode')}</Label>
                    <input
                      value={d.barcode}
                      maxLength={64}
                      autoComplete="off"
                      spellCheck={false}
                      disabled={p.stockOnly}
                      placeholder={saved || d.existing ? '' : t('variants.barcodeAuto')}
                      aria-label={t('variants.barcodeOf', { n: i + 1 })}
                      onChange={(e) => p.onPatch(d.key, { barcode: e.target.value })}
                      className={`${input} font-mono tabular-nums`}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    {p.canEditPricing && (
                      <>
                        <Label>{t('variants.ownPriceShort')}</Label>
                        <div className="flex h-11 items-center gap-2">
                          <Switch
                            checked={d.ownPrice}
                            disabled={p.stockOnly}
                            labelledBy={undefined}
                            onChange={(on) => p.onPatch(d.key, { ownPrice: on, price: on ? d.price : null })}
                          />
                          <span className="text-sm text-ar-ink-2">{t('variants.ownPrice')}</span>
                        </div>
                        {d.ownPrice && (
                          <input
                            inputMode="numeric"
                            autoComplete="off"
                            value={d.price == null ? '' : String(d.price).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                            placeholder="—"
                            aria-label={t('variants.priceOf', { n: i + 1 })}
                            disabled={p.stockOnly}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/\D/g, '');
                              p.onPatch(d.key, { price: digits ? Number(digits) : null });
                            }}
                            className={`${input} tabular-nums ${error === 'priceNegative' ? errorBorder : ''}`}
                          />
                        )}
                      </>
                    )}
                  </div>
                  <div className="flex items-start justify-end md:justify-center">
                    {removable && (
                      <button
                        type="button"
                        aria-label={saved ? t('variants.remove') : t('variants.removeUnsaved')}
                        title={saved ? t('variants.remove') : t('variants.removeUnsaved')}
                        data-testid={`variant-remove-${i}`}
                        onClick={() => (saved ? p.onRemoveSaved(d) : p.onRemoveUnsaved(d.key))}
                        className={`flex h-11 w-10 items-center justify-center rounded-[10px] text-ar-muted hover:bg-ar-subtle ${saved ? 'hover:text-ar-danger' : ''}`}
                      >
                        <ShellIcon d={saved ? TRASH_ICON : ICONS.close} size={18} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {canAdd && (
            <button type="button" onClick={p.onAdd} className={`${outlineBtn} self-start`} data-testid="variants-add">
              {t('variants.add')}
            </button>
          )}
          <p className="m-0 text-xs text-ar-muted">{t('variants.sumNote')}</p>
        </>
      )}
    </section>
  );
}

function QuantityInput({ value, onChange, label, disabled }: { value: number; onChange: (n: number) => void; label: string; disabled?: boolean }) {
  return (
    <input
      inputMode="numeric"
      autoComplete="off"
      aria-label={label}
      disabled={disabled}
      value={value ? String(value) : ''}
      placeholder="0"
      onChange={(e) => onChange(parseCount(e.target.value))}
      className={`${input} w-full tabular-nums md:w-24`}
    />
  );
}
