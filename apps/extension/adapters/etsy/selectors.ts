/**
 * Etsy selector map.
 *
 * Last calibrated: 2026-12-07 against sanitized captures of Etsy search,
 * listing, shop and review pages. Etsy ships a React/Preact front end and
 * rotates utility class names, so the map prefers stable `data-*` hooks where
 * one exists and falls back to the older `v2-listing-card__*` structure.
 *
 * When Etsy changes markup:
 * - add the new hook before removing the old selector while both shapes exist;
 * - capture a sanitized fixture under `tests/fixtures/marketplace/etsy/`;
 * - update the calibration date above.
 *
 * Optional fields are represented as optional entries. An adapter that cannot
 * find one omits the field and records a warning; it must never default a
 * price, rating or count to zero.
 */
import type { SelectorMap } from '../base/selectors.ts';

export const etsySelectors: SelectorMap = {
  searchResult: {
    item: '[data-search-results] [data-listing-id], [data-search-results] li.wt-list-unstyled',
    title: {
      selector: 'h3.v2-listing-card__title, h2.v2-listing-card__title, .v2-listing-card__title',
    },
    price: { selector: '.v2-listing-card__price, p.wt-text-title-03' },
    url: { selector: 'a.listing-link, a[href*="/listing/"]', attribute: 'href' },
    image: { selector: 'img.wt-image, .v2-listing-card__img img, img', attribute: 'src' },
    shop: { selector: '.v2-listing-card__shop p, .v2-listing-card__shop' },
    rating: {
      selector: '[data-rating], .wt-screen-reader-only, [aria-label*="out of 5 stars"]',
    },
    reviewCount: {
      selector: '[data-review-count], .v2-listing-card__rating .wt-text-body-01',
    },
  },
  listing: {
    title: { selector: 'h1[data-buy-box-listing-title], h1.wt-text-body-01, h1' },
    price: {
      selector:
        '[data-buy-box-region="price"] p, [data-buy-box-region="price"], p.wt-text-title-03',
    },
    description: { selector: '[data-product-details-description-text-content]' },
    images: {
      selector:
        'ul[data-palette-data] img, .listing-page-image-carousel img, [data-component="listing-page-image-carousel"] img',
    },
    seller: { selector: '[data-shop-name] a, a[href*="/shop/"]' },
    rating: { selector: '[data-rating], [aria-label*="out of 5 stars"]' },
    reviewCount: { selector: '[data-review-count], a[href*="#reviews"]' },
    category: { selector: 'nav[aria-label="Breadcrumb"] li:last-child' },
  },
  shop: {
    name: { selector: 'h1.wt-text-heading-01, h1' },
    country: { selector: '[data-shop-country], .shop-location' },
    listingCount: { selector: '[data-listing-count], .shop-listing-count' },
    rating: { selector: '[data-shop-rating], .shop-rating, [aria-label*="out of 5 stars"]' },
  },
  reviews: {
    item: '[data-reviews-list] li[data-review-id], ul.reviews-list li.review',
    rating: { selector: '[data-rating], .review-rating, [aria-label*="out of 5 stars"]' },
    content: { selector: '.review-content, [data-review-content]' },
    author: { selector: '.review-author, [data-review-author]' },
    date: { selector: 'time, .review-date', attribute: 'datetime' },
  },
};
