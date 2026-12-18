'use client';

/**
 * #560 action dialogs of Chi tiết đơn: Giao đồ, Nhận trả, Huỷ / Xoá. Shell tokens; rows and labels
 * follow the iOS hand-over / return sheets (see ./actions-model). The page does the API calls.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ICONS, ShellIcon } from '../../components/shell/Icon';
import type { Money, T } from '../list/parts';
import { dialogFocusSelector, handOverView, parseFee, returnView, rowAmountText, type MoneyRow } from './actions-model';
import { PhotoBlock, PickupPhotosCompare } from './photos';
import type { OrderDetailLike } from '../orders-model';
import { canReceiveLater, notePlaceholderKey, showsNoteRequired, type ReceivedView } from '../items-received-model';

const ring = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ar-primary';
const closeBtn = `inline-flex h-11 items-center justify-center rounded-xl border border-ar-line bg-ar-surface px-4 text-[15px] font-semibold text-ar-ink hover:bg-ar-subtle disabled:opacity-50 ${ring}`;
const okBtn = `inline-flex h-11 flex-1 items-center justify-center rounded-xl px-4 text-[15px] font-semibold disabled:opacity-60 sm:flex-none ${ring}`;

export function ActionDialog({
  open,
  title,
  subtitle,
  onClose,
  closeLabel,
  busy,
  children,
  footer,
  initialFocus,
  roomy = false,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel: string;
  busy?: boolean;
  children?: React.ReactNode;
  footer: React.ReactNode;
  /** #1498 `button`: focus the safe button, not the first input (no keyboard opens by itself) */
  initialFocus?: 'input' | 'button';
  /** #1772 dialogs with money (Giao đồ, Nhận trả, xác nhận đơn, đợt cọc): 640px like the roomy `Modal`; others 480px */
  roomy?: boolean;
}) {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Focus in on open, back to the opener on close; Esc closes unless a call is running.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) closeRef.current();
      // Keep Tab inside the dialog
      if (e.key !== 'Tab' || !panelRef.current) return;
      const els = [...panelRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
      if (els.length === 0) return;
      const first = els[0];
      const last = els[els.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panelRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const first = panelRef.current?.querySelector<HTMLElement>(dialogFocusSelector(initialFocus));
    (first || panelRef.current)?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/50" onClick={() => !busy && onClose()} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        className={`relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-ar-surface text-ar-ink shadow-xl outline-none sm:rounded-2xl ${roomy ? 'sm:max-w-[640px]' : 'sm:max-w-[480px]'}`}
      >
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-5">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id={id} className="m-0 text-xl font-bold">
              {title}
            </h2>
            {subtitle && <p className="m-0 text-sm tabular-nums text-ar-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={closeLabel}
            className={`-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-ar-muted hover:bg-ar-subtle ${ring}`}
          >
            <ShellIcon d={ICONS.close} size={18} />
          </button>
        </div>
        {children && <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-3">{children}</div>}
        <div className="flex gap-2.5 px-5 pb-5 pt-3 sm:justify-end">{footer}</div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Money box
// ----------------------------------------------------------------------------

function MoneyBox({
  rows,
  total,
  t,
  money,
  editHref,
  onEdit,
}: {
  rows: MoneyRow<string>[];
  total: { label: string; amount: number; tone: string };
  t: T;
  money: Money;
  /** #1762 "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›" under the rows (Nhận trả of an order the user may edit) */
  editHref?: string | null;
  onEdit?: () => void;
}) {
  return (
    <>
    <dl className="m-0 flex flex-col gap-2 rounded-2xl bg-ar-surface-muted px-4 py-3 text-[15px]">
      {rows.map((r) => (
        <div key={r.key} className="flex items-baseline justify-between gap-3">
          <dt className="text-ar-ink-2">{t(`detail.dialog.rows.${r.key}`)}</dt>
          <dd className="m-0 tabular-nums text-ar-ink">{rowAmountText(r.key, r.amount, money)}</dd>
        </div>
      ))}
      <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-ar-line pt-2.5">
        <dt className="text-base font-bold text-ar-ink">{total.label}</dt>
        <dd className={`m-0 text-xl font-bold tabular-nums ${total.tone}`}>{money(total.amount)}</dd>
      </div>
    </dl>
    {editHref && (
      <Link href={editHref} onClick={onEdit} data-edit-link className={`self-start text-[15px] font-semibold text-ar-primary-ink hover:underline ${ring}`}>
        {t('detail.dialog.editLink')}
      </Link>
    )}
    </>
  );
}

export interface DialogItem {
  id: number | string;
  name: string;
  qty: number;
  image: string | null;
}

function Items({ items }: { items: DialogItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-3 text-[15px]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-ar-subtle text-ar-muted">
            {item.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.image} alt="" className="h-full w-full object-cover" />
            ) : (
              <ShellIcon d={ICONS.box} size={18} />
            )}
          </span>
          <span className="min-w-0 flex-1 truncate text-ar-ink">{item.name}</span>
          <span className="shrink-0 tabular-nums text-ar-muted">× {item.qty}</span>
        </li>
      ))}
    </ul>
  );
}

function Papers({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return (
    <p className="m-0 text-[15px] text-ar-ink-2">
      {label}: <span className="font-semibold text-ar-ink">{text}</span>
    </p>
  );
}

// ----------------------------------------------------------------------------
// Giao đồ / Nhận trả
// ----------------------------------------------------------------------------

interface ActionProps {
  open: boolean;
  onClose: () => void;
  order: OrderDetailLike;
  subtitle: string;
  items: DialogItem[];
  papers: string;
  t: T;
  money: Money;
}

/** Runs the confirm, closes on success; the page shows API errors. */
function useSubmit(onClose: () => void) {
  const [submitting, setSubmitting] = useState(false);
  const run = async (action: () => Promise<boolean | void>) => {
    setSubmitting(true);
    try {
      const ok = await action();
      if (ok !== false) onClose();
    } catch {
      // useGlobalErrorHandler shows the API error
    } finally {
      setSubmitting(false);
    }
  };
  return { submitting, run };
}

export function HandOverDialog({
  onConfirm,
  extra,
  ...p
}: ActionProps & {
  /** #1420 the photos chosen go first in memory; the page sends them after the status changed */
  onConfirm: (photos: File[]) => Promise<boolean | void>;
  /** #1199: deposit stages still unpaid (their money is part of `due`; they are collected first, then the order is handed over) */
  extra?: React.ReactNode;
}) {
  const { submitting, run } = useSubmit(p.onClose);
  const m = handOverView(p.order);
  const [photos, setPhotos] = useState<File[]>([]);
  useEffect(() => {
    if (!p.open) setPhotos([]);
  }, [p.open]);
  return (
    <ActionDialog
      open={p.open}
      title={p.t('detail.dialog.handover.title')}
      roomy
      subtitle={p.subtitle}
      onClose={p.onClose}
      closeLabel={p.t('detail.dialog.close')}
      busy={submitting}
      footer={
        <>
          <button type="button" onClick={p.onClose} disabled={submitting} className={closeBtn}>
            {p.t('detail.dialog.close')}
          </button>
          <button type="button" onClick={() => run(() => onConfirm(photos))} disabled={submitting} className={`${okBtn} bg-ar-primary text-ar-on-primary hover:opacity-95`}>
            {m.due > 0 ? p.t('detail.dialog.handover.confirm', { amount: p.money(m.due) }) : p.t('detail.dialog.handover.confirmFree')}
          </button>
        </>
      }
    >
      <PhotoBlock title={p.t('detail.dialog.photos.conditionTitle')} files={photos} onChange={setPhotos} t={p.t} />
      <Items items={p.items} />
      {extra}
      <MoneyBox rows={m.rows} total={{ label: p.t('detail.dialog.result.due'), amount: m.due, tone: 'text-ar-ink' }} t={p.t} money={p.money} />
      <Papers label={p.t('detail.dialog.papersKeep')} text={p.papers} />
    </ActionDialog>
  );
}

const feeState = (v: number | null | undefined) => ({ text: v ? String(v) : '', value: v || 0 });
const feeInput =
  'h-11 w-full min-w-0 rounded-xl border border-ar-line bg-ar-surface px-3 text-right text-[15px] tabular-nums text-ar-ink placeholder:text-ar-faint focus:border-ar-primary focus:outline-none focus:ring-2 focus:ring-ar-primary-soft';
const noteInput =
  'h-11 w-full min-w-0 rounded-xl border border-ar-line bg-ar-surface px-3 text-[15px] text-ar-ink placeholder:text-ar-faint focus:border-ar-primary focus:outline-none focus:ring-2 focus:ring-ar-primary-soft';
const laterBtn = `inline-flex h-11 w-full items-center justify-center rounded-xl border border-ar-primary bg-ar-surface px-4 text-[15px] font-semibold text-ar-primary-ink hover:bg-ar-primary-soft disabled:opacity-40 sm:w-auto sm:whitespace-nowrap ${ring}`;
/** #1772 Đóng · "Nhận đồ, hoàn tiền sau" · the usual return: one row on the 640px dialog like every other footer, stacked full
 * width with the main action on top on a phone */
const threeButtonRow = 'flex w-full flex-col-reverse gap-2.5 sm:w-auto sm:flex-row sm:justify-end';
const stackedBtn = 'w-full flex-none whitespace-nowrap sm:w-auto';

export function ReturnDialog({
  onConfirm,
  onReceive,
  received,
  pickupPhotos,
  editHref,
  ...p
}: ActionProps & {
  /** Days late (the subtitle already says it) */
  lateDays: number;
  /** #1420 uploaded at hand-over, to compare; a click opens a new tab */
  pickupPhotos: string[];
  /** The usual return; `note` is the note typed in the dialog (null when it has no note field) */
  onConfirm: (fees: { lateFee: number; damageFee: number }, note: string | null) => Promise<boolean | void>;
  /** #1744 "Nhận đồ, trả sau": given for a rental whose items are still out (the tick, the note and the second button) */
  onReceive?: (input: { complete: boolean; note: string; fees: { lateFee: number; damageFee: number } }) => Promise<boolean | void>;
  /** #1744 the items came back already: the green line instead of the tick and the note; the primary button settles */
  received?: ReceivedView | null;
  /** #1762 the edit page of this order, for a user who may edit it: a link under the money box */
  editHref?: string | null;
}) {
  const { submitting, run } = useSubmit(p.onClose);
  // #1494 one "Phụ thu": prefilled with the saved late fee + extra fee, sent as the extra fee (lateFee 0)
  const savedSurcharge = (Number(p.order.lateFee) || 0) + (Number(p.order.damageFee) || 0);
  const [surcharge, setSurcharge] = useState(() => feeState(savedSurcharge));
  // #1744 "Đã nhận đủ đồ" (on) and the note, prefilled with the saved return note as iOS
  const offersLater = !received && !!onReceive;
  const savedNote = p.order.returnNotes || '';
  const [complete, setComplete] = useState(true);
  const [note, setNote] = useState(savedNote);
  useEffect(() => {
    if (!p.open) return;
    setSurcharge(feeState(savedSurcharge));
    setComplete(true);
    setNote(savedNote);
  }, [p.open, savedSurcharge, savedNote]);
  const fees = { lateFee: 0, damageFee: surcharge.value };
  const m = returnView(p.order, fees);
  const r = m.result;
  const total =
    r.kind === 'refund'
      ? { label: p.t('detail.dialog.result.refund'), amount: r.amount, tone: 'text-ar-done' }
      : r.kind === 'collect'
        ? { label: p.t('detail.dialog.result.collect'), amount: r.amount, tone: 'text-ar-ink' }
        : { label: p.t('detail.dialog.result.nothing'), amount: 0, tone: 'text-ar-ink' };
  const confirm =
    r.kind === 'refund'
      ? p.t('detail.dialog.takeBack.confirmRefund', { amount: p.money(r.amount) })
      : r.kind === 'collect'
        ? p.t('detail.dialog.takeBack.confirmCollect', { amount: p.money(r.amount) })
        : p.t('detail.dialog.takeBack.confirmFree');
  const surchargeId = useId();
  const canLater = canReceiveLater(complete, note);
  const later = offersLater && !!onReceive;
  const closeButton = (
    <button type="button" onClick={p.onClose} disabled={submitting} className={later ? `${closeBtn} ${stackedBtn}` : closeBtn}>
      {p.t('detail.dialog.close')}
    </button>
  );
  const confirmButton = (
    <button
      type="button"
      onClick={() => run(() => onConfirm(fees, offersLater ? note : null))}
      disabled={submitting}
      className={`${okBtn} bg-ar-primary text-ar-on-primary hover:opacity-95${later ? ` ${stackedBtn}` : ''}`}
    >
      {confirm}
    </button>
  );
  return (
    <ActionDialog
      open={p.open}
      title={p.t('detail.dialog.takeBack.title')}
      roomy
      subtitle={p.subtitle}
      onClose={p.onClose}
      closeLabel={p.t('detail.dialog.close')}
      busy={submitting}
      footer={
        later && onReceive ? (
          // #1744 Đóng · "Nhận đồ, hoàn tiền sau" · the usual return (#1772)
          <div data-return-footer className={threeButtonRow}>
            {closeButton}
            <button
              type="button"
              data-receive-later
              onClick={() => run(() => onReceive({ complete, note, fees }))}
              disabled={submitting || !canLater}
              className={laterBtn}
            >
              {p.t('received.later')}
            </button>
            {confirmButton}
          </div>
        ) : (
          <>
            {closeButton}
            {confirmButton}
          </>
        )
      }
    >
      <Items items={p.items} />
      <PickupPhotosCompare urls={pickupPhotos} t={p.t} />
      {received && (
        <div data-items-received className="flex flex-col gap-1 rounded-2xl border border-ar-done/30 bg-ar-done-bg px-3.5 py-3">
          <span className="text-[15px] font-bold text-ar-done">✓ {[p.t('received.done'), received.by].filter(Boolean).join(' · ')}</span>
          <span className={`whitespace-pre-wrap break-words text-[15px] ${received.missing ? 'font-semibold text-ar-unprepared' : 'text-ar-ink'}`}>{received.state}</span>
        </div>
      )}
      {offersLater && (
        <div data-receive-box className="flex flex-col gap-2 rounded-2xl border border-ar-line px-3 pb-3 pt-1">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-ar-ink">
            <input
              type="checkbox"
              checked={complete}
              onChange={(e) => setComplete(e.target.checked)}
              className="h-5 w-5 cursor-pointer accent-ar-primary"
            />
            {p.t('received.complete')}
          </label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={p.t(notePlaceholderKey(complete))}
            aria-label={p.t(notePlaceholderKey(complete))}
            aria-invalid={showsNoteRequired(complete, note) || undefined}
            autoComplete="off"
            className={noteInput}
          />
          {showsNoteRequired(complete, note) && <p className="m-0 text-sm text-ar-danger">{p.t('received.noteRequired')}</p>}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={surchargeId} className="text-sm font-semibold text-ar-ink-2">
          {p.t('detail.dialog.takeBack.surcharge')}
        </label>
        <input id={surchargeId} inputMode="decimal" autoComplete="off" value={surcharge.text} placeholder="0" onChange={(e) => setSurcharge(parseFee(e.target.value))} className={feeInput} />
      </div>
      <MoneyBox rows={m.rows} total={total} t={p.t} money={p.money} editHref={editHref} onEdit={p.onClose} />
      <Papers label={p.t('detail.dialog.papersReturn')} text={p.papers} />
    </ActionDialog>
  );
}

// ----------------------------------------------------------------------------
// Huỷ / Xoá
// ----------------------------------------------------------------------------

export function DangerDialog({
  open,
  title,
  message,
  keepLabel,
  confirmLabel,
  closeLabel,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  keepLabel: string;
  confirmLabel: string;
  closeLabel: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ActionDialog
      open={open}
      title={title}
      onClose={onClose}
      closeLabel={closeLabel}
      busy={busy}
      footer={
        <>
          <button type="button" data-autofocus onClick={onClose} disabled={busy} className={`${closeBtn} flex-1 sm:flex-none`}>
            {keepLabel}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className={`${okBtn} bg-ar-danger text-white hover:opacity-95`}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="m-0 text-[15px] text-ar-ink-2">{message}</p>
    </ActionDialog>
  );
}
