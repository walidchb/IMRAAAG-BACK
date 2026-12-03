import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { parsePromoInstant } from '../../common/pricing/promo';

/**
 * Pure promo-code engine (PROMO-CODES-IMPLEMENTATION-PLAN.md §5.1).
 *
 * No I/O, no Mongoose, no DI: every caller passes the `now` its request prices against, so a
 * quote and the order it produces can never disagree at a boundary. This is deliberately
 * separate from `common/pricing/promo.ts` (product/variant promo periods) — the two features
 * must never share stored fields or logic.
 */
export type PromoState = 'disabled' | 'scheduled' | 'expired' | 'exhausted' | 'active';

export interface PromoRule {
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxDiscountAmount?: number | null;
  appliesTo: 'all' | 'products';
  productIds: string[];
  startsAt: Date | string;
  endsAt: Date | string;
  isEnabled: boolean;
  usedCount: number;
  maxUses?: number | null;
}

export interface PromoCommercialLine {
  productId: string;
  lineTotal: number;
}

export interface PromoBundleLine {
  lineTotal: number;
  productIds: string[];
}

export function normalizePromoCode(raw: string): string {
  return String(raw ?? '').trim().toUpperCase();
}

export function assertPromoCodeFormat(code: string): void {
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
    throw new AppException(AppErrorCode.PROMO_CODE_INVALID, { field: 'code' });
  }
}

export function assertPromoConfig(rule: Omit<PromoRule, 'code' | 'usedCount'>): void {
  if (rule.discountType === 'percentage') {
    if (
      !Number.isInteger(rule.discountValue) ||
      rule.discountValue < 1 ||
      rule.discountValue > 100
    ) {
      throw new AppException(AppErrorCode.PROMO_CODE_DISCOUNT_INVALID);
    }
    if (
      rule.maxDiscountAmount != null &&
      (!Number.isInteger(rule.maxDiscountAmount) || rule.maxDiscountAmount < 1)
    ) {
      throw new AppException(AppErrorCode.PROMO_CODE_DISCOUNT_INVALID);
    }
  } else {
    if (!Number.isInteger(rule.discountValue) || rule.discountValue < 1) {
      throw new AppException(AppErrorCode.PROMO_CODE_DISCOUNT_INVALID);
    }
    if (rule.maxDiscountAmount != null) {
      throw new AppException(AppErrorCode.PROMO_CODE_DISCOUNT_INVALID, {
        field: 'maxDiscountAmount',
      });
    }
  }

  if (rule.maxUses != null && (!Number.isInteger(rule.maxUses) || rule.maxUses < 1)) {
    throw new AppException(AppErrorCode.PROMO_CODE_INVALID, { field: 'maxUses' });
  }

  let start: Date;
  let end: Date;
  try {
    start = parsePromoInstant(rule.startsAt) as Date;
    end = parsePromoInstant(rule.endsAt) as Date;
  } catch (err) {
    throw new AppException(AppErrorCode.PROMO_CODE_PERIOD_INVALID, {
      reason:
        err instanceof AppException ? (err.errorParams?.reason as string) : 'invalid_instant',
    });
  }
  if (!start || !end || end.getTime() <= start.getTime()) {
    throw new AppException(AppErrorCode.PROMO_CODE_PERIOD_INVALID, {
      reason: 'end_before_start',
    });
  }
}

export function derivePromoState(
  rule: Pick<PromoRule, 'isEnabled' | 'startsAt' | 'endsAt' | 'maxUses' | 'usedCount'>,
  now: Date,
): PromoState {
  if (!rule.isEnabled) return 'disabled';
  if (now < new Date(rule.startsAt)) return 'scheduled';
  if (now >= new Date(rule.endsAt)) return 'expired';
  if (rule.maxUses != null && rule.usedCount >= rule.maxUses) return 'exhausted';
  return 'active';
}

export function resolveEligibleSubtotal(
  rule: Pick<PromoRule, 'appliesTo' | 'productIds'>,
  lines: PromoCommercialLine[],
  bundles: PromoBundleLine[],
): number {
  if (rule.appliesTo === 'all') {
    return (
      lines.reduce((sum, line) => sum + line.lineTotal, 0) +
      bundles.reduce((sum, bundle) => sum + bundle.lineTotal, 0)
    );
  }
  const allowed = new Set(rule.productIds.map(String));
  const lineSum = lines.reduce(
    (sum, line) => sum + (allowed.has(String(line.productId)) ? line.lineTotal : 0),
    0,
  );
  // A Box is a single fixed-price commercial unit: it is eligible whole only when every one of
  // its component products is allowed. There is no partial-Box discount.
  const bundleSum = bundles.reduce(
    (sum, bundle) =>
      sum +
      (bundle.productIds.length > 0 &&
      bundle.productIds.every((id) => allowed.has(String(id)))
        ? bundle.lineTotal
        : 0),
    0,
  );
  return lineSum + bundleSum;
}

export function computePromoDiscount(
  rule: Pick<PromoRule, 'discountType' | 'discountValue' | 'maxDiscountAmount'>,
  eligibleSubtotal: number,
): number {
  if (eligibleSubtotal <= 0) return 0;
  let discount =
    rule.discountType === 'percentage'
      ? Math.floor((eligibleSubtotal * rule.discountValue) / 100)
      : rule.discountValue;
  if (rule.discountType === 'percentage' && rule.maxDiscountAmount != null) {
    discount = Math.min(discount, rule.maxDiscountAmount);
  }
  return Math.max(0, Math.min(discount, eligibleSubtotal));
}
