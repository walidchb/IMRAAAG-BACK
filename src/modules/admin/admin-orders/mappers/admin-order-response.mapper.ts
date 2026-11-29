import {
  ORDER_STATUS_TRANSITIONS,
  OrderStatus,
  StatusConfig,
} from '../../../../common/constants/order-statuses.const';
import type { DeliveryStatusView } from '../../../delivery/delivery-status/delivery-status-query.service';

export interface AdminOrderStatusDto {
  slug: string;
  displayName: string;
  nameEn: string;
  nameFr: string;
  nameAr: string;
  color: string;
  sortOrder: number;
}

export interface AdminOrderStatusLookup {
  bySlug: Map<string, AdminOrderStatusDto>;
  all: AdminOrderStatusDto[];
  transitions: Record<string, string[]>;
}

export interface AdminOrderWilayaDto {
  code: string;
  name: string | null;
  arName: string | null;
}

export interface AdminOrderCommuneDto {
  id: string;
  name: string | null;
  arName: string | null;
  postCode: string | null;
}

export interface AdminOrderStoreDto {
  id: string;
  storeName: string;
  storeSlug: string;
}

export interface AdminOrderSellerDto {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
}

export interface AdminOrderListCustomerDto {
  name: string;
  phone: string;
  wilaya: AdminOrderWilayaDto | null;
  commune: AdminOrderCommuneDto | null;
}

export interface AdminOrderDetailCustomerDto extends AdminOrderListCustomerDto {
  email: string | null;
  address: string | null;
  note: string | null;
}

export interface AdminOrderItemVariantOptionDto {
  optionKey: string;
  optionName: string;
  value: string;
  valueName: string;
}

export interface AdminOrderItemDto {
  lineId: string | null;
  productId: string | null;
  productName: string;
  variantId: string | null;
  variantLabel: string | null;
  variantOptions: AdminOrderItemVariantOptionDto[];
  sku: string | null;
  quantity: number;
  unitPrice: number;
  originalPrice: number | null;
  lineTotal: number;
  image: string | null;
  isBundleComponent: boolean;
}

export interface AdminOrderBundleContentDto {
  lineId: string;
  productId: string | null;
  variantId: string | null;
  productName: string;
  variantLabel: string | null;
  sku: string | null;
  image: string | null;
  quantityPerBox: number;
  referenceUnitPrice: number;
}

export interface AdminOrderBundleDto {
  bundleId: string;
  bundleGroupId: string;
  slug: string | null;
  nameEn: string;
  nameAr: string;
  nameFr: string;
  image: string | null;
  price: number;
  requiredQuantity: number;
  quantity: number;
  lineTotal: number;
  referenceTotal: number;
  savings: number;
  contents: AdminOrderBundleContentDto[];
}

export interface AdminOrderPricingDto {
  subtotal: number;
  customFinalPrice: number;
  priceAdjustment: number;
}

export interface AdminOrderDeliveryDto {
  companyId: string | null;
  companyName: string | null;
  parcelId: string | null;
  deliveryStatus: string | null;
  deliveryError: string | null;
  shippingMethod: string;
  stopDeskCode: string | null;
  bureau: string | null;
  dhdCommune: Record<string, unknown> | null;
  noestCommune: Record<string, unknown> | null;
  confirmedAt: string | null;
  dispatchedAt: string | null;
  cancelledAt: string | null;
  carrier: DeliveryStatusView | null;
}

export interface AdminOrderHistoryEntryDto {
  status: AdminOrderStatusDto;
  date: string | null;
  user: string | null;
}

/** Everything a list item and a detail share. */
export interface AdminOrderBaseDto {
  id: string;
  orderNo: string;
  storeId: string | null;
  vendorEmail: string;
  store: AdminOrderStoreDto | null;
  seller: AdminOrderSellerDto | null;
  itemCount: number;
  bundleCount: number;
  total: number;
  paymentMethod: string;
  deliveryCompanyId: string | null;
  deliveryCompanyName: string | null;
  deliveryStatus: string | null;
  hasParcel: boolean;
  source: 'ONLINE' | 'POS' | 'MANUAL';
  shippingMethod: string;
  status: AdminOrderStatusDto;
  availableTransitions: AdminOrderStatusDto[];
  createdAt: string | null;
  date: string | null;
  updatedAt: string | null;
  isArchived: boolean;
  archivedAt: string | null;
}

export interface AdminOrderListItemDto extends AdminOrderBaseDto {
  customer: AdminOrderListCustomerDto;
}

export interface AdminOrderDetailDto extends AdminOrderBaseDto {
  customer: AdminOrderDetailCustomerDto;
  items: AdminOrderItemDto[];
  bundles: AdminOrderBundleDto[];
  pricing: AdminOrderPricingDto | null;
  shippingFee: number;
  delivery: AdminOrderDeliveryDto;
  history: AdminOrderHistoryEntryDto[];
  createdBy: string | null;
  confirmedBy: string | null;
  dispatchedBy: string | null;
  cancelledBy: string | null;
  archivedBy: string | null;
}

export interface AdminOrderLookupsResponse {
  statuses: AdminOrderStatusDto[];
  transitions: Record<string, string[]>;
  sources: Array<'ONLINE' | 'MANUAL' | 'POS'>;
  paymentMethods: Array<'COD' | 'CASH'>;
  carriers: Array<{ id: string; name: string; displayName: string; isActive: boolean }>;
  wilayas: Array<{ code: string; name: string; arName: string | null }>;
}

export interface AdminOrderCommuneOptionDto {
  id: string;
  postCode: string;
  name: string;
  arName: string | null;
}

/* ---------------------------------------------------------------------------- *
 * Lean sources (subset of the stored documents this mapper reads)
 * ---------------------------------------------------------------------------- */

export interface AdminOrderStoreSource {
  _id?: unknown;
  storeName?: string;
  storeSlug?: string;
  vendorId?: unknown;
  vendorEmail?: string;
}

export interface AdminOrderSellerSource {
  _id?: unknown;
  fullName?: string;
  email?: string;
  phoneNumber?: string | null;
}

export interface AdminOrderWilayaSource {
  code?: string;
  name?: string;
  ar_name?: string;
}

export interface AdminOrderCommuneSource {
  _id?: unknown;
  post_code?: string;
  name?: string;
  ar_name?: string;
}

interface StoredItem {
  productId?: string;
  productName?: string;
  quantity?: number;
  price?: number;
  originalPrice?: number | null;
  variantDetails?: string;
  lineId?: string;
  variantId?: string;
  sku?: string;
  bundleGroupId?: string;
  variantSnapshot?: {
    options?: Array<{
      optionKey?: string;
      optionName?: string;
      value?: string;
      valueName?: string;
    }>;
    label?: string;
  };
  image?: string;
}

interface StoredBundle {
  bundleId?: string;
  bundleGroupId?: string;
  slug?: string;
  nameEn?: string;
  nameAr?: string;
  nameFr?: string;
  image?: string;
  price?: number;
  requiredQuantity?: number;
  quantity?: number;
  lineTotal?: number;
  referenceTotal?: number;
  savings?: number;
  contents?: Array<{
    lineId?: string;
    productId?: string;
    variantId?: string;
    productName?: string;
    variantLabel?: string;
    sku?: string;
    image?: string;
    quantityPerBox?: number;
    referenceUnitPrice?: number;
  }>;
}

export interface AdminOrderSource {
  _id?: unknown;
  id?: unknown;
  orderNo?: string;
  storeId?: unknown;
  vendorEmail?: string;
  customer?: {
    name?: string;
    phone?: string;
    email?: string;
    wilaya?: string;
    commune?: string;
    address?: string;
    note?: string;
  } | null;
  items?: StoredItem[];
  bundles?: StoredBundle[];
  total?: number;
  pricing?: { subtotal?: number; customFinalPrice?: number; priceAdjustment?: number } | null;
  status?: unknown;
  paymentMethod?: string;
  shippingMethod?: string;
  bureau?: string;
  shippingFee?: number;
  deliveryCompanyId?: string;
  deliveryParcelId?: string;
  deliveryStatus?: string;
  deliveryError?: string;
  stopDeskCode?: string;
  dhdCommune?: Record<string, unknown> | null;
  noestCommune?: Record<string, unknown> | null;
  source?: string;
  createdAt?: Date | string;
  date?: Date | string;
  updatedAt?: Date | string;
  confirmedAt?: Date | string;
  dispatchedAt?: Date | string;
  cancelledAt?: Date | string;
  createdBy?: string;
  confirmedBy?: string;
  dispatchedBy?: string;
  cancelledBy?: string;
  isArchived?: boolean;
  archivedAt?: Date | string | null;
  archivedBy?: string | null;
  history?: Array<{ status?: unknown; date?: Date | string; user?: string }>;
}

export interface AdminOrderEnrichment {
  storesById: Map<string, AdminOrderStoreSource>;
  storesByEmail: Map<string, AdminOrderStoreSource>;
  sellersById: Map<string, AdminOrderSellerSource>;
  sellersByEmail: Map<string, AdminOrderSellerSource>;
  carriers: Map<string, string>;
  wilayas: Map<string, AdminOrderWilayaSource>;
  communesById: Map<string, AdminOrderCommuneSource>;
  communesByPostCode: Map<string, AdminOrderCommuneSource>;
  communesByName: Map<string, AdminOrderCommuneSource>;
}

/* ---------------------------------------------------------------------------- *
 * Status catalogue
 * ---------------------------------------------------------------------------- */

const FALLBACK_STATUS_ORDER: Array<{ slug: string; color: string }> = [
  { slug: OrderStatus.PLACED, color: 'amber' },
  { slug: OrderStatus.CONFIRMED, color: 'blue' },
  { slug: OrderStatus.DISPATCHED, color: 'gold' },
  { slug: OrderStatus.IN_TRANSIT, color: 'purple' },
  { slug: OrderStatus.DELIVERED, color: 'emerald' },
  { slug: OrderStatus.CANCELLED, color: 'red' },
  { slug: OrderStatus.RETURNED, color: 'rose' },
];

function fallbackStatuses(): StatusConfig[] {
  return FALLBACK_STATUS_ORDER.map((entry, index) => ({
    _id: entry.slug,
    slug: entry.slug,
    displayName: entry.slug,
    nameEn: entry.slug,
    nameFr: entry.slug,
    nameAr: entry.slug,
    color: entry.color,
    sortOrder: index + 1,
  }));
}

export function buildStatusLookup(catalogue: StatusConfig[]): AdminOrderStatusLookup {
  const source = Array.isArray(catalogue) && catalogue.length > 0 ? catalogue : fallbackStatuses();
  const bySlug = new Map<string, AdminOrderStatusDto>();
  const all: AdminOrderStatusDto[] = [];
  for (const status of source) {
    const dto: AdminOrderStatusDto = {
      slug: status.slug,
      displayName: status.displayName || status.slug,
      nameEn: status.nameEn || status.slug,
      nameFr: status.nameFr || status.slug,
      nameAr: status.nameAr || status.slug,
      color: status.color || 'zinc',
      sortOrder: typeof status.sortOrder === 'number' ? status.sortOrder : 0,
    };
    bySlug.set(dto.slug, dto);
    all.push(dto);
  }
  all.sort((a, b) => a.sortOrder - b.sortOrder);
  return { bySlug, all, transitions: ORDER_STATUS_TRANSITIONS };
}

function syntheticStatus(slug: string): AdminOrderStatusDto {
  return {
    slug,
    displayName: slug,
    nameEn: slug,
    nameFr: slug,
    nameAr: slug,
    color: 'zinc',
    sortOrder: 99,
  };
}

function pickString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/** The slug of a status that may be an embedded snapshot object or a legacy bare string. */
export function statusSlugOf(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') {
    const slug = (raw as Record<string, unknown>).slug;
    if (typeof slug === 'string') return slug;
  }
  return '';
}

/** Normalises an order status (snapshot object or legacy string) to the DTO. */
export function resolveStatus(
  raw: unknown,
  lookup: AdminOrderStatusLookup,
): AdminOrderStatusDto {
  const slug = statusSlugOf(raw);
  const base = lookup.bySlug.get(slug) ?? syntheticStatus(slug);
  if (raw && typeof raw === 'object') {
    const snapshot = raw as Record<string, unknown>;
    return {
      slug,
      displayName: pickString(snapshot.displayName) ?? base.displayName,
      nameEn: pickString(snapshot.nameEn) ?? base.nameEn,
      nameFr: pickString(snapshot.nameFr) ?? base.nameFr,
      nameAr: pickString(snapshot.nameAr) ?? base.nameAr,
      color: pickString(snapshot.color) ?? base.color,
      sortOrder:
        typeof snapshot.sortOrder === 'number' ? snapshot.sortOrder : base.sortOrder,
    };
  }
  return base;
}

/**
 * The transitions the admin UI may offer for this order (Section 5.2 of the plan):
 * the vendor transition map, minus the POS-only `delivered -> returned` edge for online
 * orders, and nothing at all for archived orders.
 */
export function availableTransitions(
  raw: unknown,
  source: string | null | undefined,
  isArchived: boolean,
  lookup: AdminOrderStatusLookup,
): AdminOrderStatusDto[] {
  if (isArchived) return [];
  const current = statusSlugOf(raw);
  const allowed = lookup.transitions[current] ?? [];
  return allowed
    .filter((target) => target !== OrderStatus.RETURNED || source === 'POS')
    .map((target) => lookup.bySlug.get(target) ?? syntheticStatus(target));
}

/* ---------------------------------------------------------------------------- *
 * Helpers
 * ---------------------------------------------------------------------------- */

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normaliseSource(value: unknown): 'ONLINE' | 'POS' | 'MANUAL' {
  return value === 'POS' || value === 'MANUAL' ? value : 'ONLINE';
}

function itemCountOf(items: StoredItem[] | undefined): number {
  return (items ?? []).reduce((sum, item) => sum + toNumber(item.quantity), 0);
}

function bundleCountOf(bundles: StoredBundle[] | undefined): number {
  return (bundles ?? []).reduce((sum, bundle) => sum + toNumber(bundle.quantity), 0);
}

function resolveStore(
  order: AdminOrderSource,
  enrichment: AdminOrderEnrichment,
): AdminOrderStoreSource | null {
  const storeId = order.storeId != null ? String(order.storeId) : '';
  if (storeId) {
    const byId = enrichment.storesById.get(storeId);
    if (byId) return byId;
  }
  const email = order.vendorEmail?.trim().toLowerCase();
  if (email) return enrichment.storesByEmail.get(email) ?? null;
  return null;
}

function resolveSeller(
  order: AdminOrderSource,
  store: AdminOrderStoreSource | null,
  enrichment: AdminOrderEnrichment,
): AdminOrderSellerSource | null {
  if (store) {
    const vendorId = store.vendorId != null ? String(store.vendorId) : '';
    const byId = vendorId ? enrichment.sellersById.get(vendorId) : undefined;
    if (byId) return byId;
    const vendorEmail = store.vendorEmail?.trim().toLowerCase();
    const byEmail = vendorEmail ? enrichment.sellersByEmail.get(vendorEmail) : undefined;
    if (byEmail) return byEmail;
  }
  const email = order.vendorEmail?.trim().toLowerCase();
  return email ? enrichment.sellersByEmail.get(email) ?? null : null;
}

function toStoreDto(store: AdminOrderStoreSource | null): AdminOrderStoreDto | null {
  if (!store) return null;
  return {
    id: String(store._id ?? ''),
    storeName: store.storeName ?? '',
    storeSlug: store.storeSlug ?? '',
  };
}

function toSellerDto(seller: AdminOrderSellerSource | null): AdminOrderSellerDto | null {
  if (!seller) return null;
  return {
    id: String(seller._id ?? ''),
    fullName: seller.fullName ?? '',
    email: seller.email ?? '',
    phoneNumber: text(seller.phoneNumber),
  };
}

function resolveWilaya(
  code: string | null,
  enrichment: AdminOrderEnrichment,
): AdminOrderWilayaDto | null {
  if (!code) return null;
  const found = enrichment.wilayas.get(code);
  return { code, name: found?.name ?? null, arName: found?.ar_name ?? null };
}

function resolveCommune(
  value: string | null,
  enrichment: AdminOrderEnrichment,
): AdminOrderCommuneDto | null {
  if (!value) return null;
  const found =
    enrichment.communesById.get(value) ??
    enrichment.communesByPostCode.get(value) ??
    enrichment.communesByName.get(value) ??
    null;
  return {
    id: value,
    name: found?.name ?? null,
    arName: found?.ar_name ?? null,
    postCode: found?.post_code ?? null,
  };
}

function carrierName(
  companyId: string | null,
  enrichment: AdminOrderEnrichment,
): string | null {
  if (!companyId) return null;
  return enrichment.carriers.get(companyId) ?? null;
}

function baseFields(
  order: AdminOrderSource,
  status: AdminOrderStatusDto,
  transitions: AdminOrderStatusDto[],
  enrichment: AdminOrderEnrichment,
): AdminOrderBaseDto {
  const storeSource = resolveStore(order, enrichment);
  const sellerSource = resolveSeller(order, storeSource, enrichment);
  const companyId = text(order.deliveryCompanyId);
  const isArchived = order.isArchived === true;
  return {
    id: String(order._id ?? order.id ?? ''),
    orderNo: order.orderNo ?? '',
    storeId: order.storeId != null ? String(order.storeId) : null,
    vendorEmail: order.vendorEmail ?? '',
    store: toStoreDto(storeSource),
    seller: toSellerDto(sellerSource),
    itemCount: itemCountOf(order.items),
    bundleCount: bundleCountOf(order.bundles),
    total: toNumber(order.total),
    paymentMethod: order.paymentMethod ?? 'COD',
    deliveryCompanyId: companyId,
    deliveryCompanyName: carrierName(companyId, enrichment),
    deliveryStatus: text(order.deliveryStatus),
    hasParcel: Boolean(text(order.deliveryParcelId)),
    source: normaliseSource(order.source),
    shippingMethod: order.shippingMethod ?? '',
    status,
    availableTransitions: transitions,
    createdAt: toIso(order.createdAt),
    date: toIso(order.date),
    updatedAt: toIso(order.updatedAt),
    isArchived,
    archivedAt: toIso(order.archivedAt),
  };
}

/* ---------------------------------------------------------------------------- *
 * Public builders
 * ---------------------------------------------------------------------------- */

export function toAdminOrderListItem(
  order: AdminOrderSource,
  lookup: AdminOrderStatusLookup,
  enrichment: AdminOrderEnrichment,
): AdminOrderListItemDto {
  const status = resolveStatus(order.status, lookup);
  const isArchived = order.isArchived === true;
  const transitions = availableTransitions(order.status, order.source, isArchived, lookup);
  const customer = order.customer ?? {};
  return {
    ...baseFields(order, status, transitions, enrichment),
    customer: {
      name: customer.name ?? '',
      phone: customer.phone ?? '',
      wilaya: resolveWilaya(text(customer.wilaya), enrichment),
      commune: resolveCommune(text(customer.commune), enrichment),
    },
  };
}

function toItems(items: StoredItem[] | undefined): AdminOrderItemDto[] {
  return (items ?? []).map((item) => {
    const quantity = toNumber(item.quantity);
    const unitPrice = toNumber(item.price);
    const options = (item.variantSnapshot?.options ?? [])
      .filter((option) => option && typeof option === 'object')
      .map((option) => ({
        optionKey: option.optionKey ?? '',
        optionName: option.optionName ?? '',
        value: option.value ?? '',
        valueName: option.valueName ?? '',
      }));
    return {
      lineId: text(item.lineId),
      productId: text(item.productId),
      productName: item.productName ?? '',
      variantId: text(item.variantId),
      variantLabel: text(item.variantSnapshot?.label) ?? text(item.variantDetails),
      variantOptions: options,
      sku: text(item.sku),
      quantity,
      unitPrice,
      originalPrice:
        typeof item.originalPrice === 'number' ? item.originalPrice : null,
      lineTotal: unitPrice * quantity,
      image: text(item.image),
      isBundleComponent: Boolean(text(item.bundleGroupId)),
    };
  });
}

function toBundles(bundles: StoredBundle[] | undefined): AdminOrderBundleDto[] {
  return (bundles ?? []).map((bundle) => ({
    bundleId: bundle.bundleId ?? '',
    bundleGroupId: bundle.bundleGroupId ?? '',
    slug: text(bundle.slug),
    nameEn: bundle.nameEn ?? '',
    nameAr: bundle.nameAr ?? '',
    nameFr: bundle.nameFr ?? '',
    image: text(bundle.image),
    price: toNumber(bundle.price),
    requiredQuantity: toNumber(bundle.requiredQuantity),
    quantity: toNumber(bundle.quantity),
    lineTotal: toNumber(bundle.lineTotal),
    referenceTotal: toNumber(bundle.referenceTotal),
    savings: toNumber(bundle.savings),
    contents: (bundle.contents ?? []).map((content) => ({
      lineId: content.lineId ?? '',
      productId: text(content.productId),
      variantId: text(content.variantId),
      productName: content.productName ?? '',
      variantLabel: text(content.variantLabel),
      sku: text(content.sku),
      image: text(content.image),
      quantityPerBox: toNumber(content.quantityPerBox),
      referenceUnitPrice: toNumber(content.referenceUnitPrice),
    })),
  }));
}

export function toAdminOrderDetail(
  order: AdminOrderSource,
  lookup: AdminOrderStatusLookup,
  enrichment: AdminOrderEnrichment,
  carrier: DeliveryStatusView | null,
): AdminOrderDetailDto {
  const status = resolveStatus(order.status, lookup);
  const isArchived = order.isArchived === true;
  const transitions = availableTransitions(order.status, order.source, isArchived, lookup);
  const customer = order.customer ?? {};
  const companyId = text(order.deliveryCompanyId);

  return {
    ...baseFields(order, status, transitions, enrichment),
    customer: {
      name: customer.name ?? '',
      phone: customer.phone ?? '',
      email: text(customer.email),
      wilaya: resolveWilaya(text(customer.wilaya), enrichment),
      commune: resolveCommune(text(customer.commune), enrichment),
      address: text(customer.address),
      note: text(customer.note),
    },
    items: toItems(order.items),
    bundles: toBundles(order.bundles),
    pricing: order.pricing
      ? {
          subtotal: toNumber(order.pricing.subtotal),
          customFinalPrice: toNumber(order.pricing.customFinalPrice),
          priceAdjustment: toNumber(order.pricing.priceAdjustment),
        }
      : null,
    shippingFee: toNumber(order.shippingFee),
    delivery: {
      companyId,
      companyName: carrierName(companyId, enrichment),
      parcelId: text(order.deliveryParcelId),
      deliveryStatus: text(order.deliveryStatus),
      deliveryError: text(order.deliveryError),
      shippingMethod: order.shippingMethod ?? '',
      stopDeskCode: text(order.stopDeskCode),
      bureau: text(order.bureau),
      dhdCommune: order.dhdCommune ?? null,
      noestCommune: order.noestCommune ?? null,
      confirmedAt: toIso(order.confirmedAt),
      dispatchedAt: toIso(order.dispatchedAt),
      cancelledAt: toIso(order.cancelledAt),
      carrier,
    },
    history: (order.history ?? []).map((entry) => ({
      status: resolveStatus(entry.status, lookup),
      date: toIso(entry.date),
      user: text(entry.user),
    })),
    createdBy: text(order.createdBy),
    confirmedBy: text(order.confirmedBy),
    dispatchedBy: text(order.dispatchedBy),
    cancelledBy: text(order.cancelledBy),
    archivedBy: text(order.archivedBy),
  };
}
