# Spec — public shop chrome

Issue: #1734 · Status: accepted · Intent: ./intent.md

## Behavior

1. `ImageSearchPanel` does not render the idle promo / drop-zone banner. Hidden file input remains; `pickSignal` from the search-bar camera still opens it. Results / error / empty blocks still show after a pick.
2. `PublicProductGrid` has no `rental-dates-bar` beside the search field. `RentalDatesPanel` still opens from cart / sheet `onChangeDates` and from `plusOne` when the cart has no range yet.
3. Search row is search (+ optional camera) only; category chips unchanged.

## Out of scope

- Full visual redesign beyond these removals.
- Deleting unused locale keys.
- API / image-search backend.

## Acceptance

- [ ] Source test: no `rental-dates-bar`; idle image-search has no promo title block / `AiSearchTile` in idle UI
- [ ] Camera `data-testid="image-search-camera"` and `image-search-input` remain
