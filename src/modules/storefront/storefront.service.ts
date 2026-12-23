import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { StoresService } from '../stores/stores.service';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import { Category, CategoryDocument } from '../categories/schemas/category.schema';
import { Box, BoxDocument } from '../boxes/schemas/box.schema';
import {
  StorefrontConfig,
  StorefrontConfigDocument,
} from './schemas/storefront-config.schema';
import {
  createDefaultStorefrontConfig,
  STOREFRONT_SCHEMA_VERSION,
  StorefrontConfigPayload,
  StorefrontMode,
} from './storefront.constants';
import { validateStorefrontConfig } from './storefront-config.validator';

const DUPLICATE_KEY = 11000;

export interface StorefrontDesignerView {
  storeId: string;
  mode: StorefrontMode;
  draft: StorefrontConfigPayload;
  published: StorefrontConfigPayload | null;
  previousPublished: StorefrontConfigPayload | null;
  draftRevision: number;
  publishedRevision: number | null;
  draftUpdatedAt: string | null;
  publishedAt: string | null;
  savedAt: string | null;
  hasUnpublishedChanges: boolean;
}

export interface PublicStorefrontView {
  storeId: string;
  mode: StorefrontMode;
  published: StorefrontConfigPayload | null;
}

type ConflictReason = 'revision_mismatch' | 'concurrent_publish' | 'no_previous';

interface Reference {
  id: string;
  path: string;
}

function plainDocument<T = Record<string, any>>(doc: any): T {
  if (!doc) return doc;
  return typeof doc.toObject === 'function' ? doc.toObject() : doc;
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

@Injectable()
export class StorefrontService {
  private readonly logger = new Logger(StorefrontService.name);

  constructor(
    @InjectModel(StorefrontConfig.name)
    private readonly configModel: Model<StorefrontConfigDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(Box.name)
    private readonly boxModel: Model<BoxDocument>,
    private readonly storesService: StoresService,
  ) {}

  private toStoreId(storeId: string | Types.ObjectId): Types.ObjectId {
    if (storeId instanceof Types.ObjectId) return storeId;
    if (!Types.ObjectId.isValid(String(storeId))) {
      throw new AppException(AppErrorCode.STORE_NOT_FOUND, { storeId });
    }
    return new Types.ObjectId(String(storeId));
  }

  private invalidConfig(path: string, reason: string): never {
    throw new AppException(AppErrorCode.STOREFRONT_CONFIG_INVALID, { path, reason });
  }

  private conflict(reason: ConflictReason): never {
    throw new AppException(AppErrorCode.STOREFRONT_CONFIG_CONFLICT, { reason });
  }

  private isDuplicateKey(err: unknown): boolean {
    return (err as { code?: number } | null)?.code === DUPLICATE_KEY;
  }

  /**
   * Stored snapshots may predate per-locale text. Normalizing through the validator upgrades
   * legacy plain strings to localized objects for the designer without touching the stored row;
   * an already-invalid snapshot is returned raw so the seller can still see and repair it.
   */
  private normalizeStoredPayload(raw: unknown): StorefrontConfigPayload | null {
    if (raw == null) return null;
    try {
      return validateStorefrontConfig(raw);
    } catch {
      return raw as StorefrontConfigPayload;
    }
  }

  private buildView(row: Record<string, any> | null, storeId: string): StorefrontDesignerView {
    const draft: StorefrontConfigPayload =
      row?.draft != null
        ? (this.normalizeStoredPayload(row.draft) as StorefrontConfigPayload)
        : createDefaultStorefrontConfig();
    const draftRevision = typeof row?.draftRevision === 'number' ? row.draftRevision : 0;
    const publishedRevision =
      typeof row?.publishedRevision === 'number' ? row.publishedRevision : null;
    const published = this.normalizeStoredPayload(row?.published);
    const previousPublished = this.normalizeStoredPayload(row?.previousPublished);

    const hasUnpublishedChanges = row
      ? published != null
        ? draftRevision !== publishedRevision
        : row.draft != null && draftRevision > 0
      : false;

    const draftUpdatedAt = toIso(row?.draftUpdatedAt);

    return {
      storeId,
      mode: row?.mode === 'custom' ? 'custom' : 'default',
      draft,
      published,
      previousPublished,
      draftRevision,
      publishedRevision,
      draftUpdatedAt,
      publishedAt: toIso(row?.publishedAt),
      savedAt: draftUpdatedAt,
      hasUnpublishedChanges,
    };
  }

  private collectReferences(payload: StorefrontConfigPayload): {
    products: Reference[];
    categories: Reference[];
    boxes: Reference[];
  } {
    const products: Reference[] = [];
    const categories: Reference[] = [];
    const boxes: Reference[] = [];
    payload.sections.forEach((section, index) => {
      const base = `sections[${index}]`;
      if (section.type === 'categories') {
        section.categoryIds.forEach((id, i) => {
          categories.push({ id, path: `${base}.categoryIds[${i}]` });
        });
      } else if (section.type === 'productCollection') {
        if (section.source.kind === 'manual') {
          section.source.productIds.forEach((id, i) => {
            products.push({ id, path: `${base}.source.productIds[${i}]` });
          });
        } else if (section.source.kind === 'category') {
          categories.push({
            id: section.source.categoryId,
            path: `${base}.source.categoryId`,
          });
        }
      } else if (section.type === 'promoBanner') {
        if (section.boxId) {
          boxes.push({ id: section.boxId, path: `${base}.boxId` });
        } else {
          products.push({ id: section.productId, path: `${base}.productId` });
        }
      }
    });
    return { products, categories, boxes };
  }

  private uniqueObjectIds(refs: Reference[]): Types.ObjectId[] {
    const seen = new Set<string>();
    const ids: Types.ObjectId[] = [];
    for (const ref of refs) {
      const key = ref.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      ids.push(new Types.ObjectId(ref.id));
    }
    return ids;
  }

  private firstMissingRef(refs: Reference[], foundIds: Set<string>): Reference | undefined {
    return refs.find((ref) => !foundIds.has(ref.id.toLowerCase()));
  }

  /**
   * Referential ownership check. Products and categories referenced by the configuration must
   * exist in the session store; save allows unpublished/draft selections, publish rejects
   * deleted/foreign references. Never mutates or silently drops the stored config.
   */
  private async assertReferencesInStore(
    storeId: Types.ObjectId,
    payload: StorefrontConfigPayload,
  ): Promise<void> {
    const { products, categories, boxes } = this.collectReferences(payload);

    if (products.length > 0) {
      const productObjectIds = this.uniqueObjectIds(products);
      const found = await this.productModel
        .find({ _id: { $in: productObjectIds }, storeId })
        .select('_id')
        .lean()
        .exec();
      const foundIds = new Set(
        (found ?? []).map((doc: any) => String(doc?._id ?? '').toLowerCase()).filter(Boolean),
      );
      const missing = this.firstMissingRef(products, foundIds);
      if (missing) this.invalidConfig(missing.path, 'product_not_in_store');
    }

    if (categories.length > 0) {
      const categoryObjectIds = this.uniqueObjectIds(categories);
      const found = await this.categoryModel
        .find({ _id: { $in: categoryObjectIds }, storeId, isDeleted: false })
        .select('_id')
        .lean()
        .exec();
      const foundIds = new Set(
        (found ?? []).map((doc: any) => String(doc?._id ?? '').toLowerCase()).filter(Boolean),
      );
      const missing = this.firstMissingRef(categories, foundIds);
      if (missing) this.invalidConfig(missing.path, 'category_not_in_store');
    }

    if (boxes.length > 0) {
      const boxObjectIds = this.uniqueObjectIds(boxes);
      const found = await this.boxModel
        .find({ _id: { $in: boxObjectIds }, storeId })
        .select('_id')
        .lean()
        .exec();
      const foundIds = new Set(
        (found ?? []).map((doc: any) => String(doc?._id ?? '').toLowerCase()).filter(Boolean),
      );
      const missing = this.firstMissingRef(boxes, foundIds);
      if (missing) this.invalidConfig(missing.path, 'box_not_in_store');
    }
  }

  async getMine(storeId: string | Types.ObjectId): Promise<StorefrontDesignerView> {
    const oid = this.toStoreId(storeId);
    const row = await this.configModel
      .findOne({ storeId: oid })
      .lean()
      .exec();
    return this.buildView(row as Record<string, any> | null, String(oid));
  }

  async saveDraft(
    storeId: string | Types.ObjectId,
    actor: string,
    config: unknown,
    expectedRevision: number,
  ): Promise<StorefrontDesignerView> {
    const oid = this.toStoreId(storeId);
    const payload = validateStorefrontConfig(config);
    await this.assertReferencesInStore(oid, payload);

    const now = new Date();
    const setFields = {
      draft: payload,
      draftUpdatedAt: now,
      draftUpdatedBy: actor,
    };

    const existing = await this.configModel
      .findOne({ storeId: oid })
      .select('_id draftRevision')
      .lean()
      .exec();

    if (!existing) {
      if (expectedRevision !== 0) this.conflict('revision_mismatch');
      try {
        const created = await this.configModel.create({
          storeId: oid,
          mode: 'default',
          draft: payload,
          published: null,
          previousPublished: null,
          draftRevision: 1,
          publishedRevision: null,
          draftUpdatedAt: now,
          draftUpdatedBy: actor,
        });
        return this.buildView(plainDocument(created), String(oid));
      } catch (err) {
        if (this.isDuplicateKey(err)) this.conflict('revision_mismatch');
        throw err;
      }
    }

    const updated = await this.configModel
      .findOneAndUpdate(
        { storeId: oid, draftRevision: expectedRevision },
        { $set: setFields, $inc: { draftRevision: 1 } },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) this.conflict('revision_mismatch');
    return this.buildView(updated as Record<string, any>, String(oid));
  }

  async publish(
    storeId: string | Types.ObjectId,
    actor: string,
    expectedDraftRevision: number,
  ): Promise<StorefrontDesignerView> {
    const oid = this.toStoreId(storeId);
    const row = await this.configModel
      .findOne({ storeId: oid })
      .lean()
      .exec();
    if (!row || (row as any).draft == null) {
      this.invalidConfig('', 'draft_missing');
    }

    let payload: StorefrontConfigPayload;
    try {
      payload = validateStorefrontConfig((row as any).draft);
    } catch (err) {
      if (err instanceof AppException) throw err;
      this.invalidConfig('', 'invalid_draft');
    }
    await this.assertReferencesInStore(oid, payload);

    const now = new Date();
    const updated = await this.configModel
      .findOneAndUpdate(
        { storeId: oid, draftRevision: expectedDraftRevision },
        [
          {
            $set: {
              previousPublished: {
                $cond: [
                  { $ne: [{ $ifNull: ['$published', null] }, null] },
                  '$published',
                  '$previousPublished',
                ],
              },
              published: payload,
              publishedRevision: '$draftRevision',
              publishedAt: now,
              publishedBy: actor,
              updatedAt: now,
            },
          },
        ],
        // Mongoose 9 requires the explicit opt-in when the update is an aggregation pipeline.
        { new: true, updatePipeline: true },
      )
      .lean()
      .exec();
    if (!updated) this.conflict('concurrent_publish');
    return this.buildView(updated as Record<string, any>, String(oid));
  }

  async setMode(
    storeId: string | Types.ObjectId,
    mode: StorefrontMode,
    expectedRevision?: number,
  ): Promise<StorefrontDesignerView> {
    const oid = this.toStoreId(storeId);
    const existing = await this.configModel
      .findOne({ storeId: oid })
      .lean()
      .exec();

    if (!existing) {
      if (expectedRevision !== undefined && expectedRevision !== 0) {
        this.conflict('revision_mismatch');
      }
      if (mode === 'default') {
        return this.buildView(null, String(oid));
      }
      try {
        const created = await this.configModel.create({
          storeId: oid,
          mode: 'custom',
          draft: null,
          published: null,
          previousPublished: null,
          draftRevision: 0,
          publishedRevision: null,
        });
        return this.buildView(plainDocument(created), String(oid));
      } catch (err) {
        if (this.isDuplicateKey(err)) this.conflict('revision_mismatch');
        throw err;
      }
    }

    const filter: Record<string, unknown> = { storeId: oid };
    if (expectedRevision !== undefined) filter.draftRevision = expectedRevision;

    const updated = await this.configModel
      .findOneAndUpdate(filter, { $set: { mode } }, { new: true })
      .lean()
      .exec();
    if (!updated) this.conflict('revision_mismatch');
    return this.buildView(updated as Record<string, any>, String(oid));
  }

  async restorePrevious(
    storeId: string | Types.ObjectId,
    actor: string,
    expectedRevision: number,
  ): Promise<StorefrontDesignerView> {
    const oid = this.toStoreId(storeId);
    const row = await this.configModel
      .findOne({ storeId: oid })
      .lean()
      .exec();
    if (!row || (row as any).previousPublished == null) {
      this.conflict('no_previous');
    }

    let payload: StorefrontConfigPayload;
    try {
      payload = validateStorefrontConfig((row as any).previousPublished);
    } catch (err) {
      if (err instanceof AppException) throw err;
      this.invalidConfig('', 'invalid_previous');
    }

    const now = new Date();
    const updated = await this.configModel
      .findOneAndUpdate(
        { storeId: oid, draftRevision: expectedRevision },
        {
          $set: {
            draft: payload,
            draftUpdatedAt: now,
            draftUpdatedBy: actor,
          },
          $inc: { draftRevision: 1 },
        },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) this.conflict('revision_mismatch');
    return this.buildView(updated as Record<string, any>, String(oid));
  }

  /**
   * Public read: only `{ storeId, mode, published }` ever leaves the backend. Any invalid,
   * missing or unsupported-version published payload fails closed (`published: null`) so the
   * storefront renders its default design rather than crashing.
   */
  async getPublic(storeId: string): Promise<PublicStorefrontView> {
    if (typeof storeId !== 'string' || !Types.ObjectId.isValid(storeId)) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_ID, { field: 'storeId' });
    }
    const oid = new Types.ObjectId(storeId);

    // Throws STORE_NOT_FOUND / STORE_NOT_ACTIVE for missing/unavailable stores.
    await this.storesService.findOne(oid.toHexString());

    const row = await this.configModel
      .findOne({ storeId: oid })
      .select('mode published')
      .lean()
      .exec();

    const mode: StorefrontMode = (row as any)?.mode === 'custom' ? 'custom' : 'default';
    if (!row || mode !== 'custom' || (row as any).published == null) {
      return { storeId: oid.toHexString(), mode, published: null };
    }

    try {
      const normalized = validateStorefrontConfig((row as any).published);
      if (normalized.schemaVersion !== STOREFRONT_SCHEMA_VERSION) {
        throw new Error('unsupported_schema_version');
      }
      return { storeId: oid.toHexString(), mode, published: normalized };
    } catch (err) {
      const reason = err instanceof AppException ? err.errorParams?.reason : undefined;
      this.logger.warn(
        `Public storefront config for store ${oid.toHexString()} failed validation${
          reason ? ` (${String(reason)})` : ''
        }; falling back to default storefront.`,
      );
      return { storeId: oid.toHexString(), mode, published: null };
    }
  }
}
