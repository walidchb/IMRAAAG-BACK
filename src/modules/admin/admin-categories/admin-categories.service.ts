import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Category, CategoryDocument } from '../../categories/schemas/category.schema';
import {
  SubCategory,
  SubCategoryDocument,
} from '../../categories/schemas/sub-category.schema';
import { Product, ProductDocument } from '../../products/schemas/product.schema';
import { Store, StoreDocument } from '../../stores/schemas/store.schema';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';
import { AdminCategoryQueryDto } from './dto/admin-category-query.dto';
import {
  AdminCategoryDetailResponse,
  AdminCategoryKind,
  AdminCategoryListItemDto,
  AdminCategoryListResponse,
  AdminCategoryParentSource,
  AdminCategoryStoreSource,
  AdminSubcategoryDetailResponse,
  toAdminCategoryListItem,
  toAdminCategoryParentRef,
  toAdminCategoryStoreRef,
  toAdminCategorySubcategorySummary,
} from './mappers/admin-category-response.mapper';

const CATEGORY_PROJECTION =
  '_id storeId nameEn nameAr nameFr slug image isPublished createdAt updatedAt';
const SUB_CATEGORY_PROJECTION =
  '_id storeId categoryId nameEn nameAr nameFr slug isPublished createdAt updatedAt';
const STORE_PROJECTION = '_id storeName storeSlug subdomain ownerStatus adminStatus status';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBoundary(raw: string | undefined, endOfDay: boolean, field: string): Date | null {
  const value = raw?.trim();
  if (!value) return null;
  const iso = DATE_ONLY_RE.test(value)
    ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : value;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) {
    throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field });
  }
  return new Date(time);
}

function idOrNull(value: unknown): string | null {
  if (value == null) return null;
  // ObjectId is an object but has no `_id`; normalise it first so object-shaped values that
  // are already ids (Mixed fields, aggregation group keys) survive.
  const candidate =
    value instanceof Types.ObjectId
      ? value.toHexString()
      : typeof value === 'object'
        ? (value as { _id?: unknown })._id
        : value;
  if (candidate == null) return null;
  const stringValue = String(candidate).trim();
  return stringValue ? stringValue : null;
}

interface EnrichedRows {
  parentById: Map<string, Record<string, any>>;
  storeById: Map<string, AdminCategoryStoreSource>;
  categoryProductCounts: Map<string, number>;
  subProductCounts: Map<string, number>;
  subCategoryCounts: Map<string, number>;
}

@Injectable()
export class AdminCategoriesService {
  private readonly logger = new Logger(AdminCategoriesService.name);

  constructor(
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(SubCategory.name)
    private readonly subCategoryModel: Model<SubCategoryDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Store.name)
    private readonly storeModel: Model<StoreDocument>,
  ) {}

  async list(query: AdminCategoryQueryDto): Promise<AdminCategoryListResponse> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    const level = query.level ?? 'all';
    // `level: 'category'` ignores a parent id so a crafted URL can never empty the branch.
    const parentCategoryId = level === 'category' ? undefined : query.parentCategoryId;

    const base = this.buildBaseMatch(query);
    const subBase: Record<string, any> = parentCategoryId
      ? { ...base, categoryId: this.dual(parentCategoryId) }
      : { ...base };

    const wantCategories = level !== 'subcategory' && !parentCategoryId;
    const wantSubs = level !== 'category';

    const skip = (page - 1) * limit;
    let rows: Record<string, any>[] = [];
    let total = 0;

    if (wantCategories && wantSubs) {
      const pipeline = [
        { $match: base },
        { $addFields: { __kind: 'category' } },
        {
          $unionWith: {
            coll: this.subCategoryModel.collection.name,
            pipeline: [
              { $match: subBase },
              { $addFields: { __kind: 'subcategory' } },
            ],
          },
        },
        { $sort: { createdAt: -1, _id: -1 } },
        {
          $facet: {
            rows: [{ $skip: skip }, { $limit: limit }],
            count: [{ $count: 'total' }],
          },
        },
      ];
      const result = (await this.categoryModel.aggregate(pipeline as any[]).exec()) as Array<{
        rows?: Record<string, any>[];
        count?: Array<{ total: number }>;
      }>;
      const bucket = result[0] ?? {};
      rows = bucket.rows ?? [];
      total = bucket.count?.[0]?.total ?? 0;
    } else if (wantCategories) {
      ({ rows, total } = await this.aggregateSingle(
        this.categoryModel,
        base,
        'category',
        skip,
        limit,
      ));
    } else {
      ({ rows, total } = await this.aggregateSingle(
        this.subCategoryModel,
        subBase,
        'subcategory',
        skip,
        limit,
      ));
    }

    const enriched = await this.enrichRows(rows);
    const items = rows.map((row) => this.mapRow(row, enriched));

    this.logger.debug?.(
      `[ADMIN_CATEGORIES_LIST] level=${level} parent=${parentCategoryId ?? '-'} rows=${items.length} total=${total}`,
    );

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getCategory(categoryId: string): Promise<AdminCategoryDetailResponse> {
    if (!Types.ObjectId.isValid(categoryId)) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_ID, { field: 'categoryId' });
    }

    const category = (await this.categoryModel
      .findOne({ _id: new Types.ObjectId(categoryId), isDeleted: { $ne: true } })
      .select(CATEGORY_PROJECTION)
      .lean()
      .exec()) as unknown as Record<string, any> | null;
    if (!category) {
      throw new AppException(AppErrorCode.CATEGORY_NOT_FOUND, { id: categoryId });
    }

    // `categoryId` is the authoritative parent: never add a store predicate here, because
    // legacy subcategory rows may not carry a storeId.
    const subDocs = (await this.subCategoryModel
      .find({ categoryId: this.dual(categoryId), isDeleted: { $ne: true } })
      .select(SUB_CATEGORY_PROJECTION)
      .sort({ nameEn: 1, _id: 1 })
      .lean()
      .exec()) as unknown as Array<Record<string, any>>;

    const [store, productCount, subProductCounts] = await Promise.all([
      this.resolveStore(category.storeId),
      this.productModel.countDocuments({ category: this.dual(categoryId) }).exec(),
      this.countProductsBySubcategory(subDocs.map((doc) => String(doc._id ?? ''))),
    ]);

    const subcategories = subDocs.map((doc) =>
      toAdminCategorySubcategorySummary({
        id: String(doc._id ?? ''),
        categoryId: idOrNull(doc.categoryId) ?? categoryId,
        nameEn: doc.nameEn,
        nameAr: doc.nameAr,
        nameFr: doc.nameFr,
        slug: doc.slug,
        isPublished: doc.isPublished !== false,
        productCount: subProductCounts.get(String(doc._id ?? '')) ?? 0,
        createdAt: doc.createdAt ?? null,
        updatedAt: doc.updatedAt ?? doc.createdAt ?? null,
      }),
    );

    return {
      category: {
        id: String(category._id ?? categoryId),
        nameEn: typeof category.nameEn === 'string' ? category.nameEn : '',
        nameAr: typeof category.nameAr === 'string' ? category.nameAr : '',
        nameFr: typeof category.nameFr === 'string' ? category.nameFr : '',
        slug: typeof category.slug === 'string' ? category.slug : '',
        image: typeof category.image === 'string' ? category.image : null,
        isPublished: category.isPublished !== false,
        storeId: idOrNull(category.storeId),
        store: toAdminCategoryStoreRef(store),
        productCount,
        subCategoryCount: subcategories.length,
        subcategories,
        createdAt: category.createdAt ?? new Date(0),
        updatedAt: category.updatedAt ?? category.createdAt ?? new Date(0),
      },
    };
  }

  async getSubcategory(
    categoryId: string,
    subId: string,
  ): Promise<AdminSubcategoryDetailResponse> {
    if (!Types.ObjectId.isValid(categoryId)) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_ID, { field: 'categoryId' });
    }
    if (!Types.ObjectId.isValid(subId)) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_ID, { field: 'subId' });
    }

    const sub = (await this.subCategoryModel
      .findOne({
        _id: new Types.ObjectId(subId),
        categoryId: this.dual(categoryId),
        isDeleted: { $ne: true },
      })
      .select(SUB_CATEGORY_PROJECTION)
      .lean()
      .exec()) as unknown as Record<string, any> | null;
    if (!sub) {
      throw new AppException(AppErrorCode.SUBCATEGORY_NOT_FOUND, { id: subId });
    }

    const parentId = idOrNull(sub.categoryId);
    const parent =
      parentId && Types.ObjectId.isValid(parentId)
        ? ((await this.categoryModel
            .findOne({ _id: new Types.ObjectId(parentId), isDeleted: { $ne: true } })
            .select(CATEGORY_PROJECTION)
            .lean()
            .exec()) as unknown as Record<string, any> | null)
        : null;

    const effectiveStoreId = idOrNull(sub.storeId) ?? idOrNull(parent?.storeId);
    const [store, productCount] = await Promise.all([
      this.resolveStore(effectiveStoreId),
      this.productModel.countDocuments({ subCategory: this.dual(subId) }).exec(),
    ]);

    return {
      subcategory: {
        id: String(sub._id ?? subId),
        categoryId: parentId ?? categoryId,
        nameEn: typeof sub.nameEn === 'string' ? sub.nameEn : '',
        nameAr: typeof sub.nameAr === 'string' ? sub.nameAr : '',
        nameFr: typeof sub.nameFr === 'string' ? sub.nameFr : '',
        slug: typeof sub.slug === 'string' ? sub.slug : '',
        isPublished: sub.isPublished !== false,
        storeId: effectiveStoreId,
        store: toAdminCategoryStoreRef(store),
        parentCategory: toAdminCategoryParentRef(parent as AdminCategoryParentSource | null),
        productCount,
        createdAt: sub.createdAt ?? new Date(0),
        updatedAt: sub.updatedAt ?? sub.createdAt ?? new Date(0),
      },
    };
  }

  private buildBaseMatch(query: AdminCategoryQueryDto): Record<string, any> {
    const base: Record<string, any> = { isDeleted: { $ne: true } };

    if (query.storeId) base.storeId = this.dual(query.storeId);
    if (query.publication === 'published') base.isPublished = true;
    if (query.publication === 'unpublished') base.isPublished = { $ne: true };

    const from = parseBoundary(query.createdFrom, false, 'createdFrom');
    const to = parseBoundary(query.createdTo, true, 'createdTo');
    if (from && to && from.getTime() > to.getTime()) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field: 'createdAt' });
    }
    if (from || to) {
      const range: Record<string, Date> = {};
      if (from) range.$gte = from;
      if (to) range.$lte = to;
      base.createdAt = range;
    }

    const term = query.search?.trim();
    if (term) {
      const rx = new RegExp(escapeRegex(term), 'i');
      const or: Record<string, any>[] = [
        { nameEn: rx },
        { nameAr: rx },
        { nameFr: rx },
        { slug: rx },
      ];
      if (Types.ObjectId.isValid(term)) or.push({ _id: new Types.ObjectId(term) });
      base.$or = or;
    }

    return base;
  }

  private async aggregateSingle(
    model: Model<CategoryDocument> | Model<SubCategoryDocument>,
    match: Record<string, any>,
    kind: AdminCategoryKind,
    skip: number,
    limit: number,
  ): Promise<{ rows: Record<string, any>[]; total: number }> {
    const pipeline = [
      { $match: match },
      { $addFields: { __kind: kind } },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $facet: {
          rows: [{ $skip: skip }, { $limit: limit }],
          count: [{ $count: 'total' }],
        },
      },
    ];
    const result = (await model.aggregate(pipeline as any[]).exec()) as Array<{
      rows?: Record<string, any>[];
      count?: Array<{ total: number }>;
    }>;
    const bucket = result[0] ?? {};
    return { rows: bucket.rows ?? [], total: bucket.count?.[0]?.total ?? 0 };
  }

  /** One batch round-trip per concern — no per-row queries. */
  private async enrichRows(rows: Record<string, any>[]): Promise<EnrichedRows> {
    const parentById = new Map<string, Record<string, any>>();
    const storeById = new Map<string, AdminCategoryStoreSource>();
    const categoryProductCounts = new Map<string, number>();
    const subProductCounts = new Map<string, number>();
    const subCategoryCounts = new Map<string, number>();

    if (rows.length === 0) {
      return {
        parentById,
        storeById,
        categoryProductCounts,
        subProductCounts,
        subCategoryCounts,
      };
    }

    // 1. Parents for subcategory rows (valid ObjectIds only).
    const parentIds: Types.ObjectId[] = [];
    const seenParentIds = new Set<string>();
    for (const row of rows) {
      if (row.__kind !== 'subcategory') continue;
      const parentId = idOrNull(row.categoryId);
      if (parentId && Types.ObjectId.isValid(parentId) && !seenParentIds.has(parentId)) {
        seenParentIds.add(parentId);
        parentIds.push(new Types.ObjectId(parentId));
      }
    }
    if (parentIds.length > 0) {
      const parents = (await this.categoryModel
        .find({ _id: { $in: parentIds } })
        .select(CATEGORY_PROJECTION)
        .lean()
        .exec()) as unknown as Array<Record<string, any>>;
      for (const parent of parents) parentById.set(String(parent._id), parent);
    }

    // 2. Effective stores: category.storeId, or sub.storeId ?? parent.storeId.
    const storeObjectIds: Types.ObjectId[] = [];
    const storeStringIds: string[] = [];
    const seenStoreIds = new Set<string>();
    for (const row of rows) {
      const storeId = this.effectiveStoreId(row, parentById);
      if (!storeId || seenStoreIds.has(storeId)) continue;
      seenStoreIds.add(storeId);
      if (Types.ObjectId.isValid(storeId)) {
        storeObjectIds.push(new Types.ObjectId(storeId));
        storeStringIds.push(storeId);
      }
    }
    if (storeObjectIds.length > 0) {
      const stores = (await this.storeModel
        .find({ _id: { $in: [...storeObjectIds, ...storeStringIds] } })
        .select(STORE_PROJECTION)
        .lean()
        .exec()) as unknown as AdminCategoryStoreSource[];
      for (const store of stores) storeById.set(String(store._id), store);
    }

    // 3. Product counts for the page's category and subcategory ids.
    const categoryIds: string[] = [];
    const subIds: string[] = [];
    for (const row of rows) {
      const id = String(row._id ?? '');
      if (!id) continue;
      if (row.__kind === 'subcategory') subIds.push(id);
      else categoryIds.push(id);
    }

    if (categoryIds.length > 0 || subIds.length > 0) {
      const or: Record<string, any>[] = [];
      if (categoryIds.length > 0) {
        or.push({ category: { $in: this.dualMany(categoryIds) } });
      }
      if (subIds.length > 0) {
        or.push({ subCategory: { $in: this.dualMany(subIds) } });
      }
      const groups = (await this.productModel
        .aggregate([
          { $match: { $or: or } },
          {
            $group: {
              _id: { category: '$category', subCategory: '$subCategory' },
              count: { $sum: 1 },
            },
          },
        ] as any[])
        .exec()) as Array<{
        _id?: { category?: unknown; subCategory?: unknown };
        count?: number;
      }>;

      for (const group of groups) {
        const count = group.count ?? 0;
        const categoryKey = idOrNull(group._id?.category);
        const subKey = idOrNull(group._id?.subCategory);
        if (categoryKey) {
          categoryProductCounts.set(
            categoryKey,
            (categoryProductCounts.get(categoryKey) ?? 0) + count,
          );
        }
        if (subKey) {
          subProductCounts.set(subKey, (subProductCounts.get(subKey) ?? 0) + count);
        }
      }
    }

    // 4. Subcategory counts per category row.
    if (categoryIds.length > 0) {
      const groups = (await this.subCategoryModel
        .aggregate([
          {
            $match: {
              categoryId: { $in: this.dualMany(categoryIds) },
              isDeleted: { $ne: true },
            },
          },
          { $group: { _id: '$categoryId', count: { $sum: 1 } } },
        ] as any[])
        .exec()) as Array<{ _id?: unknown; count?: number }>;
      for (const group of groups) {
        const key = idOrNull(group._id);
        if (key) subCategoryCounts.set(key, group.count ?? 0);
      }
    }

    return {
      parentById,
      storeById,
      categoryProductCounts,
      subProductCounts,
      subCategoryCounts,
    };
  }

  private mapRow(row: Record<string, any>, enriched: EnrichedRows): AdminCategoryListItemDto {
    const id = String(row._id ?? '');
    const kind: AdminCategoryKind = row.__kind === 'subcategory' ? 'subcategory' : 'category';
    const parentCategoryId = kind === 'subcategory' ? idOrNull(row.categoryId) : null;
    const parent = parentCategoryId ? enriched.parentById.get(parentCategoryId) ?? null : null;
    const storeId = this.effectiveStoreId(row, enriched.parentById);
    const store = storeId ? enriched.storeById.get(storeId) ?? null : null;

    return toAdminCategoryListItem({
      id,
      kind,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      nameFr: row.nameFr,
      slug: row.slug,
      image: kind === 'category' && typeof row.image === 'string' ? row.image : null,
      isPublished: row.isPublished !== false,
      storeId,
      store,
      parentCategoryId,
      parentCategory: parent as AdminCategoryParentSource | null,
      productCount:
        kind === 'subcategory'
          ? enriched.subProductCounts.get(id) ?? 0
          : enriched.categoryProductCounts.get(id) ?? 0,
      subCategoryCount:
        kind === 'subcategory' ? null : enriched.subCategoryCounts.get(id) ?? 0,
      createdAt: row.createdAt ?? null,
      updatedAt: row.updatedAt ?? row.createdAt ?? null,
    });
  }

  /** For a subcategory row, fall back to its parent's store when its own is missing. */
  private effectiveStoreId(
    row: Record<string, any>,
    parentById: Map<string, Record<string, any>>,
  ): string | null {
    const direct = idOrNull(row.storeId);
    if (direct) return direct;
    if (row.__kind !== 'subcategory') return null;
    const parentId = idOrNull(row.categoryId);
    const parent = parentId ? parentById.get(parentId) : undefined;
    return parent ? idOrNull(parent.storeId) : null;
  }

  private async countProductsBySubcategory(subIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (subIds.length === 0) return counts;

    const groups = (await this.productModel
      .aggregate([
        { $match: { subCategory: { $in: this.dualMany(subIds) } } },
        { $group: { _id: '$subCategory', count: { $sum: 1 } } },
      ] as any[])
      .exec()) as Array<{ _id?: unknown; count?: number }>;
    for (const group of groups) {
      const key = idOrNull(group._id);
      if (key) counts.set(key, group.count ?? 0);
    }
    return counts;
  }

  private async resolveStore(storeRef: unknown): Promise<AdminCategoryStoreSource | null> {
    const storeId = idOrNull(storeRef);
    if (!storeId || !Types.ObjectId.isValid(storeId)) return null;
    return (await this.storeModel
      .findOne({ _id: this.dual(storeId) })
      .select(STORE_PROJECTION)
      .lean()
      .exec()) as unknown as AdminCategoryStoreSource | null;
  }

  private dual(id: string): Record<string, unknown> | string {
    return Types.ObjectId.isValid(id) ? { $in: [new Types.ObjectId(id), id] } : id;
  }

  private dualMany(ids: string[]): unknown[] {
    return ids.flatMap((id) =>
      Types.ObjectId.isValid(id) ? [new Types.ObjectId(id), id] : [id],
    );
  }
}
