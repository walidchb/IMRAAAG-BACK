import {
  assertPromoWindow,
  hasWindow,
  isPromoActive,
  parsePromoInstant,
  promoState,
  resolveProductPrice,
  resolveUnitPrice,
} from './promo';
import { AppException } from '../errors/app-exception';
import { AppErrorCode } from '../errors/error-codes.enum';

const product = { price: 1000, originalPrice: 1500 };
const start = new Date('2026-12-01T00:00:00.000Z');
const end = new Date('2026-12-20T23:59:59.000Z');
const before = new Date('2026-11-01T00:00:00.000Z');
const inside = new Date('2026-12-10T00:00:00.000Z');
const after = new Date('2027-01-01T00:00:00.000Z');

function reasonOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppException);
    return (err as AppException).errorParams.reason;
  }
  throw new Error('expected a throw');
}

describe('promo helpers', () => {
  describe('hasWindow / promoState / isPromoActive', () => {
    it('treats both-null as no window (permanent)', () => {
      expect(hasWindow({})).toBe(false);
      expect(promoState({}, inside)).toBe('none');
      expect(isPromoActive({}, inside)).toBe(true);
    });

    it('classifies scheduled, active and expired states', () => {
      expect(promoState({ startsAt: start, endsAt: end }, before)).toBe('scheduled');
      expect(promoState({ startsAt: start, endsAt: end }, inside)).toBe('active');
      expect(promoState({ startsAt: start, endsAt: end }, after)).toBe('expired');
    });

    it('uses a half-open interval (now === end is expired, now === start is active)', () => {
      expect(isPromoActive({ startsAt: start, endsAt: end }, start)).toBe(true);
      expect(isPromoActive({ startsAt: start, endsAt: end }, end)).toBe(false);
    });
  });

  describe('resolveProductPrice', () => {
    it('charges the promo price and shows original as "was" when active', () => {
      expect(resolveProductPrice({ ...product, promoStartsAt: start, promoEndsAt: end }, inside)).toEqual({
        price: 1000,
        compareAtPrice: 1500,
        promoActive: true,
        source: 'product',
      });
    });

    it('charges the regular price with no discount when scheduled', () => {
      expect(resolveProductPrice({ ...product, promoStartsAt: start, promoEndsAt: end }, before)).toEqual({
        price: 1500,
        compareAtPrice: 1500,
        promoActive: false,
        source: 'product',
      });
    });

    it('charges the regular price with no discount when expired', () => {
      expect(resolveProductPrice({ ...product, promoStartsAt: start, promoEndsAt: end }, after)).toEqual({
        price: 1500,
        compareAtPrice: 1500,
        promoActive: false,
        source: 'product',
      });
    });

    it('keeps permanent (no window) behaviour identical to today', () => {
      expect(resolveProductPrice(product, inside)).toEqual({
        price: 1000,
        compareAtPrice: 1500,
        promoActive: true,
        source: 'product',
      });
    });
  });

  describe('resolveUnitPrice', () => {
    const variant = { compareAtPrice: 1400, priceOverride: 800 };

    it('inherits the product result when the variant has no override', () => {
      expect(resolveUnitPrice(product, null, inside)).toEqual(
        resolveProductPrice(product, inside),
      );
      expect(resolveUnitPrice(product, { priceOverride: null }, inside)).toEqual(
        resolveProductPrice(product, inside),
      );
    });

    it('prefers an active variant promo over the product', () => {
      expect(resolveUnitPrice({ ...product, promoStartsAt: start, promoEndsAt: end }, variant, inside)).toEqual({
        price: 800,
        compareAtPrice: 1400,
        promoActive: true,
        source: 'variant',
      });
    });

    it('falls back to the variant regular price when its window is scheduled', () => {
      expect(
        resolveUnitPrice(
          product,
          { ...variant, promoStartsAt: start, promoEndsAt: end },
          before,
        ),
      ).toEqual({
        price: 1400,
        compareAtPrice: 1400,
        promoActive: false,
        source: 'variant',
      });
    });

    it('falls back to the variant regular price when its window is expired', () => {
      expect(
        resolveUnitPrice(product, { ...variant, promoStartsAt: start, promoEndsAt: end }, after),
      ).toEqual({
        price: 1400,
        compareAtPrice: 1400,
        promoActive: false,
        source: 'variant',
      });
    });

    it('inherits the product resolution when an inactive override has no compare-at', () => {
      expect(
        resolveUnitPrice(
          { ...product, promoStartsAt: start, promoEndsAt: end },
          { priceOverride: 800, promoStartsAt: start, promoEndsAt: end },
          after,
        ),
      ).toEqual({
        price: 1500,
        compareAtPrice: 1500,
        promoActive: false,
        source: 'product',
      });
    });

    it('clamps a "was" below the charged price defensively', () => {
      const resolved = resolveUnitPrice(product, { priceOverride: 800, compareAtPrice: 700 }, inside);
      expect(resolved.compareAtPrice).toBe(800);
    });
  });

  describe('parsePromoInstant', () => {
    it('accepts ISO-8601 with Z and with an explicit offset', () => {
      expect(parsePromoInstant('2026-12-01T00:00:00.000Z')).toEqual(
        new Date('2026-12-01T00:00:00.000Z'),
      );
      expect(parsePromoInstant('2026-12-01T00:00:00+01:00')).toEqual(
        new Date('2026-11-30T23:00:00.000Z'),
      );
    });

    it('returns undefined for omitted, null for explicit clear, and a Date unchanged', () => {
      expect(parsePromoInstant(undefined)).toBeUndefined();
      expect(parsePromoInstant(null)).toBeNull();
      expect(parsePromoInstant(start)).toBe(start);
    });

    it('rejects an offset-less timestamp instead of reading it as server-local', () => {
      expect(reasonOf(() => parsePromoInstant('2026-12-01T00:00'))).toBe('invalid_instant');
    });

    it('rejects garbage and invalid dates', () => {
      expect(reasonOf(() => parsePromoInstant('not-a-date'))).toBe('invalid_instant');
      expect(reasonOf(() => parsePromoInstant('2026-13-01T00:00:00Z'))).toBe('invalid_instant');
    });
  });

  describe('assertPromoWindow', () => {
    it('accepts both-null (no window) and returns nulls', () => {
      expect(assertPromoWindow({})).toEqual({ startsAt: null, endsAt: null });
      expect(assertPromoWindow({ startsAt: null, endsAt: null })).toEqual({
        startsAt: null,
        endsAt: null,
      });
    });

    it('normalises a valid pair to Dates', () => {
      expect(
        assertPromoWindow({
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: '2026-12-20T23:59:59.000Z',
        }),
      ).toEqual({ startsAt: start, endsAt: end });
    });

    it('rejects exactly one boundary', () => {
      expect(reasonOf(() => assertPromoWindow({ startsAt: start }))).toBe('both_required');
      expect(reasonOf(() => assertPromoWindow({ endsAt: end }))).toBe('both_required');
    });

    it('rejects an end that is not after the start', () => {
      expect(
        reasonOf(() => assertPromoWindow({ startsAt: end, endsAt: start })),
      ).toBe('end_before_start');
      expect(
        reasonOf(() => assertPromoWindow({ startsAt: start, endsAt: start })),
      ).toBe('end_before_start');
    });

    it('requires a promo price for a variant window', () => {
      expect(
        reasonOf(() =>
          assertPromoWindow({ startsAt: start, endsAt: end }, { requirePromoPrice: true }),
        ),
      ).toBe('missing_promo_price');
    });
  });
});
