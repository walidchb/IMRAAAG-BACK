import { AppException } from '../errors/app-exception';
import { AppErrorCode } from '../errors/error-codes.enum';

/**
 * Promo windows (PRODUCT-PROMO-PERIODS-IMPLEMENTATION-PLAN.md).
 *
 * The promo price already exists on the product (`Product.price`) and on the variant
 * (`ProductVariant.priceOverride`). A promo period adds an optional half-open window
 * `[startsAt, endsAt)` during which that promo price is charged. No window (both dates null)
 * means a permanent promo — exactly the historical behaviour — so existing documents keep
 * resolving the same way.
 *
 * This module is the single source of truth for "what does this unit cost right now". It is
 * deliberately free of Mongoose/DI/I/O: every caller captures one `now` per request and passes
 * it in, so two lines in the same response can never disagree at a window boundary.
 */
export type PromoState = 'none' | 'scheduled' | 'active' | 'expired';

export interface PromoWindow {
  startsAt?: Date | string | null;
  endsAt?: Date | string | null;
}

export interface ProductPricingInput {
  price: number;
  originalPrice: number;
  promoStartsAt?: Date | string | null;
  promoEndsAt?: Date | string | null;
}

export interface VariantPricingInput {
  priceOverride?: number | null;
  compareAtPrice?: number | null;
  promoStartsAt?: Date | string | null;
  promoEndsAt?: Date | string | null;
}

export interface ResolvedUnitPrice {
  /** What the customer pays now. */
  price: number;
  /** Regular "was"; equals `price` when no promo is active. */
  compareAtPrice: number;
  /** True only when the selected source is inside its window / has no window. */
  promoActive: boolean;
  source: 'variant' | 'product';
}

export function hasWindow(w: PromoWindow): boolean {
  return w.startsAt != null && w.endsAt != null;
}

export function promoState(w: PromoWindow, now: Date): PromoState {
  if (!hasWindow(w)) return 'none';
  const start = new Date(w.startsAt as Date | string);
  const end = new Date(w.endsAt as Date | string);
  if (now < start) return 'scheduled';
  if (now >= end) return 'expired';
  return 'active';
}

export function isPromoActive(w: PromoWindow, now: Date): boolean {
  const state = promoState(w, now);
  return state === 'none' || state === 'active';
}

export function resolveProductPrice(p: ProductPricingInput, now: Date): ResolvedUnitPrice {
  const window = { startsAt: p.promoStartsAt, endsAt: p.promoEndsAt };
  // Defensive: a partial/mocked product row may omit `originalPrice`; treat it as equal to
  // the selling price rather than producing NaN. Real product documents always carry both.
  const originalPrice =
    typeof p.originalPrice === 'number' ? p.originalPrice : p.price;
  if (isPromoActive(window, now)) {
    return {
      price: p.price,
      compareAtPrice: Math.max(originalPrice, p.price),
      promoActive: true,
      source: 'product',
    };
  }
  return {
    price: originalPrice,
    compareAtPrice: originalPrice,
    promoActive: false,
    source: 'product',
  };
}

export function resolveUnitPrice(
  p: ProductPricingInput,
  v: VariantPricingInput | null | undefined,
  now: Date,
): ResolvedUnitPrice {
  const product = resolveProductPrice(p, now);
  if (!v) return product;

  if (v.priceOverride == null) {
    // No variant promo: the charged price is the product's. A variant may still declare its
    // own regular (compare-at) price — the pre-discount figure shown for that unit — so keep
    // surfacing it instead of dropping it (backward-compatible with the pre-promo model).
    if (v.compareAtPrice == null) return product;
    return {
      price: product.price,
      compareAtPrice: Math.max(v.compareAtPrice, product.price),
      promoActive: product.promoActive,
      source: 'product',
    };
  }

  const window = { startsAt: v.promoStartsAt, endsAt: v.promoEndsAt };
  if (isPromoActive(window, now)) {
    const productOriginal =
      typeof p.originalPrice === 'number' ? p.originalPrice : v.priceOverride;
    const regular = v.compareAtPrice ?? productOriginal;
    return {
      price: v.priceOverride,
      compareAtPrice: Math.max(regular, v.priceOverride),
      promoActive: true,
      source: 'variant',
    };
  }

  // Override exists but its window is scheduled/expired: revert to the variant's own regular
  // price, else inherit the product's current resolution.
  if (v.compareAtPrice != null) {
    return {
      price: v.compareAtPrice,
      compareAtPrice: v.compareAtPrice,
      promoActive: false,
      source: 'variant',
    };
  }
  return product;
}

/**
 * Strict ISO-8601 with an explicit offset (`Z` or `±HH:MM`).
 *
 * Offset-less strings are rejected on purpose: `new Date('2026-12-01T00:00')` is read as
 * server-local time, which is exactly the timezone bug this feature avoids.
 */
const ISO_WITH_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Normalise one boundary value to a `Date` (or `undefined`/`null`).
 *
 * - `undefined` → `undefined` (caller treats "omitted" as "unchanged")
 * - `null` → `null` (explicit clear)
 * - `Date` → `Date` (already parsed, e.g. a stored value)
 * - ISO string with an offset → `Date`
 * - anything else → `PROMO_PERIOD_INVALID { reason: 'invalid_instant' }`
 */
export function parsePromoInstant(
  value: string | Date | null | undefined,
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new AppException(AppErrorCode.PROMO_PERIOD_INVALID, {
        reason: 'invalid_instant',
      });
    }
    return value;
  }
  if (typeof value !== 'string' || !ISO_WITH_OFFSET.test(value)) {
    throw new AppException(AppErrorCode.PROMO_PERIOD_INVALID, {
      reason: 'invalid_instant',
    });
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppException(AppErrorCode.PROMO_PERIOD_INVALID, {
      reason: 'invalid_instant',
    });
  }
  return parsed;
}

/**
 * Validate an **effective** promo window (incoming value, else the stored one).
 *
 * Rules (plan §4.6):
 * - both boundaries or neither (`both_required`)
 * - valid instants (`invalid_instant`, via {@link parsePromoInstant})
 * - `endsAt > startsAt` (`end_before_start`)
 * - a variant window requires its own effective promo price (`missing_promo_price`)
 *
 * Returns the normalised dates so the caller can persist them without parsing twice.
 */
export function assertPromoWindow(
  window: PromoWindow,
  options: { requirePromoPrice?: boolean } = {},
): { startsAt: Date | null; endsAt: Date | null } {
  const hasStart = window.startsAt != null;
  const hasEnd = window.endsAt != null;

  if (hasStart !== hasEnd) {
    throw new AppException(AppErrorCode.PROMO_PERIOD_INVALID, {
      reason: 'both_required',
    });
  }
  if (!hasStart && !hasEnd) {
    return { startsAt: null, endsAt: null };
  }

  const start = parsePromoInstant(window.startsAt) as Date;
  const end = parsePromoInstant(window.endsAt) as Date;

  if (end.getTime() <= start.getTime()) {
    throw new AppException(AppErrorCode.PROMO_PERIOD_INVALID, {
      reason: 'end_before_start',
    });
  }
  if (options.requirePromoPrice) {
    throw new AppException(AppErrorCode.PROMO_PERIOD_INVALID, {
      reason: 'missing_promo_price',
    });
  }

  return { startsAt: start, endsAt: end };
}
