import {
  StoreAdminStatus,
  StoreOwnerStatus,
} from '../../../stores/schemas/store-status.enum';
import { evaluateStoreAvailability } from '../../../stores/store-availability';
import { StoreRole, StoreMemberStatus } from '../../../../common/constants/store-roles.enum';

/** The four membership roles this module can expose. `OWNER` lives on the store, not here. */
export type AdminSellerMembershipRole = Exclude<StoreRole, StoreRole.OWNER>;

export interface AdminSellerAddressDto {
  fullName?: string;
  phoneNumber?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface AdminSellerStoreSummaryDto {
  id: string;
  storeName: string;
  storeSlug: string;
  subdomain: string | null;
  adminStatus: StoreAdminStatus;
  ownerStatus: StoreOwnerStatus;
  isAvailable: boolean;
}

export interface AdminSellerStoreDetailDto extends AdminSellerStoreSummaryDto {
  wilaya: string | null;
  commune: string | null;
  createdAt: Date;
}

export interface AdminSellerListItemDto {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
  role: 'VENDOR';
  isActive: boolean;
  createdAt: Date;
  lastLogin: Date | null;
  store: AdminSellerStoreSummaryDto | null;
}

export interface AdminSellerDetailDto {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
  role: 'VENDOR';
  isActive: boolean;
  profileImage: string | null;
  address: AdminSellerAddressDto | null;
  createdAt: Date;
  updatedAt: Date;
  lastLogin: Date | null;
}

export interface AdminSellerMembershipDto {
  id: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  role: AdminSellerMembershipRole;
  status: 'active';
  joinedAt: Date | null;
}

/** A lean `users` document; only safe, whitelisted fields are read from it. */
export interface AdminSellerUserSource {
  _id?: unknown;
  id?: unknown;
  fullName?: string;
  email?: string;
  phoneNumber?: string | null;
  role?: string;
  isActive?: boolean;
  profileImage?: string | null;
  address?: AdminSellerAddressDto | null;
  createdAt?: Date;
  updatedAt?: Date;
  lastLogin?: Date | null;
}

/** A lean `stores` document. Secrets (`vendorId`, `barcodeSeq`, …) are never mapped. */
export interface AdminSellerStoreSource {
  _id?: unknown;
  id?: unknown;
  storeName?: string;
  storeSlug?: string;
  subdomain?: string | null;
  vendorId?: unknown;
  vendorEmail?: string;
  status?: string;
  ownerStatus?: StoreOwnerStatus;
  adminStatus?: StoreAdminStatus;
  wilaya?: string | null;
  commune?: string | null;
  createdAt?: Date;
}

/** A lean `storemembers` document. */
export interface AdminSellerMembershipSource {
  _id?: unknown;
  storeId?: unknown;
  role?: StoreRole | string;
  status?: StoreMemberStatus | string;
  joinedAt?: Date | null;
}

function text(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function toAddress(
  source: AdminSellerAddressDto | null | undefined,
): AdminSellerAddressDto | null {
  if (!source || typeof source !== 'object') return null;

  const fields: Array<[keyof AdminSellerAddressDto, string | null]> = [
    ['fullName', text(source.fullName)],
    ['phoneNumber', text(source.phoneNumber)],
    ['addressLine1', text(source.addressLine1)],
    ['addressLine2', text(source.addressLine2)],
    ['city', text(source.city)],
    ['state', text(source.state)],
    ['postalCode', text(source.postalCode)],
    ['country', text(source.country)],
  ];

  const address: AdminSellerAddressDto = {};
  let hasValue = false;
  for (const [key, value] of fields) {
    if (value) {
      address[key] = value;
      hasValue = true;
    }
  }
  return hasValue ? address : null;
}

function storeStatusFields(store: AdminSellerStoreSource) {
  const availability = evaluateStoreAvailability(store);
  return {
    adminStatus: availability.adminStatus,
    ownerStatus: availability.ownerStatus,
    isAvailable: availability.available,
  };
}

export function toAdminSellerStoreSummary(
  store: AdminSellerStoreSource | null | undefined,
): AdminSellerStoreSummaryDto | null {
  if (!store) return null;
  return {
    id: String(store._id ?? store.id ?? ''),
    storeName: store.storeName ?? '',
    storeSlug: store.storeSlug ?? '',
    subdomain: text(store.subdomain),
    ...storeStatusFields(store),
  };
}

export function toAdminSellerStoreDetail(
  store: AdminSellerStoreSource,
): AdminSellerStoreDetailDto {
  return {
    id: String(store._id ?? store.id ?? ''),
    storeName: store.storeName ?? '',
    storeSlug: store.storeSlug ?? '',
    subdomain: text(store.subdomain),
    ...storeStatusFields(store),
    wilaya: text(store.wilaya),
    commune: text(store.commune),
    createdAt: store.createdAt ?? new Date(0),
  };
}

export function toAdminSellerListItem(
  user: AdminSellerUserSource,
  store: AdminSellerStoreSource | null | undefined,
): AdminSellerListItemDto {
  return {
    id: String(user._id ?? user.id ?? ''),
    fullName: user.fullName ?? '',
    email: user.email ?? '',
    phoneNumber: text(user.phoneNumber),
    role: 'VENDOR',
    isActive: user.isActive ?? true,
    createdAt: user.createdAt ?? new Date(0),
    lastLogin: user.lastLogin ?? null,
    store: toAdminSellerStoreSummary(store),
  };
}

/** Whitelisted detail projection. Never returns password, refresh tokens or session state. */
export function toAdminSellerDetailSeller(
  user: AdminSellerUserSource,
): AdminSellerDetailDto {
  return {
    id: String(user._id ?? user.id ?? ''),
    fullName: user.fullName ?? '',
    email: user.email ?? '',
    phoneNumber: text(user.phoneNumber),
    role: 'VENDOR',
    isActive: user.isActive ?? true,
    profileImage: text(user.profileImage),
    address: toAddress(user.address),
    createdAt: user.createdAt ?? new Date(0),
    updatedAt: user.updatedAt ?? user.createdAt ?? new Date(0),
    lastLogin: user.lastLogin ?? null,
  };
}

export function toAdminSellerMembership(
  member: AdminSellerMembershipSource,
  store: { storeName?: string; storeSlug?: string } | null | undefined,
): AdminSellerMembershipDto {
  return {
    id: String(member._id ?? ''),
    storeId: String(member.storeId ?? ''),
    storeName: store?.storeName ?? '',
    storeSlug: store?.storeSlug ?? '',
    role: member.role as AdminSellerMembershipRole,
    status: 'active',
    joinedAt: member.joinedAt ?? null,
  };
}
