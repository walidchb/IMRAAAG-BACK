import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { AuditAction } from '../../common/constants/audit-action.enum';
import { ResourceType } from '../../common/constants/resource-type.enum';
import { NOT_ARCHIVED_PRODUCT_FILTER } from '../../common/constants/product.const';
import { parsePromoInstant } from '../../common/pricing/promo';
import { AuditService } from '../audit/audit.service';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import { CreatePromoCodeDto } from './dto/create-promo-code.dto';
import { QueryPromoCodeDto } from './dto/query-promo-code.dto';
import { UpdatePromoCodeDto } from './dto/update-promo-code.dto';
import { PromoCode, PromoCodeDocument } from './schemas/promo-code.schema';
import {
  assertPromoCodeFormat,
  assertPromoConfig,
  computePromoDiscount,
  derivePromoState,
  normalizePromoCode,
  PromoBundleLine,
  PromoCommercialLine,
  PromoState,
  resolveEligibleSubtotal,
} from './promo-code.util';

const DUPLICATE_KEY = 11000;

export interface PromoCodeRow {
  _id: string;
  code: string;
  description: string | null;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxDiscountAmount: number | null;
  appliesTo: 'all' | 'products';
  productIds: string[];
  productCount: number;
  startsAt: Date;
  endsAt: Date;
  isEnabled: boolean;
  maxUses: number | null;
  usedCount: number;
  effectiveStatus: PromoState;
  inUse: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PromoCodeSummary {
  total: number;
  active: number;
  scheduled: number;
  expired: number;
  disabled: number;
  exhausted: number;
}

export interface PromoCodeListResult {
  data: PromoCodeRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: PromoCodeSummary;
}

/** Non-throwing quote shape returned to a storefront preview (§8.5). */
export interface PromoPreview {
  applied: boolean;
  code: string;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  maxDiscountAmount?: number | null;
  eligibleSubtotal: number;
  discount: number;
  errorCode?: string;
}

/** Immutable evidence persisted on the order (§4.2). */
export interface PromoOrderSnapshot {
  promoCodeId: Types.ObjectId;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxDiscountAmount: number | null;
  appliesTo: 'all' | 'products';
  productIds: string[];
  eligibleSubtotal: number;
  discountAmount: number;
  usageState: 'consumed' | 'released';
  appliedAt: Date;
  releasedAt: Date | null;
}

export interface PromoResolvedOrder extends PromoPreview {
  applied: true;
  snapshot: PromoOrderSnapshot;
}

export interface PromoEvaluationInput {
  storeId: string | Types.ObjectId;
  code: string;
  lines: PromoCommercialLine[];
  bundles: PromoBundleLine[];
  now?: Date;
}

function escapeRegex(value: string): string {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Filter instant: accepts a full ISO instant or a `YYYY-MM-DD` date (list filters only). */
function parseFilterInstant(value: string): Date {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppException(AppErrorCode.PROMO_CODE_PERIOD_INVALID, {
      reason: 'invalid_instant',
    });
  }
  return parsed;
}

/**
 * Vendor-facing promo-code management (PROMO-CODES-IMPLEMENTATION-PLAN.md §5.3).
 *
 * Every method is scoped by a `storeId` the controller resolves from the session. The checkout
 * helpers (`preview`/`resolveForOrder`/`claimUsage`/`releaseUsage`) live in this service too so
 * a single implementation owns matching, eligibility and usage.
 */
@Injectable()
export class PromoCodesService {
  private readonly logger = new Logger(PromoCodesService.name);

  constructor(
    @InjectModel(PromoCode.name) private promoModel: Model<PromoCodeDocument>,
    @InjectModel(Product.name) private productModel: Model<ProductDocument>,
    private readonly auditService: AuditService,
  ) {}

  /** Parses a boundary and maps every period failure to the promo-code error code. */
  private parseBoundary(value: string | Date): Date {
    try {
      return parsePromoInstant(value) as Date;
    } catch (err) {
      throw new AppException(AppErrorCode.PROMO_CODE_PERIOD_INVALID, {
        reason:
          err instanceof AppException ? (err.errorParams?.reason as string) : 'invalid_instant',
      });
    }
  }

  private toStoreId(storeId: string | Types.ObjectId): Types.ObjectId {    if (storeId instanceof Types.ObjectId) return storeId;
    if (!Types.ObjectId.isValid(storeId)) {
      throw new AppException(AppErrorCode.STORE_NOT_FOUND, { storeId });
    }
    return new Types.ObjectId(storeId);
  }

  private toRow(raw: any, now: Date): PromoCodeRow {
    const doc = typeof raw?.toObject === 'function' ? raw.toObject() : raw;
    const productIds = (doc.productIds ?? []).map((id: any) => String(id));
    return {
      _id: String(doc._id),
      code: doc.code,
      description: doc.description ?? null,
      discountType: doc.discountType,
      discountValue: doc.discountValue,
      maxDiscountAmount: doc.maxDiscountAmount ?? null,
      appliesTo: doc.appliesTo,
      productIds,
      productCount: productIds.length,
      startsAt: doc.startsAt,
      endsAt: doc.endsAt,
      isEnabled: doc.isEnabled,
      maxUses: doc.maxUses ?? null,
      usedCount: doc.usedCount ?? 0,
      effectiveStatus: derivePromoState(
        {
          isEnabled: doc.isEnabled,
          startsAt: doc.startsAt,
          endsAt: doc.endsAt,
          maxUses: doc.maxUses ?? null,
          usedCount: doc.usedCount ?? 0,
        },
        now,
      ),
      inUse: (doc.usedCount ?? 0) > 0,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private async findOwnedOrThrow(
    storeId: Types.ObjectId,
    id: string,
  ): Promise<PromoCodeDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(AppErrorCode.PROMO_CODE_NOT_FOUND, { id });
    }
    const promo = await this.promoModel
      .findOne({ _id: new Types.ObjectId(id), storeId, isDeleted: false })
      .exec();
    if (!promo) {
      throw new AppException(AppErrorCode.PROMO_CODE_NOT_FOUND, { id });
    }
    return promo;
  }

  /** Validates and normalizes the product scope; throws for foreign/archived/empty sets. */
  private async resolveProductScope(
    storeId: Types.ObjectId,
    appliesTo: 'all' | 'products',
    rawIds: string[] | undefined,
  ): Promise<Types.ObjectId[]> {
    if (appliesTo === 'all') return [];

    const unique = [...new Set((rawIds ?? []).map(String))];
    if (unique.length === 0) {
      throw new AppException(AppErrorCode.PROMO_CODE_PRODUCT_INVALID, {
        reason: 'empty_scope',
      });
    }
    if (!unique.every((id) => Types.ObjectId.isValid(id))) {
      throw new AppException(AppErrorCode.PROMO_CODE_PRODUCT_INVALID, {
        reason: 'invalid_id',
      });
    }
    const ids = unique.map((id) => new Types.ObjectId(id));
    const found = await this.productModel
      .find({ _id: { $in: ids }, storeId, ...NOT_ARCHIVED_PRODUCT_FILTER })
      .select('_id')
      .lean()
      .exec();
    if (found.length !== ids.length) {
      const foundSet = new Set(found.map((p: any) => String(p._id)));
      throw new AppException(AppErrorCode.PROMO_CODE_PRODUCT_INVALID, {
        productIds: unique.filter((id) => !foundSet.has(id)),
      });
    }
    return ids;
  }

  private assertEffectiveConfig(rule: {
    discountType: 'percentage' | 'fixed';
    discountValue: number;
    maxDiscountAmount?: number | null;
    appliesTo: 'all' | 'products';
    productIds: string[];
    startsAt: Date;
    endsAt: Date;
    isEnabled: boolean;
    maxUses?: number | null;
  }): void {
    assertPromoConfig({
      discountType: rule.discountType,
      discountValue: rule.discountValue,
      maxDiscountAmount: rule.maxDiscountAmount ?? null,
      appliesTo: rule.appliesTo,
      productIds: rule.productIds,
      startsAt: rule.startsAt,
      endsAt: rule.endsAt,
      isEnabled: rule.isEnabled,
      maxUses: rule.maxUses ?? null,
    });
  }

  private statusPredicate(status: PromoState, now: Date): Record<string, any> {
    switch (status) {
      case 'disabled':
        return { isEnabled: false };
      case 'scheduled':
        return { isEnabled: true, startsAt: { $gt: now } };
      case 'expired':
        return { isEnabled: true, startsAt: { $lte: now }, endsAt: { $lte: now } };
      case 'exhausted':
        return {
          isEnabled: true,
          startsAt: { $lte: now },
          endsAt: { $gt: now },
          maxUses: { $ne: null },
          $expr: { $gte: ['$usedCount', '$maxUses'] },
        };
      case 'active':
      default:
        return {
          isEnabled: true,
          startsAt: { $lte: now },
          endsAt: { $gt: now },
          $expr: {
            $or: [
              { $eq: [{ $ifNull: ['$maxUses', null] }, null] },
              { $lt: ['$usedCount', '$maxUses'] },
            ],
          },
        };
    }
  }

  private sortSpec(sort?: string): Record<string, 1 | -1> {
    switch (sort) {
      case 'oldest':
        return { createdAt: 1, _id: 1 };
      case 'code':
        return { code: 1, _id: 1 };
      case 'startsAt':
        return { startsAt: -1, _id: -1 };
      case 'endsAt':
        return { endsAt: 1, _id: 1 };
      case 'usedCount':
        return { usedCount: -1, _id: -1 };
      case 'newest':
      default:
        return { createdAt: -1, _id: -1 };
    }
  }

  async list(
    storeId: string | Types.ObjectId,
    query: QueryPromoCodeDto,
    now: Date = new Date(),
  ): Promise<PromoCodeListResult> {
    const store = this.toStoreId(storeId);
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));

    const filter: Record<string, any> = { storeId: store, isDeleted: false };
    if (query.discountType) filter.discountType = query.discountType;
    if (query.search?.trim()) {
      const regex = { $regex: escapeRegex(query.search.trim()), $options: 'i' };
      filter.$or = [{ code: regex }, { description: regex }];
    }
    if (query.validFrom) filter.endsAt = { ...(filter.endsAt ?? {}), $gt: parseFilterInstant(query.validFrom) };
    if (query.validTo) filter.startsAt = { ...(filter.startsAt ?? {}), $lt: parseFilterInstant(query.validTo) };
    if (query.status) Object.assign(filter, this.statusPredicate(query.status, now));

    const [rows, total, summaryRows] = await Promise.all([
      this.promoModel
        .find(filter)
        .sort(this.sortSpec(query.sort))
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.promoModel.countDocuments(filter).exec(),
      this.promoModel
        .find({ storeId: store, isDeleted: false })
        .select('isEnabled startsAt endsAt maxUses usedCount')
        .lean()
        .exec(),
    ]);

    const summary: PromoCodeSummary = {
      total: summaryRows.length,
      active: 0,
      scheduled: 0,
      expired: 0,
      disabled: 0,
      exhausted: 0,
    };
    for (const row of summaryRows as any[]) {
      const state = derivePromoState(
        {
          isEnabled: row.isEnabled,
          startsAt: row.startsAt,
          endsAt: row.endsAt,
          maxUses: row.maxUses ?? null,
          usedCount: row.usedCount ?? 0,
        },
        now,
      );
      summary[state] += 1;
    }

    return {
      data: rows.map((row) => this.toRow(row, now)),
      total,
      page,
      limit,
      totalPages: total > 0 ? Math.ceil(total / limit) : 0,
      summary,
    };
  }

  async findOne(
    storeId: string | Types.ObjectId,
    id: string,
    now: Date = new Date(),
  ): Promise<PromoCodeRow> {
    const promo = await this.findOwnedOrThrow(this.toStoreId(storeId), id);
    return this.toRow(promo, now);
  }

  async create(
    storeId: string | Types.ObjectId,
    dto: CreatePromoCodeDto,
    actorId?: string,
  ): Promise<PromoCodeRow> {
    const store = this.toStoreId(storeId);
    const code = normalizePromoCode(dto.code);
    assertPromoCodeFormat(code);

    const startsAt = this.parseBoundary(dto.startsAt);
    const endsAt = this.parseBoundary(dto.endsAt);
    const maxDiscountAmount = dto.maxDiscountAmount ?? null;
    const maxUses = dto.maxUses ?? null;
    const isEnabled = dto.isEnabled ?? true;

    this.assertEffectiveConfig({
      discountType: dto.discountType,
      discountValue: dto.discountValue,
      maxDiscountAmount,
      appliesTo: dto.appliesTo,
      productIds: dto.productIds ?? [],
      startsAt,
      endsAt,
      isEnabled,
      maxUses,
    });

    const productIds = await this.resolveProductScope(
      store,
      dto.appliesTo,
      dto.productIds,
    );

    let created: PromoCodeDocument;
    try {
      created = await this.promoModel.create({
        storeId: store,
        code,
        codeNormalized: code,
        description: dto.description?.trim() || null,
        discountType: dto.discountType,
        discountValue: dto.discountValue,
        maxDiscountAmount,
        appliesTo: dto.appliesTo,
        productIds,
        startsAt,
        endsAt,
        isEnabled,
        maxUses,
        usedCount: 0,
        createdBy: actorId ?? null,
        updatedBy: actorId ?? null,
        isDeleted: false,
      });
    } catch (err: any) {
      if (err?.code === DUPLICATE_KEY) {
        throw new AppException(AppErrorCode.PROMO_CODE_DUPLICATE, { code });
      }
      throw err;
    }

    await this.auditService.record({
      action: AuditAction.PROMO_CODE_CREATE,
      actorId: actorId ?? null,
      storeId: String(store),
      resourceType: ResourceType.PROMO_CODE,
      resourceId: String(created._id),
      details: { code, discountType: dto.discountType, appliesTo: dto.appliesTo },
    });

    return this.toRow(created, new Date());
  }

  async update(
    storeId: string | Types.ObjectId,
    id: string,
    dto: UpdatePromoCodeDto,
    actorId?: string,
  ): Promise<PromoCodeRow> {
    const store = this.toStoreId(storeId);
    const existing = await this.findOwnedOrThrow(store, id);

    const code =
      dto.code !== undefined ? normalizePromoCode(dto.code) : existing.code;
    assertPromoCodeFormat(code);

    const discountType = dto.discountType ?? existing.discountType;
    const discountValue = dto.discountValue ?? existing.discountValue;
    const maxDiscountAmount =
      dto.maxDiscountAmount === null
        ? null
        : dto.maxDiscountAmount !== undefined
          ? dto.maxDiscountAmount
          : (existing.maxDiscountAmount ?? null);
    const appliesTo = dto.appliesTo ?? existing.appliesTo;
    const productIdsInput =
      dto.productIds !== undefined
        ? dto.productIds
        : (existing.productIds ?? []).map((productId) => String(productId));
    const startsAt =
      dto.startsAt !== undefined
        ? this.parseBoundary(dto.startsAt)
        : (existing.startsAt as Date);
    const endsAt =
      dto.endsAt !== undefined
        ? this.parseBoundary(dto.endsAt)
        : (existing.endsAt as Date);
    const isEnabled = dto.isEnabled ?? existing.isEnabled;
    const maxUses =
      dto.maxUses === null
        ? null
        : dto.maxUses !== undefined
          ? dto.maxUses
          : (existing.maxUses ?? null);

    this.assertEffectiveConfig({
      discountType,
      discountValue,
      maxDiscountAmount,
      appliesTo,
      productIds: productIdsInput,
      startsAt,
      endsAt,
      isEnabled,
      maxUses,
    });

    if (maxUses != null && maxUses < (existing.usedCount ?? 0)) {
      throw new AppException(AppErrorCode.PROMO_CODE_USAGE_LIMIT_BELOW_USED, {
        usedCount: existing.usedCount,
        maxUses,
      });
    }

    const productIds = await this.resolveProductScope(
      store,
      appliesTo,
      productIdsInput,
    );

    let updated: PromoCodeDocument | null;
    try {
      updated = await this.promoModel
        .findOneAndUpdate(
          { _id: existing._id, storeId: store, isDeleted: false },
          {
            $set: {
              code,
              codeNormalized: code,
              ...(dto.description !== undefined
                ? { description: dto.description?.trim() || null }
                : {}),
              discountType,
              discountValue,
              maxDiscountAmount,
              appliesTo,
              productIds,
              startsAt,
              endsAt,
              isEnabled,
              maxUses,
              updatedBy: actorId ?? null,
            },
          },
          { new: true },
        )
        .exec();
    } catch (err: any) {
      if (err?.code === DUPLICATE_KEY) {
        throw new AppException(AppErrorCode.PROMO_CODE_DUPLICATE, { code });
      }
      throw err;
    }
    if (!updated) {
      throw new AppException(AppErrorCode.PROMO_CODE_NOT_FOUND, { id });
    }

    await this.auditService.record({
      action: AuditAction.PROMO_CODE_UPDATE,
      actorId: actorId ?? null,
      storeId: String(store),
      resourceType: ResourceType.PROMO_CODE,
      resourceId: String(updated._id),
      details: { code, changes: Object.keys(dto) },
    });

    return this.toRow(updated, new Date());
  }

  /** Soft delete only: the row is retained so a cancellation can still release its use. */
  async remove(
    storeId: string | Types.ObjectId,
    id: string,
    actorId?: string,
  ): Promise<{ id: string; deleted: true }> {
    const store = this.toStoreId(storeId);
    const existing = await this.findOwnedOrThrow(store, id);
    const now = new Date();

    await this.promoModel
      .updateOne(
        { _id: existing._id, storeId: store, isDeleted: false },
        {
          $set: {
            isDeleted: true,
            deletedAt: now,
            deletedBy: actorId ?? null,
          },
        },
      )
      .exec();

    await this.auditService.record({
      action: AuditAction.PROMO_CODE_DELETE,
      actorId: actorId ?? null,
      storeId: String(store),
      resourceType: ResourceType.PROMO_CODE,
      resourceId: String(existing._id),
      details: { code: existing.code },
    });

    return { id: String(existing._id), deleted: true };
  }

  // ─── Checkout (called only by OrdersService) ──────────────────────────────

  private async loadUsableCode(
    storeId: Types.ObjectId,
    rawCode: string,
    now: Date,
  ): Promise<PromoCodeDocument> {
    const code = normalizePromoCode(rawCode);
    if (!code) {
      throw new AppException(AppErrorCode.PROMO_CODE_INVALID, { field: 'code' });
    }
    const promo = await this.promoModel
      .findOne({ storeId, codeNormalized: code, isDeleted: false })
      .exec();
    if (!promo) {
      throw new AppException(AppErrorCode.PROMO_CODE_NOT_FOUND, { code });
    }
    if (!promo.isEnabled) {
      throw new AppException(AppErrorCode.PROMO_CODE_DISABLED, { code });
    }
    if (now < new Date(promo.startsAt)) {
      throw new AppException(AppErrorCode.PROMO_CODE_NOT_STARTED, { code });
    }
    if (now >= new Date(promo.endsAt)) {
      throw new AppException(AppErrorCode.PROMO_CODE_EXPIRED, { code });
    }
    if (promo.maxUses != null && (promo.usedCount ?? 0) >= promo.maxUses) {
      throw new AppException(AppErrorCode.PROMO_CODE_USAGE_LIMIT_REACHED, { code });
    }
    return promo;
  }

  private evaluate(
    promo: PromoCodeDocument,
    lines: PromoCommercialLine[],
    bundles: PromoBundleLine[],
  ): { eligibleSubtotal: number; discount: number } {
    const eligibleSubtotal = resolveEligibleSubtotal(
      {
        appliesTo: promo.appliesTo,
        productIds: (promo.productIds ?? []).map((id) => String(id)),
      },
      lines,
      bundles,
    );
    if (eligibleSubtotal <= 0) {
      throw new AppException(AppErrorCode.PROMO_CODE_NO_ELIGIBLE_ITEMS, {
        code: promo.code,
      });
    }
    const discount = computePromoDiscount(
      {
        discountType: promo.discountType,
        discountValue: promo.discountValue,
        maxDiscountAmount: promo.maxDiscountAmount ?? null,
      },
      eligibleSubtotal,
    );
    return { eligibleSubtotal, discount };
  }

  /**
   * Non-throwing preview for the cart quote / storefront field. Invalid codes come back as
   * `applied:false` with an `errorCode`, so the page can render the reason without a 4xx.
   */
  async preview(input: PromoEvaluationInput): Promise<PromoPreview> {
    const now = input.now ?? new Date();
    const code = normalizePromoCode(input.code);
    try {
      const resolved = await this.resolveForOrder({ ...input, now });
      return {
        applied: true,
        code: resolved.code,
        discountType: resolved.discountType,
        discountValue: resolved.discountValue,
        maxDiscountAmount: resolved.maxDiscountAmount,
        eligibleSubtotal: resolved.eligibleSubtotal,
        discount: resolved.discount,
      };
    } catch (err) {
      if (err instanceof AppException) {
        return {
          applied: false,
          code,
          eligibleSubtotal: 0,
          discount: 0,
          errorCode: err.errorCode,
        };
      }
      throw err;
    }
  }

  /**
   * Authoritative resolution for order creation. Throws a `PROMO_CODE_*` error on any reason the
   * code cannot be used and returns the immutable snapshot to persist on the order.
   */
  async resolveForOrder(input: PromoEvaluationInput): Promise<PromoResolvedOrder> {
    const now = input.now ?? new Date();
    const store = this.toStoreId(input.storeId);
    const promo = await this.loadUsableCode(store, input.code, now);
    const { eligibleSubtotal, discount } = this.evaluate(promo, input.lines, input.bundles);

    return {
      applied: true,
      code: promo.code,
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      maxDiscountAmount: promo.maxDiscountAmount ?? null,
      eligibleSubtotal,
      discount,
      snapshot: {
        promoCodeId: promo._id as Types.ObjectId,
        code: promo.code,
        discountType: promo.discountType,
        discountValue: promo.discountValue,
        maxDiscountAmount: promo.maxDiscountAmount ?? null,
        appliesTo: promo.appliesTo,
        productIds: (promo.productIds ?? []).map((id) => String(id)),
        eligibleSubtotal,
        discountAmount: discount,
        usageState: 'consumed',
        appliedAt: now,
        releasedAt: null,
      },
    };
  }

  /**
   * Atomically consumes one use (TOCTOU-safe; mirror of `SubscriptionAccessService.reserveOrderSlot`).
   * Throws `PROMO_CODE_USAGE_LIMIT_REACHED` when the code is disabled/out of window/exhausted.
   */
  async claimUsage(
    promoId: string | Types.ObjectId,
    now: Date,
    session?: ClientSession,
  ): Promise<void> {
    const id = promoId instanceof Types.ObjectId ? promoId : new Types.ObjectId(promoId);
    const filter: Record<string, any> = {
      _id: id,
      isDeleted: false,
      isEnabled: true,
      startsAt: { $lte: now },
      endsAt: { $gt: now },
      $expr: {
        $or: [
          { $eq: [{ $ifNull: ['$maxUses', null] }, null] },
          { $lt: ['$usedCount', '$maxUses'] },
        ],
      },
    };
    const updated = await this.promoModel
      .findOneAndUpdate(filter, { $inc: { usedCount: 1 } }, { new: true, session })
      .exec();
    if (!updated) {
      throw new AppException(AppErrorCode.PROMO_CODE_USAGE_LIMIT_REACHED, { id: String(id) });
    }
  }

  /** Idempotent guarded decrement; never goes below 0. */
  async releaseUsage(
    promoId: string | Types.ObjectId,
    session?: ClientSession,
  ): Promise<void> {
    const id = promoId instanceof Types.ObjectId ? promoId : new Types.ObjectId(promoId);
    await this.promoModel
      .updateOne({ _id: id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session })
      .exec();
  }
}
