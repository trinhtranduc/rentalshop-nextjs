# Plan — #1772

1. `apps/client/app/orders/detail/dialogs.tsx`: `roomy` prop on `ActionDialog`; widths 480/640; return footer `threeButtonRow`.
2. Pass `roomy` in `dialogs.tsx` (hand over, return), `orders/create/ConfirmDialog.tsx`, `installments/InstallmentDialogs.tsx` (collect, edit).
3. Verify: `npx tsc --noEmit -p apps/client/tsconfig.json` (149 old errors), `next lint --file` on the 3 files, `yarn --cwd tests test web-items-received web-order installments hardcoded-vietnamese` in both TZ, headed Chrome on a local API: return dialog at 1280 and 390 wide (button boxes measured), hand-over dialog at 1280.
