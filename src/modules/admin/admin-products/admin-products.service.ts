import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product, ProductDocument } from '../../products/schemas/product.schema';
import { ProductsService } from '../../products/products.service';
import { UpdateProductDto } from '../../products/dto/update-product.dto';
import { Category, CategoryDocument } from '../../categories/schemas/category.schema';
import {
  SubCategory,
  SubCategoryDocument,
} from '../../categories/schemas/sub-category.schema';
import { Order, OrderDocument } from '../../orders/schemas/order.schema';
import { Store, StoreDocument } from '../../stores/schemas/store.schema';
import { User, UserDocument } from '../../users/schemas/user.schema';
import {
  ProductVariant,
  ProductVariantDocument,
} from '../../inventory/schemas/product-variant.schema';
import {
  InventoryBalance,
  InventoryBalanceDocument,
} from '../../inventory/schemas/inventory-balance.schema';
import { VariantsService } from '../../inventory/services/variants.service';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';
import { AdminProductQueryDto } from './dto/admin-product-query.dto';
import { AdminUpdateProductDto } from './dto/admin-update-product.dto';
import type { AdminPrincipal } from '../decorators/current-admin.decorator';
import {
  AdminProductCategoriesResponse,
  AdminProductCategoryGroupDto,
  AdminProductCountsDto,
  AdminProductDetailResponse,
  AdminProductListResponse,
  AdminProductMatrixDto,
  AdminProductRelatedOrdersDto,
  AdminProductSellerSource,
  AdminProductStoreSource,
  AdminProductSource,
  DEFAULT_PRODUCT_LOW_STOCK_THRESHOLD,
  toAdminProductDetail,
  toAdminProductListItem,
  toAdminProductSellerRef,
  toAdminProductStoreRef,
} from './mappers/admin-product-response.mapper';

const PRODUCT_LIST_PROJECTION =
  '_id vendorEmail storeId nameEn nameAr nameFr slug category subCategory price originalPrice lowStockThreshold image images published isArchived archivedAt createdAt updatedAt';

const PRODUCT_DETAIL_PROJECTION =
  '_id vendorEmail storeId nameEn nameAr nameFr slug storyEn storyAr storyFr category subCategory originalPrice price lowStockThreshold weight image images published isArchived archivedAt archivedBy createdAt updatedAt';

const PRODUCT_OWNER_PROJECTION = '_id storeId vendorEmail';
const STORE_PROJECTION = '_id storeName storeSlug subdomain vendorId vendorEmail status ownerStatus adminStatus';
const SELLER_PROJECTION = '_id fullName email phoneNumber';
const CATEGORY_PROJECTION = '_id nameEn nameAr nameFr slug isPublished isDeleted';
const SUB_CATEGORY_PROJECTION = '_id categoryId nameEn nameAr nameFr slug isPublished';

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

interface EnrichedProduct {
  store: AdminProductStoreSource | null;
  seller: AdminProductSellerSource | null;
  category: unknown;
  subCategory: unknown;
}

interface StockBucketCountsRow {
  _id: { published: boolean; archived: boolean };
  count: number;
}

@Injectable()
export class AdminProductsService {
  private readonly logger = new Logger(AdminProductsService.name);

  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(SubCategory.name)
    private readonly subCategoryModel: Model<SubCategoryDocument>,
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
    @InjectModel(ProductVariant.name)
    private readonly variantModel: Model<ProductVariantDocument>,
    @InjectModel(InventoryBalance.name)
    private readonly balanceModel: Model<InventoryBalanceDocument>,
    @InjectModel(Store.name)
    private readonly storeModel: Model<StoreDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly productsService: ProductsService,
    private readonly variantsService: VariantsService,
  ) {}

  async list(query: AdminProductQueryDto): Promise<AdminProductListResponse> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    const conditions = await this.buildScopeConditions(query);
    const statusCondition = this.statusCondition(query.status);
    const publicationCondition = this.publicationCondition(query.publication);

    const scopeFilter = conditions.length > 0 ? { $and: conditions } : {};

    const fullConditions = [...conditions];
    if (statusCondition) fullConditions.push(statusCondition);
    if (publicationCondition) fullConditions.push(publicationCondition);
    const fullFilter = fullConditions.length > 0 ? { $and: fullConditions } : {};

    const [counts, pageResult] = await Promise.all([
      this.countByBuckets(scopeFilter, query.stock),
      query.stock
        ? this.listStockFiltered(fullFilter, query.stock, page, limit)
        : this.listPlain(fullFilter, page, limit),
    ]);

    const enriched = await this.enrich(pageResult.docs);
    const summaries = await this.variantsService.getProductSummaries(
      pageResult.docs.map((doc) => String(doc._id ?? '')),
    );

    const items = pageResult.docs.map((doc) => {
      const id = String(doc._id ?? '');
      const enrichment = enriched.get(id);
      const source = this.withCategoryRefs(doc, enrichment);
      return toAdminProductListItem(source, summaries.get(id) ?? null, {
        store: toAdminProductStoreRef(enrichment?.store ?? null),
        seller: toAdminProductSellerRef(enrichment?.seller ?? null),
      });
    });

    return {
      items,
      total: pageResult.total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(pageResult.total / limit)),
      counts,
    };
  }

  async get(id: string): Promise<AdminProductDetailResponse> {
    const source = (await this.productModel
      .findById(id)
      .select(PRODUCT_DETAIL_PROJECTION)
      .lean()
      .exec()) as unknown as AdminProductSource | null;
    if (!source) {
      throw new AppException(AppErrorCode.PRODUCT_NOT_FOUND, { id });
    }

    const enriched = await this.enrich([source]);
    const enrichment = enriched.get(String(source._id ?? id));
    const summaries = await this.variantsService.getProductSummaries([String(source._id ?? id)]);
    const summary = summaries.get(String(source._id ?? id)) ?? null;

    const [matrix, relatedOrders] = await Promise.all([
      this.loadMatrix(String(source._id ?? id), source.storeId),
      this.loadRelatedOrders(String(source._id ?? id), source.storeId),
    ]);

    const merged = this.withCategoryRefs(source, enrichment);
    return {
      product: toAdminProductDetail(
        merged,
        summary,
        {
          store: toAdminProductStoreRef(enrichment?.store ?? null),
          seller: toAdminProductSellerRef(enrichment?.seller ?? null),
        },
        { matrix, relatedOrders },
      ),
    };
  }

  async listCategories(storeId: string): Promise<AdminProductCategoriesResponse> {
    const storeIdFilter = this.dualIdFilter(storeId);

    const [categories, subCategories] = await Promise.all([
      this.categoryModel
        .find({ storeId: storeIdFilter, isDeleted: false })
        .select(CATEGORY_PROJECTION)
        .sort({ nameEn: 1, _id: 1 })
        .lean()
        .exec(),
      this.subCategoryModel
        .find({ storeId: storeIdFilter, isDeleted: false })
        .select(SUB_CATEGORY_PROJECTION)
        .sort({ nameEn: 1, _id: 1 })
        .lean()
        .exec(),
    ]);

    const subByCategory = new Map<string, AdminProductCategoryGroupDto['subCategories']>();
    for (const sub of subCategories as unknown as Array<Record<string, any>>) {
      const categoryId = String(sub.categoryId ?? '');
      if (!categoryId) continue;
      const list = subByCategory.get(categoryId) ?? [];
      list.push({
        id: String(sub._id),
        categoryId,
        nameEn: typeof sub.nameEn === 'string' ? sub.nameEn : '',
        nameAr: typeof sub.nameAr === 'string' ? sub.nameAr : '',
        nameFr: typeof sub.nameFr === 'string' ? sub.nameFr : '',
        slug: typeof sub.slug === 'string' ? sub.slug : '',
        isPublished: sub.isPublished !== false,
      });
      subByCategory.set(categoryId, list);
    }

    return {
      categories: (categories as unknown as Array<Record<string, any>>).map((category) => ({
        id: String(category._id),
        nameEn: typeof category.nameEn === 'string' ? category.nameEn : '',
        nameAr: typeof category.nameAr === 'string' ? category.nameAr : '',
        nameFr: typeof category.nameFr === 'string' ? category.nameFr : '',
        slug: typeof category.slug === 'string' ? category.slug : '',
        isPublished: category.isPublished !== false,
        isDeleted: category.isDeleted === true,
        subCategories: subByCategory.get(String(category._id)) ?? [],
      })),
    };
  }

  async update(
    id: string,
    dto: AdminUpdateProductDto,
    admin: AdminPrincipal,
  ): Promise<AdminProductDetailResponse> {
    const product = await this.findOwnerTarget(id);
    const fields = this.updatableFields(dto);

    if (fields.length === 0) {
      return this.get(id);
    }

    if ((dto.category !== undefined || dto.subCategory !== undefined) && !product.storeId) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, {
        field: 'category',
        reason: 'product_has_no_store_scope',
      });
    }

    const owner = await this.resolveOwnerContext(product);
    await this.productsService.update(
      id,
      dto as unknown as UpdateProductDto,
      owner.email,
      owner.userId,
    );
    this.logger.log(
      `[ADMIN_PRODUCT_UPDATE] product=${id} admin=${admin.id} fields=${fields.join(',')}`,
    );
    return this.get(id);
  }

  async archive(id: string, admin: AdminPrincipal): Promise<AdminProductDetailResponse> {
    const product = await this.findOwnerTarget(id);
    const owner = await this.resolveOwnerContext(product);
    await this.productsService.archive(id, owner.email, owner.userId);
    this.logger.log(`[ADMIN_PRODUCT_DISABLE] product=${id} admin=${admin.id}`);
    return this.get(id);
  }

  async restore(id: string, admin: AdminPrincipal): Promise<AdminProductDetailResponse> {
    const product = await this.findOwnerTarget(id);
    const owner = await this.resolveOwnerContext(product);
    await this.productsService.restore(id, owner.email, owner.userId);
    this.logger.log(`[ADMIN_PRODUCT_ENABLE] product=${id} admin=${admin.id}`);
    return this.get(id);
  }

  private updatableFields(dto: AdminUpdateProductDto): string[] {
    return Object.keys(dto).filter(
      (key) => (dto as Record<string, unknown>)[key] !== undefined,
    );
  }

  private async findOwnerTarget(id: string): Promise<{
    storeId: unknown;
    vendorEmail: string | null;
  }> {
    const product = (await this.productModel
      .findById(id)
      .select(PRODUCT_OWNER_PROJECTION)
      .lean()
      .exec()) as unknown as { storeId?: unknown; vendorEmail?: string | null } | null;
    if (!product) {
      throw new AppException(AppErrorCode.PRODUCT_NOT_FOUND, { id });
    }
    return {
      storeId: product.storeId ?? null,
      vendorEmail: typeof product.vendorEmail === 'string' ? product.vendorEmail : null,
    };
  }

  /**
   * The admin is the authorizing principal; the store owner identity is only used to satisfy
   * `ProductsService`'s existing ownership contract. `assertOwnership` resolves the store from
   * `userId` (Owner or active member) or falls back to the owner email.
   */
  private async resolveOwnerContext(product: {
    storeId: unknown;
    vendorEmail: string | null;
  }): Promise<{ email: string; userId?: string }> {
    const store = await this.resolveStoreForProduct(product);
    const email =
      (typeof store?.vendorEmail === 'string' ? store.vendorEmail.trim() : '') ||
      (product.vendorEmail ?? '').trim();
    if (!email) {
      throw new AppException(AppErrorCode.PRODUCT_ACCESS_DENIED, { action: 'admin' });
    }

    let userId: string | undefined;
    if (store?.vendorId) {
      const candidate = String(store.vendorId);
      if (Types.ObjectId.isValid(candidate)) userId = candidate;
    }

    return { email: email.toLowerCase(), userId };
  }

  private async resolveStoreForProduct(product: {
    storeId: unknown;
    vendorEmail: string | null;
  }): Promise<AdminProductStoreSource | null> {
    const storeId = product.storeId ? String(product.storeId) : '';
    if (storeId && Types.ObjectId.isValid(storeId)) {
      const store = (await this.storeModel
        .findById(storeId)
        .select(STORE_PROJECTION)
        .lean()
        .exec()) as unknown as AdminProductStoreSource | null;
      if (store) return store;
    }

    const email = (product.vendorEmail ?? '').trim().toLowerCase();
    if (!email) return null;
    return (await this.storeModel
      .findOne({ vendorEmail: email })
      .select(STORE_PROJECTION)
      .lean()
      .exec()) as unknown as AdminProductStoreSource | null;
  }

  private dualIdFilter(id: string): Record<string, unknown> | string {
    return Types.ObjectId.isValid(id) ? { $in: [new Types.ObjectId(id), id] } : id;
  }

  private async buildScopeConditions(query: AdminProductQueryDto): Promise<Record<string, any>[]> {
    const conditions: Record<string, any>[] = [];

    const term = query.search?.trim();
    if (term) {
      const regex = new RegExp(escapeRegex(term), 'i');
      const branches: Record<string, any>[] = [
        { nameEn: regex },
        { nameAr: regex },
        { nameFr: regex },
        { slug: regex },
      ];
      if (Types.ObjectId.isValid(term)) {
        branches.push({ _id: new Types.ObjectId(term) });
      }
      conditions.push({ $or: branches });
    }

    if (query.storeId) {
      conditions.push(await this.storeScope(query.storeId));
    }

    if (query.sellerId) {
      conditions.push(await this.sellerScope(query.sellerId));
    }

    if (query.categoryId) {
      // `Product.category` compiles to Mixed: the id may be stored as a string or an ObjectId.
      // Match both shapes so a filtered page can never silently drop rows.
      conditions.push({ category: this.dualIdFilter(query.categoryId) });
    }
    if (query.subCategoryId) {
      conditions.push({ subCategory: this.dualIdFilter(query.subCategoryId) });
    }

    const from = parseBoundary(query.createdFrom, false, 'createdFrom');
    const to = parseBoundary(query.createdTo, true, 'createdTo');
    if (from && to && from.getTime() > to.getTime()) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field: 'createdAt' });
    }
    if (from || to) {
      const range: Record<string, Date> = {};
      if (from) range.$gte = from;
      if (to) range.$lte = to;
      conditions.push({ createdAt: range });
    }

    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      if (
        query.minPrice !== undefined &&
        query.maxPrice !== undefined &&
        query.minPrice > query.maxPrice
      ) {
        throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field: 'price' });
      }
      const range: Record<string, number> = {};
      if (query.minPrice !== undefined) range.$gte = query.minPrice;
      if (query.maxPrice !== undefined) range.$lte = query.maxPrice;
      conditions.push({ price: range });
    }

    return conditions;
  }

  private statusCondition(status?: string): Record<string, unknown> | null {
    if (status === 'disabled') return { isArchived: true };
    if (status === 'enabled') return { isArchived: { $ne: true } };
    return null;
  }

  private publicationCondition(publication?: string): Record<string, unknown> | null {
    if (publication === 'published') return { published: true };
    if (publication === 'unpublished') return { published: { $ne: true } };
    return null;
  }

  private async storeScope(storeId: string): Promise<Record<string, unknown>> {
    const store = (await this.storeModel
      .findById(storeId)
      .select('_id vendorEmail')
      .lean()
      .exec()) as { vendorEmail?: string } | null;

    const branches: Record<string, unknown>[] = [
      { storeId: this.dualIdFilter(storeId) },
    ];
    if (store?.vendorEmail) branches.push({ vendorEmail: store.vendorEmail });
    return { $or: branches };
  }

  private async sellerScope(sellerId: string): Promise<Record<string, unknown>> {
    const user = (await this.userModel
      .findById(sellerId)
      .select('_id email')
      .lean()
      .exec()) as { email?: string } | null;

    const store = (await this.storeModel
      .findOne({ vendorId: { $in: [new Types.ObjectId(sellerId), sellerId] } })
      .select('_id vendorEmail')
      .lean()
      .exec()) as { _id?: unknown; vendorEmail?: string } | null;

    const email = (user?.email ?? '').trim().toLowerCase();
    const storeByEmail = !store && email
      ? ((await this.storeModel
          .findOne({ vendorEmail: email })
          .select('_id vendorEmail')
          .lean()
          .exec()) as { _id?: unknown; vendorEmail?: string } | null)
      : null;
    const resolvedStore = store ?? storeByEmail;

    const branches: Record<string, unknown>[] = [];
    if (resolvedStore?._id) {
      branches.push({
        storeId: { $in: [new Types.ObjectId(String(resolvedStore._id)), String(resolvedStore._id)] },
      });
    }
    if (resolvedStore?.vendorEmail) branches.push({ vendorEmail: resolvedStore.vendorEmail });
    if (email) branches.push({ vendorEmail: email });

    if (branches.length === 0) return { _id: { $in: [] } };
    return { $or: branches };
  }

  private async countByBuckets(
    scopeFilter: Record<string, any>,
    stock?: string,
  ): Promise<AdminProductCountsDto> {
    const pipeline: Record<string, any>[] = [{ $match: scopeFilter }];
    if (stock) {
      pipeline.push(...this.stockStages(), { $match: this.stockMatch(stock) });
    }
    pipeline.push({
      $group: {
        _id: {
          published: { $eq: ['$published', true] },
          archived: { $eq: ['$isArchived', true] },
        },
        count: { $sum: 1 },
      },
    });

    const rows = (await this.productModel.aggregate(pipeline as any[]).exec()) as StockBucketCountsRow[];
    const counts: AdminProductCountsDto = {
      all: 0,
      enabled: 0,
      disabled: 0,
      published: 0,
      unpublished: 0,
    };
    for (const row of rows) {
      const count = row.count ?? 0;
      counts.all += count;
      if (row._id?.archived) counts.disabled += count;
      else counts.enabled += count;
      if (row._id?.published) counts.published += count;
      else counts.unpublished += count;
    }
    return counts;
  }

  private async listPlain(
    filter: Record<string, any>,
    page: number,
    limit: number,
  ): Promise<{ docs: AdminProductSource[]; total: number }> {
    const [docs, total] = await Promise.all([
      this.productModel
        .find(filter)
        .select(PRODUCT_LIST_PROJECTION)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.productModel.countDocuments(filter).exec(),
    ]);
    return { docs: docs as unknown as AdminProductSource[], total };
  }

  private async listStockFiltered(
    filter: Record<string, any>,
    stock: string,
    page: number,
    limit: number,
  ): Promise<{ docs: AdminProductSource[]; total: number }> {
    const pipeline: Record<string, any>[] = [
      { $match: filter },
      ...this.stockStages(),
      { $match: this.stockMatch(stock) },
      {
        $project: {
          variantStock: 0,
          effectiveLowStockThreshold: 0,
          availableTotal: 0,
        },
      },
      {
        $facet: {
          rows: [
            { $sort: { createdAt: -1, _id: -1 } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
          ],
          count: [{ $count: 'total' }],
        },
      },
    ];

    const result = (await this.productModel.aggregate(pipeline as any[]).exec()) as Array<{
      rows?: AdminProductSource[];
      count?: Array<{ total: number }>;
    }>;
    const bucket = result[0] ?? {};
    return {
      docs: bucket.rows ?? [],
      total: bucket.count?.[0]?.total ?? 0,
    };
  }

  /**
   * Additive pipeline stages computing a product's `availableTotal` exactly as
   * `VariantsService.getProductSummaries` does: non-deleted variants only, `onHand - reserved`.
   */
  private stockStages(): Record<string, any>[] {
    return [
      {
        $lookup: {
          from: this.variantModel.collection.name,
          let: { productId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ['$productId', '$$productId'] },
                isDeleted: { $ne: true },
              },
            },
            {
              $lookup: {
                from: this.balanceModel.collection.name,
                localField: '_id',
                foreignField: 'variantId',
                as: 'balances',
              },
            },
            { $unwind: { path: '$balances', preserveNullAndEmptyArrays: true } },
            {
              $group: {
                _id: null,
                availableTotal: {
                  $sum: {
                    $subtract: [
                      { $ifNull: ['$balances.onHand', 0] },
                      { $ifNull: ['$balances.reserved', 0] },
                    ],
                  },
                },
              },
            },
          ],
          as: 'variantStock',
        },
      },
      {
        $addFields: {
          availableTotal: {
            $ifNull: [{ $arrayElemAt: ['$variantStock.availableTotal', 0] }, 0],
          },
          effectiveLowStockThreshold: {
            $ifNull: ['$lowStockThreshold', DEFAULT_PRODUCT_LOW_STOCK_THRESHOLD],
          },
        },
      },
    ];
  }

  private stockMatch(bucket: string): Record<string, any> {
    if (bucket === 'out') {
      return { $expr: { $lte: ['$availableTotal', 0] } };
    }
    if (bucket === 'low') {
      return {
        $expr: {
          $and: [
            { $gt: ['$availableTotal', 0] },
            { $lte: ['$availableTotal', '$effectiveLowStockThreshold'] },
          ],
        },
      };
    }
    return { $expr: { $gt: ['$availableTotal', '$effectiveLowStockThreshold'] } };
  }

  private async enrich(
    docs: AdminProductSource[],
  ): Promise<Map<string, EnrichedProduct>> {
    const result = new Map<string, EnrichedProduct>();
    if (docs.length === 0) return result;

    const storeIds: Types.ObjectId[] = [];
    const storeEmails: string[] = [];
    const seenStoreIds = new Set<string>();
    const seenEmails = new Set<string>();

    for (const doc of docs) {
      const raw = doc.storeId;
      const id = raw ? String(raw) : '';
      if (id && Types.ObjectId.isValid(id) && !seenStoreIds.has(id)) {
        seenStoreIds.add(id);
        storeIds.push(new Types.ObjectId(id));
      }
      const email = typeof doc.vendorEmail === 'string' ? doc.vendorEmail.trim().toLowerCase() : '';
      if (email && !seenEmails.has(email)) {
        seenEmails.add(email);
        storeEmails.push(email);
      }
    }

    const storeBranches: Record<string, unknown>[] = [];
    if (storeIds.length > 0) storeBranches.push({ _id: { $in: storeIds } });
    if (storeEmails.length > 0) storeBranches.push({ vendorEmail: { $in: storeEmails } });

    const stores = storeBranches.length
      ? ((await this.storeModel
          .find(storeBranches.length === 1 ? storeBranches[0] : { $or: storeBranches })
          .select(STORE_PROJECTION)
          .lean()
          .exec()) as unknown as AdminProductStoreSource[])
      : [];

    const storesById = new Map<string, AdminProductStoreSource>();
    const storesByEmail = new Map<string, AdminProductStoreSource>();
    for (const store of stores) {
      if (store._id != null) storesById.set(String(store._id), store);
      const email = typeof store.vendorEmail === 'string' ? store.vendorEmail.trim().toLowerCase() : '';
      if (email) storesByEmail.set(email, store);
    }

    const sellerIds: Types.ObjectId[] = [];
    const sellerEmails: string[] = [];
    const seenSellerIds = new Set<string>();
    const seenSellerEmails = new Set<string>();

    const storeForDoc = new Map<string, AdminProductStoreSource | null>();
    for (const doc of docs) {
      const id = String(doc._id ?? '');
      const rawStoreId = doc.storeId ? String(doc.storeId) : '';
      const email = typeof doc.vendorEmail === 'string' ? doc.vendorEmail.trim().toLowerCase() : '';
      const store =
        (rawStoreId ? storesById.get(rawStoreId) : undefined) ??
        (email ? storesByEmail.get(email) : undefined) ??
        null;
      storeForDoc.set(id, store);

      if (store?.vendorId) {
        const vendorId = String(store.vendorId);
        if (Types.ObjectId.isValid(vendorId) && !seenSellerIds.has(vendorId)) {
          seenSellerIds.add(vendorId);
          sellerIds.push(new Types.ObjectId(vendorId));
        }
      }
      const storeEmail =
        typeof store?.vendorEmail === 'string' ? store.vendorEmail.trim().toLowerCase() : '';
      for (const candidate of [storeEmail, email]) {
        if (candidate && !seenSellerEmails.has(candidate)) {
          seenSellerEmails.add(candidate);
          sellerEmails.push(candidate);
        }
      }
    }

    const sellerBranches: Record<string, unknown>[] = [];
    if (sellerIds.length > 0) sellerBranches.push({ _id: { $in: sellerIds } });
    if (sellerEmails.length > 0) sellerBranches.push({ email: { $in: sellerEmails } });

    const sellers = sellerBranches.length
      ? ((await this.userModel
          .find(sellerBranches.length === 1 ? sellerBranches[0] : { $or: sellerBranches })
          .select(SELLER_PROJECTION)
          .lean()
          .exec()) as unknown as AdminProductSellerSource[])
      : [];

    const sellersById = new Map<string, AdminProductSellerSource>();
    const sellersByEmail = new Map<string, AdminProductSellerSource>();
    for (const seller of sellers) {
      if (seller._id != null) sellersById.set(String(seller._id), seller);
      const email = typeof seller.email === 'string' ? seller.email.trim().toLowerCase() : '';
      if (email) sellersByEmail.set(email, seller);
    }

    const categoryIds: Types.ObjectId[] = [];
    const subCategoryIds: Types.ObjectId[] = [];
    const seenCategoryIds = new Set<string>();
    const seenSubCategoryIds = new Set<string>();
    const categoryIdForDoc = new Map<string, string>();
    const subCategoryIdForDoc = new Map<string, string>();

    for (const doc of docs) {
      const id = String(doc._id ?? '');
      const categoryId = doc.category ? String(doc.category) : '';
      const subCategoryId = doc.subCategory ? String(doc.subCategory) : '';
      if (categoryId) categoryIdForDoc.set(id, categoryId);
      if (subCategoryId) subCategoryIdForDoc.set(id, subCategoryId);
      if (categoryId && Types.ObjectId.isValid(categoryId) && !seenCategoryIds.has(categoryId)) {
        seenCategoryIds.add(categoryId);
        categoryIds.push(new Types.ObjectId(categoryId));
      }
      if (
        subCategoryId &&
        Types.ObjectId.isValid(subCategoryId) &&
        !seenSubCategoryIds.has(subCategoryId)
      ) {
        seenSubCategoryIds.add(subCategoryId);
        subCategoryIds.push(new Types.ObjectId(subCategoryId));
      }
    }

    const [categories, subCategories] = await Promise.all([
      categoryIds.length
        ? (this.categoryModel
            .find({ _id: { $in: categoryIds } })
            .select(CATEGORY_PROJECTION)
            .lean()
            .exec() as Promise<Array<Record<string, any>>>)
        : Promise.resolve([] as Array<Record<string, any>>),
      subCategoryIds.length
        ? (this.subCategoryModel
            .find({ _id: { $in: subCategoryIds } })
            .select(SUB_CATEGORY_PROJECTION)
            .lean()
            .exec() as Promise<Array<Record<string, any>>>)
        : Promise.resolve([] as Array<Record<string, any>>),
    ]);

    const categoriesById = new Map(categories.map((doc) => [String(doc._id), doc]));
    const subCategoriesById = new Map(subCategories.map((doc) => [String(doc._id), doc]));

    for (const doc of docs) {
      const id = String(doc._id ?? '');
      const store = storeForDoc.get(id) ?? null;
      const docEmail = typeof doc.vendorEmail === 'string' ? doc.vendorEmail.trim().toLowerCase() : '';
      const vendorId = store?.vendorId ? String(store.vendorId) : '';

      const seller =
        (vendorId ? sellersById.get(vendorId) : undefined) ??
        (() => {
          const storeEmail =
            typeof store?.vendorEmail === 'string' ? store.vendorEmail.trim().toLowerCase() : '';
          return (
            (storeEmail ? sellersByEmail.get(storeEmail) : undefined) ??
            (docEmail ? sellersByEmail.get(docEmail) : undefined)
          );
        })() ??
        null;

      const categoryKey = categoryIdForDoc.get(id) ?? '';
      const subCategoryKey = subCategoryIdForDoc.get(id) ?? '';
      result.set(id, {
        store,
        seller,
        category: categoryKey ? categoriesById.get(categoryKey) ?? null : null,
        subCategory: subCategoryKey ? subCategoriesById.get(subCategoryKey) ?? null : null,
      });
    }

    return result;
  }

  private withCategoryRefs(
    doc: AdminProductSource,
    enrichment: EnrichedProduct | undefined,
  ): AdminProductSource {
    if (!enrichment) return doc;
    return {
      ...doc,
      category: enrichment.category ?? doc.category,
      subCategory: enrichment.subCategory ?? doc.subCategory,
    };
  }

  private async loadMatrix(
    productId: string,
    storeId: unknown,
  ): Promise<AdminProductMatrixDto | null> {
    if (!storeId) return null;
    const id = String(storeId);
    if (!Types.ObjectId.isValid(id)) return null;
    try {
      const matrix = await this.variantsService.getMatrix(productId, new Types.ObjectId(id));
      return {
        options: matrix.options.map((option) => ({
          id: option.id,
          key: option.key,
          name: option.name,
          position: option.position,
          type: String(option.type),
          isDefault: Boolean(option.isDefault),
          values: option.values.map((value) => ({
            id: value.id,
            value: value.value,
            name: value.name,
            color: value.color ?? null,
            position: value.position,
            isActive: value.isActive !== false,
            inUse: value.inUse === true,
            image: value.image ?? null,
          })),
        })),
        variants: matrix.variants.map((variant) => ({
          variantId: variant.variantId,
          combinationKey: variant.combinationKey,
          label: variant.label,
          sku: variant.sku,
          barcode: variant.barcode,
          optionValueIds: variant.optionValueIds ?? [],
          priceOverride: variant.priceOverride,
          effectivePrice: variant.effectivePrice,
          compareAtPrice: variant.compareAtPrice,
          isActive: variant.isActive !== false,
          onHand: variant.onHand ?? 0,
          reserved: variant.reserved ?? 0,
          available: variant.available ?? 0,
          isLowStock: variant.isLowStock === true,
          image: variant.image ?? null,
          position: variant.position ?? 0,
          isDeleted: variant.isDeleted === true,
        })),
      };
    } catch (err) {
      this.logger.warn(
        `[ADMIN_PRODUCT_MATRIX] product=${productId} failed: ${String(
          (err as Error)?.message ?? err,
        )}`,
      );
      return null;
    }
  }

  private async loadRelatedOrders(
    productId: string,
    storeId: unknown,
  ): Promise<AdminProductRelatedOrdersDto> {
    try {
      const or: Record<string, unknown>[] = [{ 'items.productId': productId }];
      const storeKey = storeId ? String(storeId) : '';
      if (storeKey) {
        const variantIds = await this.variantsService.listVariantIdsForProduct(
          productId,
          storeKey,
        );
        if (variantIds.length > 0) {
          or.push({ 'items.variantId': { $in: variantIds } });
        }
      }

      const base = { $or: or, isDeleted: { $ne: true } };
      const [total, activeCount, recent] = await Promise.all([
        this.orderModel.countDocuments(base).exec(),
        this.orderModel
          .countDocuments({ ...base, isArchived: { $ne: true } })
          .exec(),
        this.orderModel
          .find(base)
          .sort({ createdAt: -1 })
          .limit(5)
          .select('_id orderNo status createdAt total customer.name')
          .lean()
          .exec(),
      ]);

      return {
        total,
        activeCount,
        recent: (recent as unknown as Array<Record<string, any>>).map((order) => {
          const status =
            order.status && typeof order.status === 'object'
              ? typeof order.status.slug === 'string'
                ? order.status.slug
                : typeof order.status.name === 'string'
                  ? order.status.name
                  : ''
              : typeof order.status === 'string'
                ? order.status
                : '';
          const customer =
            order.customer && typeof order.customer === 'object'
              ? typeof order.customer.name === 'string'
                ? order.customer.name
                : null
              : null;
          return {
            id: String(order._id ?? ''),
            orderNo: typeof order.orderNo === 'string' ? order.orderNo : null,
            status,
            createdAt: order.createdAt ?? new Date(0),
            total: typeof order.total === 'number' ? order.total : 0,
            customerName: customer,
          };
        }),
      };
    } catch (err) {
      this.logger.warn(
        `[ADMIN_PRODUCT_RELATED_ORDERS] product=${productId} failed: ${String(
          (err as Error)?.message ?? err,
        )}`,
      );
      return { total: 0, activeCount: 0, recent: [] };
    }
  }
}
