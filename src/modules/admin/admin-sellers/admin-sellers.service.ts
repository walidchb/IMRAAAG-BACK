import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from '../../users/schemas/user.schema';
import { Store, StoreDocument } from '../../stores/schemas/store.schema';
import {
  StoreMember,
  StoreMemberDocument,
} from '../../team/schemas/store-member.schema';
import { Role } from '../../../common/constants/roles.enum';
import { StoreMemberStatus, StoreRole } from '../../../common/constants/store-roles.enum';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';
import { AuthService } from '../../auth/auth.service';
import { AdminSellerQueryDto } from './dto/admin-seller-query.dto';
import {
  AdminSellerDetailDto,
  AdminSellerListItemDto,
  AdminSellerMembershipSource,
  AdminSellerStoreSource,
  AdminSellerUserSource,
  toAdminSellerDetailSeller,
  toAdminSellerListItem,
  toAdminSellerMembership,
  toAdminSellerStoreDetail,
} from './mappers/admin-seller-response.mapper';

export interface AdminSellerListResult {
  items: AdminSellerListItemDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminSellerDetailResult {
  seller: AdminSellerDetailDto;
  store: ReturnType<typeof toAdminSellerStoreDetail> | null;
  memberships: ReturnType<typeof toAdminSellerMembership>[];
}

export interface AdminSellerStatusResult {
  seller: AdminSellerDetailDto;
}

/**
 * Safe projections. `password` is `select: false` on the schema; `refreshToken` is NOT, so the
 * explicit whitelist is mandatory. `tokenVersion` and `savedProductIds` are never selected.
 */
const USER_LIST_PROJECTION = '_id fullName email phoneNumber role isActive createdAt lastLogin';
const USER_DETAIL_PROJECTION =
  '_id fullName email phoneNumber role isActive profileImage address createdAt updatedAt lastLogin';
const STORE_PROJECTION =
  '_id storeName storeSlug subdomain vendorId vendorEmail status ownerStatus adminStatus wilaya commune createdAt';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBoundary(raw: string | undefined, endOfDay: boolean): Date | null {
  const value = raw?.trim();
  if (!value) return null;
  const iso = DATE_ONLY_RE.test(value)
    ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : value;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) {
    throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, {
      field: endOfDay ? 'createdTo' : 'createdFrom',
    });
  }
  return new Date(time);
}

@Injectable()
export class AdminSellersService {
  private readonly logger = new Logger(AdminSellersService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Store.name) private readonly storeModel: Model<StoreDocument>,
    @InjectModel(StoreMember.name)
    private readonly storeMemberModel: Model<StoreMemberDocument>,
    private readonly authService: AuthService,
  ) {}

  async list(query: AdminSellerQueryDto): Promise<AdminSellerListResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const order: 1 | -1 = query.order === 'asc' ? 1 : -1;

    const filter: Record<string, any> = { role: Role.VENDOR };
    const and: Record<string, any>[] = [];

    if (query.status === 'active') filter.isActive = { $ne: false };
    if (query.status === 'disabled') filter.isActive = false;

    const term = query.search?.trim();
    if (term) {
      const regex = new RegExp(escapeRegex(term), 'i');
      const searchBranches: Record<string, any>[] = [
        { fullName: regex },
        { email: regex },
        { phoneNumber: regex },
      ];
      if (Types.ObjectId.isValid(term)) {
        searchBranches.push({ _id: new Types.ObjectId(term) });
      }
      and.push({ $or: searchBranches });
    }

    const from = parseBoundary(query.createdFrom, false);
    const to = parseBoundary(query.createdTo, true);
    if (from && to && from.getTime() > to.getTime()) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, {
        field: 'createdAt',
      });
    }
    if (from || to) {
      const range: Record<string, Date> = {};
      if (from) range.$gte = from;
      if (to) range.$lte = to;
      filter.createdAt = range;
    }

    if (query.hasStore) {
      const ownerRefs = await this.loadOwnerRefs();
      const branches: Record<string, any>[] = [];
      if (ownerRefs.objectIds.length > 0) {
        branches.push({ _id: { $in: ownerRefs.objectIds } });
      }
      if (ownerRefs.emails.length > 0) {
        branches.push({ email: { $in: ownerRefs.emails } });
      }

      if (query.hasStore === 'yes') {
        and.push(branches.length > 0 ? { $or: branches } : { _id: { $in: [] } });
      } else if (branches.length > 0) {
        and.push({ $nor: branches });
      }
    }

    if (and.length > 0) filter.$and = and;

    const sort: Record<string, 1 | -1> = {
      [query.sort ?? 'createdAt']: order,
      _id: order,
    };

    const [docs, total] = await Promise.all([
      this.userModel
        .find(filter)
        .select(USER_LIST_PROJECTION)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.userModel.countDocuments(filter).exec(),
    ]);

    const users = docs as unknown as AdminSellerUserSource[];
    const stores = await this.resolveStoresForUsers(users);

    return {
      items: users.map((user) =>
        toAdminSellerListItem(
          user,
          stores.get(String(user._id ?? user.id ?? '')) ?? null,
        ),
      ),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async get(id: string): Promise<AdminSellerDetailResult> {
    const user = await this.findSeller(id, USER_DETAIL_PROJECTION);
    if (!user) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id });
    }

    const store = await this.findOwnedStore(id, user.email);
    const memberships = await this.findMemberships(id);

    return {
      seller: toAdminSellerDetailSeller(user),
      store: store ? toAdminSellerStoreDetail(store) : null,
      memberships,
    };
  }

  /**
   * Disable (`false`) or reactivate (`true`) a seller account.
   *
   * Disable clears the refresh token and bumps `tokenVersion`, which revokes every already
   * issued access token. Only `users` fields are written: the store, products, orders,
   * subscription and team memberships are never touched. Same-state calls are idempotent.
   */
  async setStatus(
    id: string,
    isActive: boolean,
    actorAdminId: string,
  ): Promise<AdminSellerStatusResult> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id });
    }

    const updated = isActive
      ? await this.userModel
          .findOneAndUpdate(
            { _id: id, role: Role.VENDOR, isActive: false },
            { $set: { isActive: true } },
            { new: true },
          )
          .select(USER_DETAIL_PROJECTION)
          .lean()
          .exec()
      : await this.userModel
          .findOneAndUpdate(
            { _id: id, role: Role.VENDOR, isActive: { $ne: false } },
            {
              $set: {
                isActive: false,
                refreshToken: null,
                refreshTokenExpiresAt: null,
              },
              $inc: { tokenVersion: 1 },
            },
            { new: true },
          )
          .select(USER_DETAIL_PROJECTION)
          .lean()
          .exec();

    if (updated) {
      this.logger.log(
        `[${isActive ? 'SELLER_REACTIVATED' : 'SELLER_DISABLED'}] seller=${id} admin=${actorAdminId}`,
      );
      return {
        seller: toAdminSellerDetailSeller(updated as unknown as AdminSellerUserSource),
      };
    }

    // The conditional write matched nothing: either the seller does not exist / is not a
    // seller, or the account is already in the requested state (idempotent success).
    const existing = await this.findSeller(id, USER_DETAIL_PROJECTION);
    if (!existing) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id });
    }
    return { seller: toAdminSellerDetailSeller(existing) };
  }

  /**
   * Admin-initiated recovery: reuses the existing secure reset-email flow. The response stays
   * generic and no token, hash, reset URL or password is ever returned.
   */
  async sendRecoveryEmail(
    id: string,
    actorAdminId: string,
  ): Promise<{ message: string }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id });
    }

    const seller = (await this.userModel
      .findOne({ _id: id, role: Role.VENDOR })
      .select('_id email role isActive')
      .lean()
      .exec()) as unknown as AdminSellerUserSource | null;
    if (!seller) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id });
    }

    await this.authService.forgotPassword({ email: seller.email as string });
    this.logger.log(`[SELLER_RECOVERY_EMAIL] seller=${id} admin=${actorAdminId}`);

    return {
      message: 'If the account is deliverable, a password reset email has been sent.',
    };
  }

  /** Loads the seller with an explicit safe projection. Returns `null` for non-sellers. */
  private async findSeller(
    id: string,
    projection: string,
  ): Promise<AdminSellerUserSource | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return (await this.userModel
      .findOne({ _id: id, role: Role.VENDOR })
      .select(projection)
      .lean()
      .exec()) as unknown as AdminSellerUserSource | null;
  }

  /**
   * The single owned store. `vendorId` may be an ObjectId or a legacy BSON string, so both
   * forms are matched; the fallback is the owner email. Earliest `createdAt` wins when legacy
   * data holds more than one store for the same owner.
   */
  private async findOwnedStore(
    id: string,
    email?: string,
  ): Promise<AdminSellerStoreSource | null> {
    const byVendorId = (await this.storeModel
      .findOne({ vendorId: { $in: [new Types.ObjectId(id), id] } })
      .sort({ createdAt: 1 })
      .select(STORE_PROJECTION)
      .lean()
      .exec()) as unknown as AdminSellerStoreSource | null;
    if (byVendorId) return byVendorId;

    const normalisedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalisedEmail) return null;

    return (await this.storeModel
      .findOne({ vendorEmail: normalisedEmail })
      .sort({ createdAt: 1 })
      .select(STORE_PROJECTION)
      .lean()
      .exec()) as unknown as AdminSellerStoreSource | null;
  }

  /** Active non-owner memberships, with their store names batch-loaded (no N+1). */
  private async findMemberships(id: string) {
    if (!Types.ObjectId.isValid(id)) return [];

    const members = (await this.storeMemberModel
      .find({
        userId: new Types.ObjectId(id),
        status: StoreMemberStatus.ACTIVE,
        role: { $ne: StoreRole.OWNER },
      })
      .sort({ joinedAt: -1 })
      .lean()
      .exec()) as unknown as AdminSellerMembershipSource[];

    const storeIds = members
      .map((member) => String(member.storeId ?? ''))
      .filter((storeId) => Types.ObjectId.isValid(storeId));
    if (storeIds.length === 0) {
      return members.map((member) => toAdminSellerMembership(member, null));
    }

    const stores = (await this.storeModel
      .find({ _id: { $in: storeIds.map((storeId) => new Types.ObjectId(storeId)) } })
      .select('_id storeName storeSlug')
      .lean()
      .exec()) as Array<{ _id?: unknown; storeName?: string; storeSlug?: string }>;

    const byId = new Map(stores.map((store) => [String(store._id), store]));
    return members.map((member) =>
      toAdminSellerMembership(member, byId.get(String(member.storeId)) ?? null),
    );
  }

  /** One query for every store reference, used only by the `hasStore` filter. */
  private async loadOwnerRefs(): Promise<{
    objectIds: Types.ObjectId[];
    emails: string[];
  }> {
    const stores = (await this.storeModel
      .find({})
      .select('vendorId vendorEmail')
      .lean()
      .exec()) as Array<{ vendorId?: unknown; vendorEmail?: string }>;

    const objectIds: Types.ObjectId[] = [];
    const seenIds = new Set<string>();
    const emails: string[] = [];
    const seenEmails = new Set<string>();

    for (const store of stores) {
      const rawId = store.vendorId;
      const id = rawId ? String(rawId) : '';
      if (id && Types.ObjectId.isValid(id) && !seenIds.has(id)) {
        seenIds.add(id);
        objectIds.push(new Types.ObjectId(id));
      }
      const email =
        typeof store.vendorEmail === 'string'
          ? store.vendorEmail.trim().toLowerCase()
          : '';
      if (email && !seenEmails.has(email)) {
        seenEmails.add(email);
        emails.push(email);
      }
    }

    return { objectIds, emails };
  }

  /**
   * Batch store enrichment for a page. Mirrors `AdminStoresService.resolveOwners()`: `vendorId`
   * is matched in both BSON shapes, with an email fallback. One store per seller.
   */
  private async resolveStoresForUsers(
    users: AdminSellerUserSource[],
  ): Promise<Map<string, AdminSellerStoreSource>> {
    const result = new Map<string, AdminSellerStoreSource>();
    if (users.length === 0) return result;

    const objectIds: Types.ObjectId[] = [];
    const stringIds: string[] = [];
    const seenIds = new Set<string>();
    const emails: string[] = [];
    const seenEmails = new Set<string>();

    for (const user of users) {
      const id = String(user._id ?? user.id ?? '');
      if (id && Types.ObjectId.isValid(id) && !seenIds.has(id)) {
        seenIds.add(id);
        objectIds.push(new Types.ObjectId(id));
        stringIds.push(id);
      }
      const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
      if (email && !seenEmails.has(email)) {
        seenEmails.add(email);
        emails.push(email);
      }
    }

    const branches: Record<string, any>[] = [];
    if (objectIds.length > 0) {
      branches.push({ vendorId: { $in: [...objectIds, ...stringIds] } });
    }
    if (emails.length > 0) {
      branches.push({ vendorEmail: { $in: emails } });
    }
    if (branches.length === 0) return result;

    const stores = (await this.storeModel
      .find(branches.length === 1 ? branches[0] : { $or: branches })
      .select(STORE_PROJECTION)
      .sort({ createdAt: 1 })
      .lean()
      .exec()) as unknown as AdminSellerStoreSource[];

    const byId = new Map<string, AdminSellerStoreSource>();
    const byEmail = new Map<string, AdminSellerStoreSource>();
    for (const store of stores) {
      if (store.vendorId) {
        const key = String(store.vendorId);
        if (byId.has(key)) {
          this.logger.warn(
            `[SELLER_MULTIPLE_STORES] vendorId=${key} extraStore=${String(store._id)}; keeping the earliest store`,
          );
        } else {
          byId.set(key, store);
        }
      }
      if (typeof store.vendorEmail === 'string') {
        const key = store.vendorEmail.trim().toLowerCase();
        if (!key) continue;
        if (byEmail.has(key)) {
          this.logger.warn(
            `[SELLER_MULTIPLE_STORES] vendorEmail=${key} extraStore=${String(store._id)}; keeping the earliest store`,
          );
        } else {
          byEmail.set(key, store);
        }
      }
    }

    for (const user of users) {
      const id = String(user._id ?? user.id ?? '');
      const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
      const store = byId.get(id) ?? (email ? byEmail.get(email) : undefined);
      if (store) result.set(id, store);
    }

    return result;
  }
}
