import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Order, OrderDocument } from '../../orders/schemas/order.schema';
import { Store, StoreDocument } from '../../stores/schemas/store.schema';
import { User, UserDocument } from '../../users/schemas/user.schema';
import {
  DeliveryCompany,
  DeliveryCompanyDocument,
} from '../../delivery/schemas/delivery-company.schema';
import { Commune, CommuneDocument } from '../../territories/schemas/commune.schema';
import { Admin, AdminDocument } from '../schemas/admin.schema';
import { OrderStatusesService } from '../../orders/order-statuses.service';
import { OrdersService, type RequestUser } from '../../orders/orders.service';
import { TerritoriesService } from '../../territories/territories.service';
import { DeliveryStatusQueryService } from '../../delivery/delivery-status/delivery-status-query.service';
import { Role } from '../../../common/constants/roles.enum';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';
import type { AdminPrincipal } from '../decorators/current-admin.decorator';
import { AdminOrderQueryDto } from './dto/admin-order-query.dto';
import { UpdateAdminOrderStatusDto } from './dto/update-admin-order-status.dto';
import {
  AdminOrderCommuneOptionDto,
  AdminOrderDetailDto,
  AdminOrderEnrichment,
  AdminOrderListItemDto,
  AdminOrderLookupsResponse,
  AdminOrderSellerSource,
  AdminOrderSource,
  AdminOrderStatusLookup,
  AdminOrderStoreSource,
  AdminOrderCommuneSource,
  AdminOrderWilayaSource,
  buildStatusLookup,
  statusSlugOf,
  toAdminOrderDetail,
  toAdminOrderListItem,
} from './mappers/admin-order-response.mapper';
import { ORDER_SOURCE_VALUES } from '../../../common/constants/order-sources.const';

const ORDER_LIST_PROJECTION = [
  '_id',
  'orderNo',
  'storeId',
  'vendorEmail',
  'customer.name',
  'customer.phone',
  'customer.wilaya',
  'customer.commune',
  'total',
  'paymentMethod',
  'deliveryCompanyId',
  'deliveryParcelId',
  'deliveryStatus',
  'source',
  'shippingMethod',
  'status',
  'createdAt',
  'date',
  'updatedAt',
  'isArchived',
  'archivedAt',
  'items.quantity',
  'bundles.quantity',
].join(' ');

const STORE_SEARCH_PROJECTION = '_id storeName storeSlug vendorId vendorEmail';
const STORE_LOOKUP_PROJECTION = '_id storeName storeSlug vendorId vendorEmail';
const USER_SEARCH_PROJECTION = '_id fullName email phoneNumber';
const CARRIER_PROJECTION = 'slug name displayName isActive';
const COMMUNE_PROJECTION = '_id post_code name ar_name';

const SEARCH_EXPANSION_CAP = 500;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBoundary(
  raw: string | undefined,
  endOfDay: boolean,
  field: string,
): Date | null {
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

function toObjectId(value: string): Types.ObjectId | null {
  return Types.ObjectId.isValid(value) ? new Types.ObjectId(value) : null;
}

function lower(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export interface AdminOrderListResult {
  items: AdminOrderListItemDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  statusCounts: Record<string, number>;
}

@Injectable()
export class AdminOrdersService {
  private readonly logger = new Logger(AdminOrdersService.name);

  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(Store.name) private readonly storeModel: Model<StoreDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Admin.name) private readonly adminModel: Model<AdminDocument>,
    @InjectModel(DeliveryCompany.name)
    private readonly companyModel: Model<DeliveryCompanyDocument>,
    @InjectModel(Commune.name) private readonly communeModel: Model<CommuneDocument>,
    private readonly orderStatusesService: OrderStatusesService,
    private readonly ordersService: OrdersService,
    private readonly territoriesService: TerritoriesService,
    private readonly deliveryStatusQueryService: DeliveryStatusQueryService,
  ) {}

  /* ---------------------------------------------------------------------- *
   * List
   * ---------------------------------------------------------------------- */

  async list(query: AdminOrderQueryDto): Promise<AdminOrderListResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    const and = await this.buildConditions(query);

    const archived = query.archived === 'true';
    const base: Record<string, any> = { isDeleted: { $ne: true } };
    base.isArchived = archived ? true : { $ne: true };

    const countFilter: Record<string, any> = and.length ? { ...base, $and: and } : base;

    const listAnd = [...and];
    if (query.status) {
      listAnd.push({ $or: [{ 'status.slug': query.status }, { status: query.status }] });
    }
    const listFilter: Record<string, any> = listAnd.length
      ? { ...base, $and: listAnd }
      : base;

    const sortField = query.sort ?? 'createdAt';
    const direction: 1 | -1 = query.order === 'asc' ? 1 : -1;
    const sort: Record<string, 1 | -1> = { [sortField]: direction, _id: direction };

    const [docs, total, countRows] = await Promise.all([
      this.orderModel
        .find(listFilter)
        .select(ORDER_LIST_PROJECTION)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.orderModel.countDocuments(listFilter).exec(),
      this.orderModel
        .aggregate([
          { $match: countFilter },
          {
            $group: {
              _id: { $ifNull: ['$status.slug', '$status'] },
              count: { $sum: 1 },
            },
          },
        ])
        .exec(),
    ]);

    const lookup = await this.buildLookup();
    const orders = docs as unknown as AdminOrderSource[];
    const enrichment = await this.buildEnrichment(orders);

    const statusCounts: Record<string, number> = { all: 0 };
    for (const status of lookup.all) statusCounts[status.slug] = 0;
    for (const row of countRows as Array<{ _id?: unknown; count?: number }>) {
      const slug = typeof row._id === 'string' ? row._id : '';
      if (!slug) continue;
      const count = Number(row.count) || 0;
      statusCounts[slug] = (statusCounts[slug] ?? 0) + count;
      statusCounts.all += count;
    }

    return {
      items: orders.map((order) => toAdminOrderListItem(order, lookup, enrichment)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      statusCounts,
    };
  }

  private async buildConditions(query: AdminOrderQueryDto): Promise<Record<string, any>[]> {
    const and: Record<string, any>[] = [];
    const empty = { _id: { $in: [] } };

    if (query.storeId) {
      const storeId = toObjectId(query.storeId);
      const store = storeId
        ? ((await this.storeModel
            .findOne({ _id: storeId })
            .select('_id vendorEmail')
            .lean()
            .exec()) as AdminOrderStoreSource | null)
        : null;
      if (!store) {
        and.push(empty);
      } else {
        const branches: Record<string, any>[] = [
          { storeId: { $in: [storeId, query.storeId] } },
        ];
        if (store.vendorEmail) branches.push({ vendorEmail: store.vendorEmail });
        and.push({ $or: branches });
      }
    }

    if (query.sellerId) {
      const sellerId = toObjectId(query.sellerId);
      const seller = sellerId
        ? ((await this.userModel
            .findOne({ _id: sellerId, role: Role.VENDOR })
            .select('_id email')
            .lean()
            .exec()) as { _id?: unknown; email?: string } | null)
        : null;
      if (!seller) {
        and.push(empty);
      } else {
        const store = await this.findOwnedStore(query.sellerId, seller.email);
        const branches: Record<string, any>[] = [];
        if (store) {
          const storeObjectId = toObjectId(String(store._id ?? ''));
          if (storeObjectId) {
            branches.push({ storeId: { $in: [storeObjectId, String(store._id)] } });
          }
          if (store.vendorEmail) branches.push({ vendorEmail: store.vendorEmail });
        }
        if (seller.email) branches.push({ vendorEmail: seller.email });
        and.push(branches.length ? { $or: branches } : empty);
      }
    }

    if (query.source) and.push({ source: query.source });
    if (query.paymentMethod) and.push({ paymentMethod: query.paymentMethod });
    if (query.deliveryCompanyId) and.push({ deliveryCompanyId: query.deliveryCompanyId });

    if (query.wilaya) {
      const values = new Set<string>([query.wilaya]);
      const wilayas = await this.territoriesService.getWilayas();
      const match = (wilayas as unknown as AdminOrderWilayaSource[]).find(
        (wilaya) =>
          String(wilaya.code) === query.wilaya ||
          wilaya.name === query.wilaya ||
          wilaya.ar_name === query.wilaya,
      );
      if (match) {
        if (match.code) values.add(String(match.code));
        if (match.name) values.add(match.name);
        if (match.ar_name) values.add(match.ar_name);
      }
      and.push({ 'customer.wilaya': { $in: [...values].filter(Boolean) } });
    }

    if (query.commune) {
      const values = new Set<string>([query.commune]);
      const communeId = toObjectId(query.commune);
      const commune = communeId
        ? ((await this.communeModel
            .findById(communeId)
            .select(COMMUNE_PROJECTION)
            .lean()
            .exec()) as AdminOrderCommuneSource | null)
        : ((await this.communeModel
            .findOne({ $or: [{ post_code: query.commune }, { name: query.commune }] })
            .select(COMMUNE_PROJECTION)
            .lean()
            .exec()) as AdminOrderCommuneSource | null);
      if (commune) {
        if (commune._id) values.add(String(commune._id));
        if (commune.post_code) values.add(commune.post_code);
        if (commune.name) values.add(commune.name);
        if (commune.ar_name) values.add(commune.ar_name);
      }
      and.push({ 'customer.commune': { $in: [...values].filter(Boolean) } });
    }

    if (query.minTotal != null || query.maxTotal != null) {
      const min = query.minTotal;
      const max = query.maxTotal;
      if (min != null && max != null && min > max) {
        throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field: 'total' });
      }
      const range: Record<string, number> = {};
      if (min != null) range.$gte = min;
      if (max != null) range.$lte = max;
      and.push({ total: range });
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
      and.push({ createdAt: range });
    }

    const term = query.search?.trim();
    if (term) {
      const searchBranches = await this.buildSearchBranches(term);
      and.push({ $or: searchBranches });
    }

    return and;
  }

  /**
   * Order fields first, then the store/seller name expansion through existing relationships.
   * The expansion is capped so an unbounded `$in` can never be produced.
   */
  private async buildSearchBranches(term: string): Promise<Record<string, any>[]> {
    const regex = new RegExp(escapeRegex(term), 'i');
    const branches: Record<string, any>[] = [
      { orderNo: regex },
      { 'customer.name': regex },
      { 'customer.phone': regex },
    ];
    if (Types.ObjectId.isValid(term)) {
      branches.push({ _id: new Types.ObjectId(term) });
    }

    const storeIds = new Set<string>();
    const emails = new Set<string>();

    const matchedStores = (await this.storeModel
      .find({
        $or: [
          { storeName: regex },
          { storeSlug: regex },
          { vendorEmail: regex },
          { contactEmail: regex },
          { contactPhone: regex },
        ],
      })
      .select('_id vendorEmail')
      .limit(SEARCH_EXPANSION_CAP)
      .lean()
      .exec()) as Array<{ _id?: unknown; vendorEmail?: string }>;

    for (const store of matchedStores) {
      if (store._id) storeIds.add(String(store._id));
      const email = lower(store.vendorEmail);
      if (email) emails.add(email);
    }

    const matchedUsers = (await this.userModel
      .find({ $or: [{ fullName: regex }, { email: regex }, { phoneNumber: regex }] })
      .select(USER_SEARCH_PROJECTION)
      .limit(SEARCH_EXPANSION_CAP)
      .lean()
      .exec()) as AdminOrderSellerSource[];

    if (matchedUsers.length > 0) {
      const objectIds = matchedUsers
        .map((user) => toObjectId(String(user._id ?? '')))
        .filter((id): id is Types.ObjectId => id !== null);
      const stringIds = matchedUsers.map((user) => String(user._id ?? '')).filter(Boolean);
      const ownerBranches: Record<string, any>[] = [];
      if (objectIds.length > 0) {
        ownerBranches.push({ vendorId: { $in: [...objectIds, ...stringIds] } });
      }
      const userEmails = matchedUsers
        .map((user) => lower(user.email))
        .filter(Boolean);
      if (userEmails.length > 0) {
        ownerBranches.push({ vendorEmail: { $in: userEmails } });
      }
      if (ownerBranches.length > 0) {
        const ownedStores = (await this.storeModel
          .find(ownerBranches.length === 1 ? ownerBranches[0] : { $or: ownerBranches })
          .select('_id vendorEmail')
          .limit(SEARCH_EXPANSION_CAP)
          .lean()
          .exec()) as Array<{ _id?: unknown; vendorEmail?: string }>;
        for (const store of ownedStores) {
          if (store._id) storeIds.add(String(store._id));
          const email = lower(store.vendorEmail);
          if (email) emails.add(email);
        }
      }
    }

    if (storeIds.size > 0) {
      const objectIds = [...storeIds]
        .map((id) => toObjectId(id))
        .filter((id): id is Types.ObjectId => id !== null);
      const stringIds = [...storeIds];
      branches.push({ storeId: { $in: [...objectIds, ...stringIds] } });
    }
    if (emails.size > 0) {
      branches.push({ vendorEmail: { $in: [...emails] } });
    }

    return branches;
  }

  /* ---------------------------------------------------------------------- *
   * Detail
   * ---------------------------------------------------------------------- */

  async get(id: string): Promise<AdminOrderDetailDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(AppErrorCode.ORDER_NOT_FOUND, { id });
    }
    const order = (await this.orderModel
      .findOne({ _id: id, isDeleted: { $ne: true } })
      .lean()
      .exec()) as unknown as AdminOrderSource | null;
    if (!order) {
      throw new AppException(AppErrorCode.ORDER_NOT_FOUND, { id });
    }

    const lookup = await this.buildLookup();
    const enrichment = await this.buildEnrichment([order]);
    const carrier = await this.loadCarrierView(order, enrichment);

    return toAdminOrderDetail(order, lookup, enrichment, carrier);
  }

  /** Read-only carrier view. Any failure degrades to `null`; it must never break the detail. */
  private async loadCarrierView(
    order: AdminOrderSource,
    enrichment: AdminOrderEnrichment,
  ) {
    if (!order.deliveryParcelId) return null;
    const orderId = String(order._id ?? order.id ?? '');
    const storeId = order.storeId != null ? String(order.storeId) : '';
    let scopedStoreId = storeId;
    if (!scopedStoreId) {
      const email = lower(order.vendorEmail);
      const store = email ? enrichment.storesByEmail.get(email) : undefined;
      scopedStoreId = store ? String(store._id ?? '') : '';
    }
    if (!scopedStoreId) return null;

    try {
      return await this.deliveryStatusQueryService.getOrderView(
        scopedStoreId,
        orderId,
        order.vendorEmail ?? null,
      );
    } catch (error) {
      this.logger.warn(
        `[ADMIN_ORDER_CARRIER_VIEW] order=${orderId} failed: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return null;
    }
  }

  /* ---------------------------------------------------------------------- *
   * Lookups
   * ---------------------------------------------------------------------- */

  async getLookups(): Promise<AdminOrderLookupsResponse> {
    const [catalogue, companies, wilayas] = await Promise.all([
      this.orderStatusesService.getAll(),
      this.companyModel
        .find({})
        .select(CARRIER_PROJECTION)
        .sort({ displayName: 1 })
        .lean()
        .exec(),
      this.territoriesService.getWilayas(),
    ]);

    const lookup = buildStatusLookup(catalogue);

    return {
      statuses: lookup.all,
      transitions: lookup.transitions,
      sources: ORDER_SOURCE_VALUES as Array<'ONLINE' | 'MANUAL' | 'POS'>,
      paymentMethods: ['COD', 'CASH'],
      carriers: (companies as unknown as Array<Record<string, unknown>>).map((company) => ({
        id: String(company.slug ?? ''),
        name: String(company.name ?? ''),
        displayName: String(company.displayName ?? company.name ?? ''),
        isActive: company.isActive !== false,
      })),
      wilayas: (wilayas as unknown as AdminOrderWilayaSource[])
        .map((wilaya) => ({
          code: String(wilaya.code ?? ''),
          name: wilaya.name ?? '',
          arName: wilaya.ar_name ?? null,
        }))
        .sort((a, b) => parseInt(a.code, 10) - parseInt(b.code, 10)),
    };
  }

  async getCommunes(wilayaCode?: string): Promise<AdminOrderCommuneOptionDto[]> {
    const code = wilayaCode?.trim();
    if (code && !/^\d{1,2}$/.test(code)) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, {
        field: 'wilayaCode',
      });
    }
    const communes = await this.territoriesService.getCommunes(code || undefined);
    return (communes as unknown as AdminOrderCommuneSource[])
      .map((commune) => ({
        id: String(commune._id ?? ''),
        postCode: commune.post_code ?? '',
        name: commune.name ?? '',
        arName: commune.ar_name ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /* ---------------------------------------------------------------------- *
   * Status write — the ONLY write, delegated to `OrdersService.update`
   * ---------------------------------------------------------------------- */

  async updateStatus(
    id: string,
    dto: UpdateAdminOrderStatusDto,
    admin: AdminPrincipal,
  ): Promise<AdminOrderDetailDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(AppErrorCode.ORDER_NOT_FOUND, { id });
    }

    const adminDoc = (await this.adminModel
      .findById(admin.id)
      .select('firstName lastName email')
      .lean()
      .exec()) as {
      firstName?: string;
      lastName?: string;
      email?: string;
    } | null;

    const email = adminDoc?.email || admin.email;
    const name = `${adminDoc?.firstName ?? ''} ${adminDoc?.lastName ?? ''}`.trim();
    const principal: RequestUser = {
      id: admin.id,
      email,
      role: Role.ADMIN,
      fullName: name || email,
    };

    const before = (await this.orderModel
      .findOne({ _id: id, isDeleted: { $ne: true } })
      .select('orderNo status')
      .lean()
      .exec()) as { orderNo?: string; status?: unknown } | null;

    await this.ordersService.update(
      id,
      { status: dto.status, expectedUpdatedAt: dto.expectedUpdatedAt },
      principal,
    );

    this.logger.log(
      `[ADMIN_ORDER_STATUS] order=${id} orderNo=${before?.orderNo ?? ''} from=${statusSlugOf(
        before?.status,
      )} to=${dto.status} admin=${email} (${admin.id})`,
    );

    return this.get(id);
  }

  /* ---------------------------------------------------------------------- *
   * Enrichment + shared helpers
   * ---------------------------------------------------------------------- */

  private async buildLookup(): Promise<AdminOrderStatusLookup> {
    const catalogue = await this.orderStatusesService.getAll();
    return buildStatusLookup(catalogue);
  }

  private async findOwnedStore(
    sellerId: string,
    email?: string,
  ): Promise<AdminOrderStoreSource | null> {
    const objectId = toObjectId(sellerId);
    if (objectId) {
      const byVendorId = (await this.storeModel
        .findOne({ vendorId: { $in: [objectId, sellerId] } })
        .sort({ createdAt: 1 })
        .select(STORE_LOOKUP_PROJECTION)
        .lean()
        .exec()) as AdminOrderStoreSource | null;
      if (byVendorId) return byVendorId;
    }
    const normalised = lower(email);
    if (!normalised) return null;
    return (await this.storeModel
      .findOne({ vendorEmail: normalised })
      .sort({ createdAt: 1 })
      .select(STORE_LOOKUP_PROJECTION)
      .lean()
      .exec()) as AdminOrderStoreSource | null;
  }

  /** Batch enrichment for one page — a constant handful of queries, never per row. */
  private async buildEnrichment(orders: AdminOrderSource[]): Promise<AdminOrderEnrichment> {
    const enrichment: AdminOrderEnrichment = {
      storesById: new Map(),
      storesByEmail: new Map(),
      sellersById: new Map(),
      sellersByEmail: new Map(),
      carriers: new Map(),
      wilayas: new Map(),
      communesById: new Map(),
      communesByPostCode: new Map(),
      communesByName: new Map(),
    };
    if (orders.length === 0) return enrichment;

    const storeIdStrings = new Set<string>();
    const orderEmails = new Set<string>();
    const communeIds = new Set<string>();
    const communeCodes = new Set<string>();
    const communeNames = new Set<string>();

    for (const order of orders) {
      if (order.storeId != null) storeIdStrings.add(String(order.storeId));
      const email = lower(order.vendorEmail);
      if (email) orderEmails.add(email);

      const commune = order.customer?.commune;
      if (typeof commune === 'string' && commune.trim()) {
        if (Types.ObjectId.isValid(commune)) communeIds.add(commune);
        else {
          communeCodes.add(commune);
          communeNames.add(commune);
        }
      }
    }

    const storeOr: Record<string, any>[] = [];
    const storeObjectIds = [...storeIdStrings]
      .map((id) => toObjectId(id))
      .filter((id): id is Types.ObjectId => id !== null);
    if (storeObjectIds.length > 0) storeOr.push({ _id: { $in: storeObjectIds } });
    if (orderEmails.size > 0) storeOr.push({ vendorEmail: { $in: [...orderEmails] } });

    const stores = storeOr.length
      ? ((await this.storeModel
          .find(storeOr.length === 1 ? storeOr[0] : { $or: storeOr })
          .select(STORE_LOOKUP_PROJECTION)
          .lean()
          .exec()) as AdminOrderStoreSource[])
      : [];

    const sellerIds = new Set<string>();
    const sellerEmails = new Set<string>(orderEmails);
    for (const store of stores) {
      enrichment.storesById.set(String(store._id ?? ''), store);
      const email = lower(store.vendorEmail);
      if (email) enrichment.storesByEmail.set(email, store);
      if (store.vendorId != null) sellerIds.add(String(store.vendorId));
      if (email) sellerEmails.add(email);
    }

    const userOr: Record<string, any>[] = [];
    const sellerObjectIds = [...sellerIds]
      .map((id) => toObjectId(id))
      .filter((id): id is Types.ObjectId => id !== null);
    if (sellerObjectIds.length > 0) userOr.push({ _id: { $in: sellerObjectIds } });
    if (sellerEmails.size > 0) userOr.push({ email: { $in: [...sellerEmails] } });

    if (userOr.length > 0) {
      const users = (await this.userModel
        .find(userOr.length === 1 ? userOr[0] : { $or: userOr })
        .select(USER_SEARCH_PROJECTION)
        .lean()
        .exec()) as AdminOrderSellerSource[];
      for (const user of users) {
        enrichment.sellersById.set(String(user._id ?? ''), user);
        const email = lower(user.email);
        if (email) enrichment.sellersByEmail.set(email, user);
      }
    }

    const companies = (await this.companyModel
      .find({})
      .select(CARRIER_PROJECTION)
      .lean()
      .exec()) as Array<{ slug?: string; name?: string; displayName?: string }>;
    for (const company of companies) {
      if (company.slug) {
        enrichment.carriers.set(company.slug, company.displayName || company.name || company.slug);
      }
    }

    const wilayas = (await this.territoriesService.getWilayas()) as unknown as AdminOrderWilayaSource[];
    for (const wilaya of wilayas) {
      if (wilaya.code) enrichment.wilayas.set(String(wilaya.code), wilaya);
    }

    const communeOr: Record<string, any>[] = [];
    const communeObjectIds = [...communeIds]
      .map((id) => toObjectId(id))
      .filter((id): id is Types.ObjectId => id !== null);
    if (communeObjectIds.length > 0) communeOr.push({ _id: { $in: communeObjectIds } });
    if (communeCodes.size > 0) communeOr.push({ post_code: { $in: [...communeCodes] } });
    if (communeNames.size > 0) communeOr.push({ name: { $in: [...communeNames] } });

    if (communeOr.length > 0) {
      const communes = (await this.communeModel
        .find(communeOr.length === 1 ? communeOr[0] : { $or: communeOr })
        .select(COMMUNE_PROJECTION)
        .lean()
        .exec()) as AdminOrderCommuneSource[];
      for (const commune of communes) {
        if (commune._id) enrichment.communesById.set(String(commune._id), commune);
        if (commune.post_code) enrichment.communesByPostCode.set(commune.post_code, commune);
        if (commune.name) enrichment.communesByName.set(commune.name, commune);
      }
    }

    return enrichment;
  }
}
