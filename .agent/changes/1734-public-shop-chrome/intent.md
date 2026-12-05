# Public shop: leaner search chrome

Issue: #1734 · Author: owner · Status: accepted · Created: 2026-12-05

## Problem

Owner redesign: the AI sample banner (“Có ảnh mẫu?…”) duplicates the camera beside search; the rental-dates control beside search duplicates the cart’s dates.

## Proposed outcome

- No AI sample banner; camera next to search still opens the picker; results show after a photo.
- No dates control next to search; dates only via cart / sheet “Đổi” (and add-to-cart when no dates yet).

## Affected users and systems

Public shop visitors (`apps/client` public products UI). No API.

## Constraints

No API change. Keep unused i18n keys. Target `dev`.

## Open questions

None.

## Decision log

- 2026-12-05 — Owner: drop AI sample section and search-bar dates.
