import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import { Store, StoreDocument } from '../stores/schemas/store.schema';
import { StoresService } from '../stores/stores.service';
import { NOT_ARCHIVED_PRODUCT_FILTER } from '../../common/constants/product.const';
import { availableStoreFilter } from '../stores/store-availability';

export interface SitemapCursor {
  createdAt: string;
  _id: string;
}

export interface SitemapProductItem {
  id: string;
  slug: string;
  updatedAt: string;
}

export interface SitemapStoreItem {
  id: string;
  storeSlug: string;
  subdomain: string | null;
  updatedAt: string;
}

export interface SitemapPage<T> {
  items: T[];
  nextCursor: SitemapCursor | null;
  hasMore: boolean;
  total: number;
}

/**
 * Lean, read-only projections for the storefront sitemap.
 *
 * Deliberately independent of the public list endpoints: those populate categories and run
 * the `variantSummary` aggregation on every page, which is far too heavy for a crawler.
 * These queries select only the fields a sitemap needs and reuse the exact availability
 * filters the storefront already trusts, so an unpublished product or inactive store can
 * never be discovered.
 */
@Injectable()
export class SeoService {
  constructor(
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @InjectModel(Store.name) private readonly storeModel: Model<StoreDocument>,
    private readonly storesService: StoresService,
  ) {}

  private parseCursor(raw?: string): SitemapCursor | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<SitemapCursor>;
      if (!parsed?.createdAt || !parsed?._id) return null;
      if (!Types.ObjectId.isValid(String(parsed._id))) return null;
      const created = new Date(parsed.createdAt);
      if (Number.isNaN(created.getTime())) return null;
      return { createdAt: created.toISOString(), _id: String(parsed._id) };
    } catch {
      return null;
    }
  }

  private cursorFilter(cursor: SitemapCursor | null): Record<string, unknown> {
    if (!cursor) return {};
    return {
      $or: [
        { createdAt: { $lt: new Date(cursor.createdAt) } },
        {
          createdAt: new Date(cursor.createdAt),
          _id: { $lt: new Types.ObjectId(cursor._id) },
        },
      ],
    };
  }

  private pageMeta<T>(
    rows: T[],
    limit: number,
    idOf: (row: T) => string,
    createdOf: (row: T) => Date,
  ): { items: T[]; nextCursor: SitemapCursor | null; hasMore: boolean } {
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    let nextCursor: SitemapCursor | null = null;
    if (items.length > 0) {
      const last = items[items.length - 1];
      nextCursor = { createdAt: createdOf(last).toISOString(), _id: idOf(last) };
    }
    return { items, nextCursor, hasMore };
  }

  async listProducts(
    rawCursor?: string,
    requestedLimit?: number,
  ): Promise<SitemapPage<SitemapProductItem>> {
    const limit = Math.min(Math.max(Math.floor(requestedLimit ?? 100), 1), 100);
    const cursor = this.parseCursor(rawCursor);
    const storeIds = await this.storesService.findAvailableStoreIds();
    const baseFilter: Record<string, unknown> = {
      published: true,
      ...NOT_ARCHIVED_PRODUCT_FILTER,
      storeId: { $in: storeIds },
    };

    const filter = { ...baseFilter, ...this.cursorFilter(cursor) };

    const [rows, total] = await Promise.all([
      this.productModel
        .find(filter)
        .select('_id slug updatedAt createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean()
        .exec() as unknown as Promise<Array<Record<string, any>>>,
      this.productModel.countDocuments(baseFilter).exec(),
    ]);

    const page = this.pageMeta(
      rows,
      limit,
      (row) => String(row._id),
      (row) => (row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt)),
    );

    return {
      items: page.items.map((row) => ({
        id: String(row._id),
        slug: String(row.slug ?? ''),
        updatedAt: (row.updatedAt instanceof Date
          ? row.updatedAt
          : new Date(row.updatedAt ?? row.createdAt)
        ).toISOString(),
      })),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      total,
    };
  }

  async listStores(
    rawCursor?: string,
    requestedLimit?: number,
  ): Promise<SitemapPage<SitemapStoreItem>> {
    const limit = Math.min(Math.max(Math.floor(requestedLimit ?? 100), 1), 100);
    const cursor = this.parseCursor(rawCursor);
    const baseFilter = availableStoreFilter();
    const filter = { ...baseFilter, ...this.cursorFilter(cursor) };

    const [rows, total] = await Promise.all([
      this.storeModel
        .find(filter)
        .select('_id storeSlug subdomain updatedAt createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean()
        .exec() as unknown as Promise<Array<Record<string, any>>>,
      this.storeModel.countDocuments(baseFilter).exec(),
    ]);

    const page = this.pageMeta(
      rows,
      limit,
      (row) => String(row._id),
      (row) => (row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt)),
    );

    return {
      items: page.items.map((row) => ({
        id: String(row._id),
        storeSlug: String(row.storeSlug ?? ''),
        subdomain: typeof row.subdomain === 'string' && row.subdomain ? row.subdomain : null,
        updatedAt: (row.updatedAt instanceof Date
          ? row.updatedAt
          : new Date(row.updatedAt ?? row.createdAt)
        ).toISOString(),
      })),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      total,
    };
  }
}
