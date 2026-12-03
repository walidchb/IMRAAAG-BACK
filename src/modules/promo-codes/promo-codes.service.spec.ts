import { Types } from 'mongoose';
import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { PromoCodesService } from './promo-codes.service';

const storeA = new Types.ObjectId();
const storeB = new Types.ObjectId();

const query = (result: unknown) => {
  const q: any = {};
  for (const m of ['sort', 'skip', 'limit', 'select', 'lean']) {
    q[m] = jest.fn().mockReturnValue(q);
  }
  q.exec = jest.fn().mockResolvedValue(result);
  return q;
};

const promoDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  storeId: storeA,
  code: 'SAVE10',
  codeNormalized: 'SAVE10',
  description: null,
  discountType: 'percentage',
  discountValue: 10,
  maxDiscountAmount: null,
  appliesTo: 'all',
  productIds: [],
  startsAt: new Date('2026-01-01T00:00:00Z'),
  endsAt: new Date('2026-02-01T00:00:00Z'),
  isEnabled: true,
  maxUses: null,
  usedCount: 3,
  isDeleted: false,
  ...overrides,
});

function build(overrides: {
  promo?: any;
  product?: any;
} = {}) {
  const promo: any = {
    findOne: jest.fn(() => query(null)),
    create: jest.fn(),
    findOneAndUpdate: jest.fn(() => query(null)),
    updateOne: jest.fn(() => query({ modifiedCount: 1 })),
    find: jest.fn(() => query([])),
    countDocuments: jest.fn(() => query(0)),
    ...overrides.promo,
  };
  const product: any = { find: jest.fn(() => query([])), ...overrides.product };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new PromoCodesService(promo, product, audit as any);
  return { service, promo, product, audit };
}

describe('PromoCodesService tenancy + guards', () => {
  it('scopes findOne by store and returns NOT_FOUND for a foreign/missing code', async () => {
    const { service, promo } = build();
    await expect(
      service.findOne(storeA, new Types.ObjectId().toHexString()),
    ).rejects.toMatchObject({ errorCode: AppErrorCode.PROMO_CODE_NOT_FOUND });
    expect(promo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: storeA, isDeleted: false }),
    );
  });

  it('rejects an invalid id before querying', async () => {
    const { service, promo } = build();
    await expect(service.findOne(storeA, 'not-an-id')).rejects.toBeInstanceOf(AppException);
    expect(promo.findOne).not.toHaveBeenCalled();
  });

  it('maps a unique-index violation to PROMO_CODE_DUPLICATE', async () => {
    const { service } = build({
      promo: {
        create: jest.fn().mockRejectedValue({ code: 11000 }),
      },
    });
    await expect(
      service.create(storeA, {
        code: 'SAVE10',
        discountType: 'percentage',
        discountValue: 10,
        appliesTo: 'all',
        startsAt: '2026-01-01T00:00:00Z',
        endsAt: '2026-02-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ errorCode: AppErrorCode.PROMO_CODE_DUPLICATE });
  });

  it('rejects a product from another store / archived (fewer found than requested)', async () => {
    const { service } = build({
      product: { find: jest.fn(() => query([{ _id: new Types.ObjectId() }])) },
    });
    await expect(
      service.create(storeA, {
        code: 'SAVE10',
        discountType: 'fixed',
        discountValue: 500,
        appliesTo: 'products',
        productIds: [new Types.ObjectId().toHexString(), new Types.ObjectId().toHexString()],
        startsAt: '2026-01-01T00:00:00Z',
        endsAt: '2026-02-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ errorCode: AppErrorCode.PROMO_CODE_PRODUCT_INVALID });
  });

  it('rejects maxUses below the already-consumed count', async () => {
    const existing = promoDoc({ usedCount: 3 });
    const { service } = build({ promo: { findOne: jest.fn(() => query(existing)) } });
    await expect(
      service.update(storeA, String(existing._id), { maxUses: 2 }),
    ).rejects.toMatchObject({
      errorCode: AppErrorCode.PROMO_CODE_USAGE_LIMIT_BELOW_USED,
    });
  });

  it('soft-deletes only the session store row', async () => {
    const existing = promoDoc();
    const { service, promo } = build({ promo: { findOne: jest.fn(() => query(existing)) } });
    const result = await service.remove(storeA, String(existing._id), String(new Types.ObjectId()));
    expect(result).toEqual({ id: String(existing._id), deleted: true });
    expect(promo.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: existing._id, storeId: storeA }),
      { $set: expect.objectContaining({ isDeleted: true }) },
    );
    expect(storeB.toString()).not.toBe(storeA.toString());
  });
});

describe('PromoCodesService checkout engine', () => {
  const now = new Date('2026-01-15T00:00:00Z');
  const lines = [{ productId: 'p1', lineTotal: 1000 }];

  it('preview returns applied + discount for a usable code', async () => {
    const promo = promoDoc({ appliesTo: 'all', usedCount: 0 });
    const { service } = build({ promo: { findOne: jest.fn(() => query(promo)) } });
    const preview = await service.preview({
      storeId: storeA,
      code: ' save10 ',
      lines,
      bundles: [],
      now,
    });
    expect(preview).toMatchObject({
      applied: true,
      code: 'SAVE10',
      discountType: 'percentage',
      discountValue: 10,
      eligibleSubtotal: 1000,
      discount: 100,
    });
  });

  it('preview is non-throwing and reports the reason', async () => {
    const promo = promoDoc({ isEnabled: false, usedCount: 0 });
    const { service } = build({ promo: { findOne: jest.fn(() => query(promo)) } });
    const preview = await service.preview({
      storeId: storeA,
      code: 'SAVE10',
      lines,
      bundles: [],
      now,
    });
    expect(preview).toEqual({
      applied: false,
      code: 'SAVE10',
      eligibleSubtotal: 0,
      discount: 0,
      errorCode: AppErrorCode.PROMO_CODE_DISABLED,
    });
  });

  it('resolveForOrder returns an immutable consumed snapshot', async () => {
    const promo = promoDoc({ appliesTo: 'all', usedCount: 0, maxUses: 5 });
    const { service } = build({ promo: { findOne: jest.fn(() => query(promo)) } });
    const resolved = await service.resolveForOrder({
      storeId: storeA,
      code: 'SAVE10',
      lines,
      bundles: [],
      now,
    });
    expect(resolved.discount).toBe(100);
    expect(resolved.snapshot).toMatchObject({
      promoCodeId: promo._id,
      code: 'SAVE10',
      eligibleSubtotal: 1000,
      discountAmount: 100,
      usageState: 'consumed',
      appliedAt: now,
      releasedAt: null,
    });
  });

  it('rejects a code whose product scope has no eligible items', async () => {
    const promo = promoDoc({ appliesTo: 'products', productIds: [new Types.ObjectId()], usedCount: 0 });
    const { service } = build({ promo: { findOne: jest.fn(() => query(promo)) } });
    await expect(
      service.resolveForOrder({ storeId: storeA, code: 'SAVE10', lines, bundles: [], now }),
    ).rejects.toMatchObject({ errorCode: AppErrorCode.PROMO_CODE_NO_ELIGIBLE_ITEMS });
  });

  it('claimUsage is a conditional atomic increment and throws when it loses', async () => {
    const { service, promo } = build({
      promo: { findOneAndUpdate: jest.fn(() => query(null)) },
    });
    await expect(
      service.claimUsage(new Types.ObjectId(), new Date('2026-01-15T00:00:00Z')),
    ).rejects.toMatchObject({ errorCode: AppErrorCode.PROMO_CODE_USAGE_LIMIT_REACHED });
    expect(promo.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        isDeleted: false,
        isEnabled: true,
        $expr: expect.any(Object),
      }),
      { $inc: { usedCount: 1 } },
      { new: true, session: undefined },
    );
  });

  it('releaseUsage only decrements above zero', async () => {
    const { service, promo } = build();
    await service.releaseUsage(new Types.ObjectId());
    expect(promo.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ usedCount: { $gt: 0 } }),
      { $inc: { usedCount: -1 } },
      { session: undefined },
    );
  });
});
