import { evaluateStoreAvailability } from '../../../stores/store-availability';
import type {
  StoreAdminStatus,
  StoreOwnerStatus,
} from '../../../stores/schemas/store-status.enum';
import type { VariantSummary } from '../../../inventory/services/variants.service';

/** Default low-stock threshold, matching the inventory module's precedence. */
export const DEFAULT_PRODUCT_LOW_STOCK_THRESHOLD = 3;

export type AdminProductStockState = 'in' | 'low' | 'out';

export interface AdminProductCategoryRefDto {
  id: string;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
  isPublished: boolean;
  isDeleted: boolean;
}

export interface AdminProductStoreRefDto {
  id: string;
  storeName: string;
  storeSlug: string;
  subdomain: string | null;
  adminStatus: StoreAdminStatus;
  ownerStatus: StoreOwnerStatus;
  isAvailable: boolean;
}

export interface AdminProductSellerRefDto {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
}

export interface AdminProductVariantSummaryDto {
  variantCount: number;
  activeVariantCount: number;
  availableTotal: number;
  inStock: boolean;
  hasPriceOverride: boolean;
  priceMin: number;
  priceMax: number;
}

export interface AdminProductCountsDto {
  all: number;
  enabled: number;
  disabled: number;
  published: number;
  unpublished: number;
}

export interface AdminProductListItemDto {
  id: string;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
  image: string | null;
  category: AdminProductCategoryRefDto | null;
  subCategory: AdminProductCategoryRefDto | null;
  storeId: string | null;
  vendorEmail: string;
  store: AdminProductStoreRefDto | null;
  seller: AdminProductSellerRefDto | null;
  price: number;
  originalPrice: number;
  lowStockThreshold: number | null;
  published: boolean;
  isArchived: boolean;
  archivedAt: Date | null;
  variantSummary: AdminProductVariantSummaryDto | null;
  stockState: AdminProductStockState;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminProductListResponse {
  items: AdminProductListItemDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: AdminProductCountsDto;
}

export interface AdminProductMatrixOptionValueDto {
  id: string;
  value: string;
  name: { en: string; ar: string; fr: string };
  color: string | null;
  position: number;
  isActive: boolean;
  inUse: boolean;
  image: string | null;
}

export interface AdminProductMatrixOptionDto {
  id: string;
  key: string;
  name: { en: string; ar: string; fr: string };
  position: number;
  type: string;
  isDefault: boolean;
  values: AdminProductMatrixOptionValueDto[];
}

export interface AdminProductMatrixVariantDto {
  variantId: string | null;
  combinationKey: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  optionValueIds: string[];
  priceOverride: number | null;
  effectivePrice: number;
  compareAtPrice: number | null;
  isActive: boolean;
  onHand: number;
  reserved: number;
  available: number;
  isLowStock: boolean;
  image: string | null;
  position: number;
  isDeleted: boolean;
}

export interface AdminProductMatrixDto {
  options: AdminProductMatrixOptionDto[];
  variants: AdminProductMatrixVariantDto[];
}

export interface AdminProductRelatedOrderDto {
  id: string;
  orderNo: string | null;
  status: string;
  createdAt: Date;
  total: number;
  customerName: string | null;
}

export interface AdminProductRelatedOrdersDto {
  total: number;
  activeCount: number;
  recent: AdminProductRelatedOrderDto[];
}

export interface AdminProductDetailDto extends AdminProductListItemDto {
  storyEn: string | null;
  storyAr: string | null;
  storyFr: string | null;
  images: string[];
  weight: number;
  categoryId: string | null;
  subCategoryId: string | null;
  archivedBy: string | null;
  canEdit: boolean;
  canDisable: boolean;
  canEnable: boolean;
  matrix: AdminProductMatrixDto | null;
  relatedOrders: AdminProductRelatedOrdersDto;
}

export interface AdminProductDetailResponse {
  product: AdminProductDetailDto;
}

export interface AdminProductSubCategoryRefDto {
  id: string;
  categoryId: string;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
  isPublished: boolean;
}

export interface AdminProductCategoryGroupDto extends AdminProductCategoryRefDto {
  subCategories: AdminProductSubCategoryRefDto[];
}

export interface AdminProductCategoriesResponse {
  categories: AdminProductCategoryGroupDto[];
}

export interface AdminProductStoreSource {
  _id?: unknown;
  storeName?: string;
  storeSlug?: string;
  subdomain?: string | null;
  vendorId?: unknown;
  vendorEmail?: string;
  status?: string | null;
  ownerStatus?: string | null;
  adminStatus?: string | null;
}

export interface AdminProductSellerSource {
  _id?: unknown;
  fullName?: string;
  email?: string;
  phoneNumber?: string | null;
}

/** A lean `products` document; only whitelisted fields are read. */
export interface AdminProductSource {
  _id?: unknown;
  vendorEmail?: string | null;
  storeId?: unknown;
  nameEn?: string | null;
  nameAr?: string | null;
  nameFr?: string | null;
  slug?: string | null;
  storyEn?: string | null;
  storyAr?: string | null;
  storyFr?: string | null;
  category?: unknown;
  subCategory?: unknown;
  originalPrice?: number;
  price?: number;
  lowStockThreshold?: number | null;
  weight?: number;
  image?: string | null;
  images?: string[] | null;
  published?: boolean;
  isArchived?: boolean;
  archivedAt?: Date | null;
  archivedBy?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AdminProductEnrichment {
  store: AdminProductStoreRefDto | null;
  seller: AdminProductSellerRefDto | null;
}

function text(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function idOf(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'object') {
    const candidate = (value as { _id?: unknown })._id;
    if (candidate != null) return String(candidate);
    return null;
  }
  const stringValue = String(value);
  return stringValue ? stringValue : null;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export function toAdminProductCategoryRef(
  value: unknown,
): AdminProductCategoryRefDto | null {
  const doc = asObject(value);
  if (!doc || doc.nameEn === undefined) return null;
  return {
    id: idOf(doc) ?? '',
    nameEn: typeof doc.nameEn === 'string' ? doc.nameEn : '',
    nameAr: typeof doc.nameAr === 'string' ? doc.nameAr : '',
    nameFr: typeof doc.nameFr === 'string' ? doc.nameFr : '',
    slug: typeof doc.slug === 'string' ? doc.slug : '',
    isPublished: doc.isPublished !== false,
    isDeleted: doc.isDeleted === true,
  };
}

export function toAdminProductStoreRef(
  store: AdminProductStoreSource | null | undefined,
): AdminProductStoreRefDto | null {
  if (!store) return null;
  const availability = evaluateStoreAvailability(store);
  return {
    id: idOf(store) ?? '',
    storeName: typeof store.storeName === 'string' ? store.storeName : '',
    storeSlug: typeof store.storeSlug === 'string' ? store.storeSlug : '',
    subdomain: text(store.subdomain),
    adminStatus: availability.adminStatus,
    ownerStatus: availability.ownerStatus,
    isAvailable: availability.available,
  };
}

export function toAdminProductSellerRef(
  user: AdminProductSellerSource | null | undefined,
): AdminProductSellerRefDto | null {
  if (!user) return null;
  return {
    id: idOf(user) ?? '',
    fullName: typeof user.fullName === 'string' ? user.fullName : '',
    email: typeof user.email === 'string' ? user.email : '',
    phoneNumber: text(user.phoneNumber),
  };
}

export function resolveStockState(
  availableTotal: number,
  lowStockThreshold: number | null | undefined,
): AdminProductStockState {
  if (availableTotal <= 0) return 'out';
  const threshold =
    typeof lowStockThreshold === 'number'
      ? lowStockThreshold
      : DEFAULT_PRODUCT_LOW_STOCK_THRESHOLD;
  return availableTotal <= threshold ? 'low' : 'in';
}

export function toAdminProductVariantSummary(
  summary: VariantSummary | null | undefined,
  basePrice: number,
): AdminProductVariantSummaryDto | null {
  if (!summary) return null;
  const priceMin =
    summary.hasPriceOverride && summary.overrideMin != null
      ? Math.min(basePrice, summary.overrideMin)
      : basePrice;
  const priceMax =
    summary.hasPriceOverride && summary.overrideMax != null
      ? Math.max(basePrice, summary.overrideMax)
      : basePrice;
  return {
    variantCount: summary.variantCount ?? 0,
    activeVariantCount: summary.activeVariantCount ?? 0,
    availableTotal: summary.availableTotal ?? 0,
    inStock: summary.inStock === true,
    hasPriceOverride: summary.hasPriceOverride === true,
    priceMin,
    priceMax,
  };
}

function firstImage(source: AdminProductSource): string | null {
  const direct = text(source.image);
  if (direct) return direct;
  if (Array.isArray(source.images)) {
    for (const value of source.images) {
      const url = text(value);
      if (url) return url;
    }
  }
  return null;
}

export function toAdminProductListItem(
  source: AdminProductSource,
  summary: VariantSummary | null | undefined,
  enrichment: AdminProductEnrichment,
): AdminProductListItemDto {
  const price = typeof source.price === 'number' ? source.price : 0;
  const lowStockThreshold =
    typeof source.lowStockThreshold === 'number' ? source.lowStockThreshold : null;
  const availableTotal = summary?.availableTotal ?? 0;

  return {
    id: idOf(source) ?? '',
    nameEn: typeof source.nameEn === 'string' ? source.nameEn : '',
    nameAr: typeof source.nameAr === 'string' ? source.nameAr : '',
    nameFr: typeof source.nameFr === 'string' ? source.nameFr : '',
    slug: typeof source.slug === 'string' ? source.slug : '',
    image: firstImage(source),
    category: toAdminProductCategoryRef(source.category),
    subCategory: toAdminProductCategoryRef(source.subCategory),
    storeId: idOf(source.storeId),
    vendorEmail: typeof source.vendorEmail === 'string' ? source.vendorEmail : '',
    store: enrichment.store,
    seller: enrichment.seller,
    price,
    originalPrice: typeof source.originalPrice === 'number' ? source.originalPrice : 0,
    lowStockThreshold,
    published: source.published === true,
    isArchived: source.isArchived === true,
    archivedAt: source.archivedAt ?? null,
    variantSummary: toAdminProductVariantSummary(summary, price),
    stockState: resolveStockState(availableTotal, lowStockThreshold),
    createdAt: source.createdAt ?? new Date(0),
    updatedAt: source.updatedAt ?? source.createdAt ?? new Date(0),
  };
}

export function toAdminProductDetail(
  source: AdminProductSource,
  summary: VariantSummary | null | undefined,
  enrichment: AdminProductEnrichment,
  extras: {
    matrix: AdminProductMatrixDto | null;
    relatedOrders: AdminProductRelatedOrdersDto;
  },
): AdminProductDetailDto {
  const base = toAdminProductListItem(source, summary, enrichment);
  const isArchived = base.isArchived;
  return {
    ...base,
    storyEn: text(source.storyEn),
    storyAr: text(source.storyAr),
    storyFr: text(source.storyFr),
    images: Array.isArray(source.images)
      ? source.images.filter((value): value is string => typeof value === 'string')
      : [],
    weight: typeof source.weight === 'number' ? source.weight : 1,
    categoryId: idOf(source.category),
    subCategoryId: idOf(source.subCategory),
    archivedBy: text(source.archivedBy),
    canEdit: !isArchived,
    canDisable: !isArchived,
    canEnable: isArchived,
    matrix: extras.matrix,
    relatedOrders: extras.relatedOrders,
  };
}
