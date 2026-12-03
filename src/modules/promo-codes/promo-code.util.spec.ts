import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import {
  assertPromoCodeFormat,
  assertPromoConfig,
  computePromoDiscount,
  derivePromoState,
  normalizePromoCode,
  resolveEligibleSubtotal,
} from './promo-code.util';

const base = {
  code: 'WELCOME10',
  discountType: 'percentage' as const,
  discountValue: 10,
  maxDiscountAmount: null,
  appliesTo: 'all' as const,
  productIds: [] as string[],
  startsAt: '2026-01-01T00:00:00Z',
  endsAt: '2026-02-01T00:00:00Z',
  isEnabled: true,
  usedCount: 0,
  maxUses: null,
};

const at = (iso: string) => new Date(iso);

describe('promo-code.util', () => {
  describe('normalizePromoCode / assertPromoCodeFormat', () => {
    it('trims and upper-cases', () => {
      expect(normalizePromoCode('  welcome10 ')).toBe('WELCOME10');
    });

    it.each(['AB', 'A'.repeat(33), '-ABC', 'ABC DEF', ''])('rejects %p', (code) => {
      expect(() => assertPromoCodeFormat(code)).toThrow(AppException);
    });

    it('accepts 3..32 upper-case letters/digits/underscore/hyphen', () => {
      expect(() => assertPromoCodeFormat('ABC')).not.toThrow();
      expect(() => assertPromoCodeFormat('A1_B-2')).not.toThrow();
      expect(() => assertPromoCodeFormat('A'.repeat(32))).not.toThrow();
    });
  });

  describe('assertPromoConfig', () => {
    it('accepts a valid percentage rule', () => {
      expect(() => assertPromoConfig(base)).not.toThrow();
    });

    it('rejects percentage out of range', () => {
      expect(() => assertPromoConfig({ ...base, discountValue: 0 })).toThrow(AppException);
      expect(() => assertPromoConfig({ ...base, discountValue: 101 })).toThrow(AppException);
      expect(() => assertPromoConfig({ ...base, discountValue: 10.5 })).toThrow(AppException);
    });

    it('allows a cap only for percentage codes', () => {
      expect(() => assertPromoConfig({ ...base, maxDiscountAmount: 1000 })).not.toThrow();
      expect(() =>
        assertPromoConfig({ ...base, discountType: 'fixed', discountValue: 500, maxDiscountAmount: 1000 }),
      ).toThrow(AppException);
    });

    it('rejects non-integer / sub-1 fixed discounts', () => {
      expect(() => assertPromoConfig({ ...base, discountType: 'fixed', discountValue: 0 })).toThrow(
        AppException,
      );
      expect(() => assertPromoConfig({ ...base, discountType: 'fixed', discountValue: 1.5 })).toThrow(
        AppException,
      );
    });

    it('rejects maxUses below 1', () => {
      expect(() => assertPromoConfig({ ...base, maxUses: 0 })).toThrow(AppException);
    });

    it('requires end after start', () => {
      try {
        assertPromoConfig({ ...base, startsAt: '2026-02-01T00:00:00Z', endsAt: '2026-01-01T00:00:00Z' });
        fail('expected throw');
      } catch (err) {
        expect((err as AppException).errorCode).toBe(AppErrorCode.PROMO_CODE_PERIOD_INVALID);
      }
    });

    it('rejects an offset-less instant', () => {
      try {
        assertPromoConfig({ ...base, startsAt: '2026-01-01T00:00' });
        fail('expected throw');
      } catch (err) {
        expect((err as AppException).errorCode).toBe(AppErrorCode.PROMO_CODE_PERIOD_INVALID);
      }
    });
  });

  describe('derivePromoState', () => {
    it('follows disabled > scheduled > expired > exhausted > active precedence', () => {
      expect(derivePromoState({ ...base, isEnabled: false }, at('2026-01-15T00:00:00Z'))).toBe('disabled');
      expect(derivePromoState(base, at('2025-12-31T00:00:00Z'))).toBe('scheduled');
      expect(derivePromoState(base, at('2026-02-01T00:00:00Z'))).toBe('expired');
      expect(derivePromoState({ ...base, maxUses: 2, usedCount: 2 }, at('2026-01-15T00:00:00Z'))).toBe(
        'exhausted',
      );
      expect(derivePromoState(base, at('2026-01-15T00:00:00Z'))).toBe('active');
    });
  });

  describe('resolveEligibleSubtotal', () => {
    const lines = [
      { productId: 'p1', lineTotal: 1000 },
      { productId: 'p2', lineTotal: 2000 },
    ];
    const bundles = [
      { lineTotal: 5000, productIds: ['p1', 'p2'] },
      { lineTotal: 7000, productIds: ['p1', 'p3'] },
    ];

    it('sums everything for appliesTo=all', () => {
      expect(resolveEligibleSubtotal({ appliesTo: 'all', productIds: [] }, lines, bundles)).toBe(15000);
    });

    it('filters normal lines and only whole-eligible bundles', () => {
      expect(
        resolveEligibleSubtotal({ appliesTo: 'products', productIds: ['p1', 'p2'] }, lines, bundles),
      ).toBe(3000 + 5000);
    });

    it('an ineligible component makes the whole bundle contribute 0', () => {
      expect(
        resolveEligibleSubtotal({ appliesTo: 'products', productIds: ['p1'] }, lines, bundles),
      ).toBe(1000);
    });
  });

  describe('computePromoDiscount', () => {
    it('floors percentage discount', () => {
      expect(computePromoDiscount({ ...base, discountValue: 10 }, 1505)).toBe(150);
    });

    it('applies the percentage cap', () => {
      expect(computePromoDiscount({ ...base, discountValue: 10, maxDiscountAmount: 1000 }, 50000)).toBe(
        1000,
      );
    });

    it('caps fixed discount at the eligible subtotal', () => {
      expect(computePromoDiscount({ ...base, discountType: 'fixed', discountValue: 5000 }, 3000)).toBe(
        3000,
      );
    });

    it('returns 0 for a non-positive subtotal', () => {
      expect(computePromoDiscount({ ...base, discountType: 'fixed', discountValue: 5000 }, 0)).toBe(0);
    });
  });
});
