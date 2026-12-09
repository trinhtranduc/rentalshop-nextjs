/**
 * The Tổng quan number tile (#604), shared with Sản phẩm › Vốn hàng (#1756): white card with a line border, a small
 * label on top, the big value, then a note and a chip row at the bottom. `KpiTiles` builds its buttons from the same
 * classes and adds the arrow, the forecast bar and the sparkline.
 */
import React from 'react';
import type { ChipTone } from '../overview-model';

export const cardClass = 'rounded-2xl border border-ar-line bg-ar-surface shadow-ar';
/** Layout of one tile (inside `cardClass`) */
export const tileClass = 'flex min-w-0 flex-col gap-2.5 px-[18px] pb-4 pt-[18px] text-left text-ar-ink';
export const tileLabelClass = 'flex w-full items-center justify-between text-sm text-ar-ink-2';
export const tileValueClass = 'truncate text-[26px] font-bold leading-8 tracking-[-0.01em] tabular-nums';
export const tileNoteClass = 'text-xs text-ar-muted';
/** Bottom row: chips on the left (or nothing), the sparkline on the right */
export const tileFootClass = 'flex min-h-[28px] w-full items-center justify-between gap-2';

export const CHIP_CLASS: Record<ChipTone, string> = {
  up: 'bg-ar-done-bg text-ar-done',
  down: 'bg-ar-late-bg text-ar-late',
  warn: 'bg-ar-unprepared-bg text-ar-unprepared',
  info: 'bg-ar-reserved-bg text-ar-reserved',
};

export function ChipPill({ tone, children }: { tone: ChipTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-[3px] text-xs font-semibold ${CHIP_CLASS[tone]}`}>
      {children}
    </span>
  );
}

/** A number-only tile (opens nothing): label, value, an optional note (one line per string), chips at the bottom */
export function StatTile({
  label,
  value,
  valueClass = '',
  note,
  chips = [],
  testId,
}: {
  label: string;
  value: string;
  /** e.g. `text-ar-done` for money earned */
  valueClass?: string;
  note?: string | string[] | null;
  chips?: Array<{ tone: ChipTone; text: string }>;
  testId?: string;
}) {
  return (
    <div className={`${cardClass} ${tileClass}`} data-testid={testId}>
      <span className={tileLabelClass}>{label}</span>
      <span className={`${tileValueClass} ${valueClass}`.trim()}>{value}</span>
      {note && note.length > 0 && (
        <span className={tileNoteClass}>
          {(Array.isArray(note) ? note : [note]).map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </span>
      )}
      <span className={tileFootClass}>
        {chips.length > 0 ? (
          <span className="flex flex-wrap items-center gap-1.5">
            {chips.map((chip) => (
              <ChipPill key={chip.text} tone={chip.tone}>
                {chip.text}
              </ChipPill>
            ))}
          </span>
        ) : (
          <span />
        )}
      </span>
    </div>
  );
}
