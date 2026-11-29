import { evaluateStoreAvailability } from '../../../stores/store-availability';
import type {
  StoreAdminStatus,
  StoreOwnerStatus,
} from '../../../stores/schemas/store-status.enum';

export type AdminCategoryKind = 'category' | 'subcategory';

/** Whitelisted store projection rendered in the admin taxonomy views. */
export interface AdminCategoryStoreSource {
  _id?: unknown;
  storeName?: string;
  storeSlug?: string;
  subdomain?: string | null;
  ownerStatus?: string | null;
  adminStatus?: string | null;
  status?: string | null;
}

export interface AdminCategoryStoreRef {
  id: string;
  storeName: string;
  storeSlug: string;
  subdomain: string | null;
  adminStatus: StoreAdminStatus;
  ownerStatus: StoreOwnerStatus;
  isAvailable: boolean;
}

/** Whitelisted parent-category projection. */
export interface AdminCategoryParentSource {
  _id?: unknown;
  nameEn?: string | null;
  nameAr?: string | null;
  nameFr?: string | null;
  slug?: string | null;
}

export interface AdminCategoryParentRef {
  id: string;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
}

export interface AdminCategoryListItemDto {
  id: string;
  kind: AdminCategoryKind;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
  image: string | null;
  isPublished: boolean;
  storeId: string | null;
  store: AdminCategoryStoreRef | null;
  parentCategoryId: string | null;
  parentCategory: AdminCategoryParentRef | null;
  productCount: number;
  subCategoryCount: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminCategoryListResponse {
  items: AdminCategoryListItemDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminCategorySubcategorySummaryDto {
  id: string;
  categoryId: string;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
  isPublished: boolean;
  productCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminCategoryDetailDto {
  id: string;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
  image: string | null;
  isPublished: boolean;
  storeId: string | null;
  store: AdminCategoryStoreRef | null;
  productCount: number;
  subCategoryCount: number;
  subcategories: AdminCategorySubcategorySummaryDto[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminCategoryDetailResponse {
  category: AdminCategoryDetailDto;
}

export interface AdminSubcategoryDetailDto {
  id: string;
  categoryId: string;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  slug: string;
  isPublished: boolean;
  storeId: string | null;
  store: AdminCategoryStoreRef | null;
  parentCategory: AdminCategoryParentRef | null;
  productCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminSubcategoryDetailResponse {
  subcategory: AdminSubcategoryDetailDto;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function optionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function idOf(value: unknown): string | null {
  if (value == null) return null;
  const candidate = typeof value === 'object' ? (value as { _id?: unknown })._id : value;
  if (candidate == null) return null;
  const stringValue = String(candidate).trim();
  return stringValue ? stringValue : null;
}

export function toAdminCategoryStoreRef(
  store: AdminCategoryStoreSource | null | undefined,
): AdminCategoryStoreRef | null {
  if (!store) return null;
  const availability = evaluateStoreAvailability(store);
  return {
    id: idOf(store) ?? '',
    storeName: text(store.storeName),
    storeSlug: text(store.storeSlug),
    subdomain: optionalText(store.subdomain),
    adminStatus: availability.adminStatus,
    ownerStatus: availability.ownerStatus,
    isAvailable: availability.available,
  };
}

export function toAdminCategoryParentRef(
  parent: AdminCategoryParentSource | null | undefined,
): AdminCategoryParentRef | null {
  if (!parent || parent._id == null) return null;
  return {
    id: String(parent._id),
    nameEn: text(parent.nameEn),
    nameAr: text(parent.nameAr),
    nameFr: text(parent.nameFr),
    slug: text(parent.slug),
  };
}

export interface AdminCategoryListItemInput {
  id: string;
  kind: AdminCategoryKind;
  nameEn?: unknown;
  nameAr?: unknown;
  nameFr?: unknown;
  slug?: unknown;
  image: string | null;
  isPublished: boolean;
  storeId: string | null;
  store: AdminCategoryStoreSource | null;
  parentCategoryId: string | null;
  parentCategory: AdminCategoryParentSource | null;
  productCount: number;
  subCategoryCount: number | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export function toAdminCategoryListItem(
  input: AdminCategoryListItemInput,
): AdminCategoryListItemDto {
  const createdAt = input.createdAt ?? new Date(0);
  return {
    id: input.id,
    kind: input.kind,
    nameEn: text(input.nameEn),
    nameAr: text(input.nameAr),
    nameFr: text(input.nameFr),
    slug: text(input.slug),
    image: optionalText(input.image),
    isPublished: input.isPublished,
    storeId: input.storeId,
    store: toAdminCategoryStoreRef(input.store),
    parentCategoryId: input.parentCategoryId,
    parentCategory: toAdminCategoryParentRef(input.parentCategory),
    productCount: input.productCount,
    subCategoryCount: input.subCategoryCount,
    createdAt,
    updatedAt: input.updatedAt ?? createdAt,
  };
}

export interface AdminCategorySubcategorySummaryInput {
  id: string;
  categoryId: string;
  nameEn?: unknown;
  nameAr?: unknown;
  nameFr?: unknown;
  slug?: unknown;
  isPublished: boolean;
  productCount: number;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export function toAdminCategorySubcategorySummary(
  input: AdminCategorySubcategorySummaryInput,
): AdminCategorySubcategorySummaryDto {
  const createdAt = input.createdAt ?? new Date(0);
  return {
    id: input.id,
    categoryId: input.categoryId,
    nameEn: text(input.nameEn),
    nameAr: text(input.nameAr),
    nameFr: text(input.nameFr),
    slug: text(input.slug),
    isPublished: input.isPublished,
    productCount: input.productCount,
    createdAt,
    updatedAt: input.updatedAt ?? createdAt,
  };
}
