import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';
import { AuditAction } from '../../../common/constants/audit-action.enum';
import { ResourceType } from '../../../common/constants/resource-type.enum';
import { Role } from '../../../common/constants/roles.enum';
import {
  StoreAdminStatus,
  StoreStatus,
} from '../../stores/schemas/store-status.enum';
import { StoresService } from '../../stores/stores.service';
import { UploadService } from '../../upload/upload.service';
import { AuditService } from '../../audit/audit.service';
import { User } from '../../users/schemas/user.schema';
import { Store } from '../../stores/schemas/store.schema';
import { StoreMember } from '../../team/schemas/store-member.schema';
import { StoreInvitation } from '../../team/schemas/store-invitation.schema';
import { Product } from '../../products/schemas/product.schema';
import { ProductVariant } from '../../inventory/schemas/product-variant.schema';
import { ProductOption } from '../../inventory/schemas/product-option.schema';
import { ProductOptionValue } from '../../inventory/schemas/product-option-value.schema';
import { VariantOptionValue } from '../../inventory/schemas/variant-option-value.schema';
import { InventoryBalance } from '../../inventory/schemas/inventory-balance.schema';
import { InventoryMovement } from '../../inventory/schemas/inventory-movement.schema';
import { InventoryReservation } from '../../inventory/schemas/inventory-reservation.schema';
import { Box } from '../../boxes/schemas/box.schema';
import { Order } from '../../orders/schemas/order.schema';
import { PosHold } from '../../orders/schemas/pos-hold.schema';
import { PromoCode } from '../../promo-codes/schemas/promo-code.schema';
import { StorefrontConfig } from '../../storefront/schemas/storefront-config.schema';
import { Category } from '../../categories/schemas/category.schema';
import { SubCategory } from '../../categories/schemas/sub-category.schema';
import { DeliveryConfig } from '../../delivery/schemas/delivery-config.schema';
import { DeliveryAttribution } from '../../delivery/schemas/delivery-attribution.schema';
import { DeliveryParcelStatus } from '../../delivery/schemas/delivery-parcel-status.schema';
import { DeliveryFee } from '../../delivery-fees/schemas/delivery-fee.schema';
import { TrackingConfig } from '../../tracking/schemas/tracking-config.schema';
import { Subscription } from '../../subscriptions/schemas/subscription.schema';
import { SubscriptionEvent } from '../../subscriptions/schemas/subscription-event.schema';
import { ItemViewDaily } from '../../item-views/schemas/item-view-daily.schema';
import { SavedProduct } from '../../saved-products/schemas/saved-product.schema';
import { PasswordResetToken } from '../../auth/schemas/password-reset-token.schema';
import { Otp } from '../../auth/schemas/otp.schema';
import { AuditLog } from '../../audit/schemas/audit-log.schema';
import { SellerDeletionJob } from '../schemas/seller-deletion-job.schema';
import type { AdminPrincipal } from '../decorators/current-admin.decorator';
import { DeleteAdminSellerDto } from './dto/delete-admin-seller.dto';
import {
  auditLogScopedFilter,
  createSellerScope,
  deliveryScopedFilter,
  idForms,
  mediaPrefixesForStores,
  normalizeEmail,
  ownedStoreFilter,
  productScopedFilter,
  savedProductFilter,
  SellerScope,
  storeIdOnlyFilter,
  storeInvitationFilter,
  storeMemberOwnedFilter,
  storeScopedFilter,
  uniqueStrings,
} from './seller-deletion-scope';

const BATCH_SIZE = 1000;
const MEDIA_ATTEMPTS = 3;
const JOB_STALE_MS = 15 * 60 * 1000;
const SIZE_GUARD = { products: 5000, orders: 20000 };

const TERMINAL_ORDER_STATUSES = ['delivered', 'cancelled', 'returned'];

export interface SellerDeletionPreviewStore {
  id: string;
  storeName: string;
  storeSlug: string;
  subdomain: string | null;
}

export interface SellerDeletionPreviewCounts {
  products: number;
  variants: number;
  orders: number;
  boxes: number;
  promoCodes: number;
  storefrontConfigs: number;
  categories: number;
  subscriptions: number;
  teamMembers: number;
  deliveryConfigs: number;
}

export interface SellerDeletionPreview {
  sellerId: string;
  fullName: string;
  email: string;
  canDelete: boolean;
  storeCount: number;
  stores: SellerDeletionPreviewStore[];
  counts: SellerDeletionPreviewCounts;
  activeParcelCount: number;
  warnings: string[];
  jobStatus: string | null;
}

export interface SellerDeletionCounts {
  stores: number;
  products: number;
  variants: number;
  orders: number;
  boxes: number;
  promoCodes: number;
  storefrontConfigs: number;
  categories: number;
  subscriptions: number;
  teamMembers: number;
  deliveryConfigs: number;
  mediaObjects: number;
}

export interface SellerDeletionResult {
  jobId: string;
  sellerId: string;
  deleted: boolean;
  alreadyDeleted: boolean;
  status: 'completed' | 'storage_pending';
  counts: Partial<SellerDeletionCounts>;
  mediaCleanup: 'completed' | 'pending';
  warnings: string[];
  completedAt: string | null;
}

interface SellerSource {
  _id?: unknown;
  id?: unknown;
  fullName?: string;
  email?: string;
  phoneNumber?: string | null;
  role?: string;
  profileImage?: string | null;
}

type JobRecord = Record<string, any>;

@Injectable()
export class AdminSellerDeletionService {
  private readonly logger = new Logger(AdminSellerDeletionService.name);

  constructor(
    @InjectModel(SellerDeletionJob.name)
    private readonly jobModel: Model<any>,
    @InjectModel(User.name) private readonly userModel: Model<any>,
    @InjectModel(Store.name) private readonly storeModel: Model<any>,
    @InjectModel(StoreMember.name) private readonly storeMemberModel: Model<any>,
    @InjectModel(StoreInvitation.name)
    private readonly storeInvitationModel: Model<any>,
    @InjectModel(Product.name) private readonly productModel: Model<any>,
    @InjectModel(ProductVariant.name)
    private readonly variantModel: Model<any>,
    @InjectModel(ProductOption.name)
    private readonly optionModel: Model<any>,
    @InjectModel(ProductOptionValue.name)
    private readonly optionValueModel: Model<any>,
    @InjectModel(VariantOptionValue.name)
    private readonly variantOptionValueModel: Model<any>,
    @InjectModel(InventoryBalance.name)
    private readonly balanceModel: Model<any>,
    @InjectModel(InventoryMovement.name)
    private readonly movementModel: Model<any>,
    @InjectModel(InventoryReservation.name)
    private readonly reservationModel: Model<any>,
    @InjectModel(Box.name) private readonly boxModel: Model<any>,
    @InjectModel(Order.name) private readonly orderModel: Model<any>,
    @InjectModel(PosHold.name) private readonly posHoldModel: Model<any>,
    @InjectModel(PromoCode.name) private readonly promoCodeModel: Model<any>,
    @InjectModel(StorefrontConfig.name)
    private readonly storefrontConfigModel: Model<any>,
    @InjectModel(Category.name) private readonly categoryModel: Model<any>,
    @InjectModel(SubCategory.name)
    private readonly subCategoryModel: Model<any>,
    @InjectModel(DeliveryConfig.name)
    private readonly deliveryConfigModel: Model<any>,
    @InjectModel(DeliveryAttribution.name)
    private readonly deliveryAttributionModel: Model<any>,
    @InjectModel(DeliveryParcelStatus.name)
    private readonly parcelStatusModel: Model<any>,
    @InjectModel(DeliveryFee.name)
    private readonly deliveryFeeModel: Model<any>,
    @InjectModel(TrackingConfig.name)
    private readonly trackingConfigModel: Model<any>,
    @InjectModel(Subscription.name)
    private readonly subscriptionModel: Model<any>,
    @InjectModel(SubscriptionEvent.name)
    private readonly subscriptionEventModel: Model<any>,
    @InjectModel(ItemViewDaily.name)
    private readonly itemViewModel: Model<any>,
    @InjectModel(SavedProduct.name)
    private readonly savedProductModel: Model<any>,
    @InjectModel(PasswordResetToken.name)
    private readonly passwordResetTokenModel: Model<any>,
    @InjectModel(Otp.name) private readonly otpModel: Model<any>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<any>,
    private readonly uploadService: UploadService,
    private readonly auditService: AuditService,
    private readonly storesService: StoresService,
  ) {}

  async preview(sellerId: string): Promise<SellerDeletionPreview> {
    if (!Types.ObjectId.isValid(sellerId)) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id: sellerId });
    }

    const seller = await this.loadSeller(sellerId);
    if (!seller) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id: sellerId });
    }

    const job = await this.jobModel
      .findOne({ sellerId: new Types.ObjectId(sellerId) })
      .lean()
      .exec();
    const seedScope = createSellerScope(sellerId, String(seller.email ?? ''), []);
    const storeDocs = await this.resolveOwnedStores(seedScope);
    const scope = createSellerScope(
      sellerId,
      String(seller.email ?? ''),
      uniqueStrings([...(job?.storeIds ?? []), ...storeDocs.map((store) => String(store._id))]),
    );

    const [counts, activeParcelCount] = await Promise.all([
      this.countScope(scope),
      this.countActiveParcelOrders(scope),
    ]);

    const inProgress =
      job?.status === 'in_progress' &&
      Date.now() - new Date(job.updatedAt ?? 0).getTime() < JOB_STALE_MS;
    const warnings: string[] = [];
    if (scope.storeIdStrings.length > 1) warnings.push('multiple_stores');
    if (activeParcelCount > 0) warnings.push('active_carrier_parcels');
    if (inProgress) warnings.push('deletion_in_progress');

    return {
      sellerId,
      fullName: String(seller.fullName ?? ''),
      email: String(seller.email ?? ''),
      canDelete: !inProgress,
      storeCount: scope.storeIdStrings.length,
      stores: storeDocs.map((store) => ({
        id: String(store._id ?? ''),
        storeName: String(store.storeName ?? ''),
        storeSlug: String(store.storeSlug ?? ''),
        subdomain: typeof store.subdomain === 'string' ? store.subdomain : null,
      })),
      counts,
      activeParcelCount,
      warnings,
      jobStatus: job?.status ?? null,
    };
  }

  async delete(
    sellerId: string,
    dto: DeleteAdminSellerDto,
    admin: AdminPrincipal,
  ): Promise<SellerDeletionResult> {
    const startedAt = Date.now();

    if (!Types.ObjectId.isValid(sellerId)) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id: sellerId });
    }

    const sellerObjectId = new Types.ObjectId(sellerId);
    const seller = await this.loadSeller(sellerId);
    const existingJob = await this.jobModel
      .findOne({ sellerId: sellerObjectId })
      .lean()
      .exec();

    if (!seller && !existingJob) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id: sellerId });
    }
    if (seller && seller.role !== Role.VENDOR) {
      throw new AppException(AppErrorCode.USER_NOT_FOUND, { id: sellerId });
    }

    const sellerEmail = normalizeEmail(seller?.email ?? existingJob?.sellerEmail);
    const confirmationEmail = normalizeEmail(dto.confirmationEmail);
    if (!sellerEmail || confirmationEmail !== sellerEmail) {
      throw new AppException(AppErrorCode.SELLER_DELETE_CONFIRMATION_MISMATCH);
    }

    if (existingJob?.status === 'completed') {
      return this.completedResult(existingJob, true);
    }

    const job = await this.acquireJob(sellerObjectId, sellerEmail, dto, admin);
    if (job.status === 'completed') {
      return this.completedResult(job, true);
    }

    this.logger.log(
      `[SELLER_DELETE] seller=${sellerId} admin=${admin.id} event=start job=${String(job._id)}`,
    );

    try {
      const seedScope = createSellerScope(sellerId, sellerEmail, []);
      const ownedStores = await this.resolveOwnedStores(seedScope);
      const scope = createSellerScope(
        sellerId,
        sellerEmail,
        uniqueStrings([
          ...(job.storeIds ?? []),
          ...ownedStores.map((store) => String(store._id)),
        ]),
      );

      const scopeCounts = await this.countScope(scope);
      if (
        scopeCounts.products > SIZE_GUARD.products ||
        scopeCounts.orders > SIZE_GUARD.orders
      ) {
        throw new AppException(AppErrorCode.SELLER_DELETE_FAILED, {
          reason: 'seller_too_large_for_synchronous_deletion',
          products: scopeCounts.products,
          orders: scopeCounts.orders,
        });
      }

      await this.jobModel
        .findByIdAndUpdate(job._id, {
          $set: {
            sellerEmail,
            storeIds: scope.storeIdStrings,
            scopeCounts,
            reason: dto.reason ?? null,
          },
        })
        .exec();

      await this.freeze(scope, seller, admin);
      await this.appendJobStep(job._id, 'freeze', 'done', scope.storeIdStrings.length);
      this.logger.log(
        `[SELLER_DELETE] seller=${sellerId} event=freeze stores=${scope.storeIdStrings.length}`,
      );

      const activeParcelCount = await this.countActiveParcelOrders(scope);
      const warnings =
        activeParcelCount > 0 ? ['active_carrier_parcels_not_cancelled'] : [];

      const legacyMedia = await this.collectLegacyMedia(scope, ownedStores, seller);
      const sharedKeys = await this.findSharedLegacyKeys(scope, legacyMedia);
      const legacyKeys = legacyMedia.keys.filter((key) => !sharedKeys.has(key));

      const legacyCleanup = await this.deleteKeysWithRetry(legacyKeys);
      if (legacyCleanup.pending) {
        await this.jobModel
          .findByIdAndUpdate(job._id, {
            $set: {
              status: 'storage_pending',
              lastError: 'legacy_media_delete_failed',
            },
          })
          .exec();
        await this.appendJobStep(
          job._id,
          'legacy_storage',
          'pending',
          legacyCleanup.deleted,
        );
        this.logger.warn(
          `[SELLER_DELETE] seller=${sellerId} event=storage event=legacy_pending`,
        );
        return this.pendingResult(job._id, sellerId, warnings);
      }

      await this.appendJobStep(
        job._id,
        'legacy_storage',
        'done',
        legacyCleanup.deleted,
      );

      const counts = await this.purgeDatabase(scope, seller?.phoneNumber);
      this.logger.log(
        `[SELLER_DELETE] seller=${sellerId} event=db products=${counts.products} orders=${counts.orders}`,
      );
      await this.appendJobStep(
        job._id,
        'db_cascade',
        'done',
        counts.products + counts.orders,
      );

      let mediaDeleted = legacyCleanup.deleted;
      let mediaPending = false;
      for (const prefix of mediaPrefixesForStores(scope.storeIdStrings)) {
        const result = await this.deletePrefixWithRetry(prefix);
        mediaDeleted += result.deleted;
        if (result.pending) mediaPending = true;
      }

      const remainingObjects = await this.countPrefixObjects(scope.storeIdStrings);
      if (mediaPending || remainingObjects > 0) {
        await this.jobModel
          .findByIdAndUpdate(job._id, {
            $set: {
              status: 'storage_pending',
              lastError: 'media_prefix_cleanup_pending',
              scopeCounts: { ...(job.scopeCounts ?? {}), ...counts, mediaObjects: mediaDeleted },
            },
          })
          .exec();
        await this.appendJobStep(job._id, 'prefix_storage', 'pending', mediaDeleted);
        this.logger.warn(
          `[SELLER_DELETE] seller=${sellerId} event=storage event=prefix_pending remaining=${remainingObjects}`,
        );
        return this.pendingResult(job._id, sellerId, warnings, {
          ...counts,
          mediaObjects: mediaDeleted,
        });
      }

      await this.appendJobStep(job._id, 'prefix_storage', 'done', mediaDeleted);

      const remaining = await this.verifyDatabaseEmpty(scope);
      if (remaining.length > 0) {
        await this.jobModel
          .findByIdAndUpdate(job._id, {
            $set: {
              status: 'failed',
              lastError: `collections_not_empty:${remaining.join(',')}`,
            },
          })
          .exec();
        throw new AppException(AppErrorCode.SELLER_DELETE_FAILED, {
          reason: 'verification_failed',
          collections: remaining,
        });
      }

      await this.userModel
        .deleteOne({ _id: sellerObjectId, role: Role.VENDOR })
        .exec();

      const completedAt = new Date();
      const finalCounts: SellerDeletionCounts = {
        ...counts,
        mediaObjects: mediaDeleted,
      };

      await this.jobModel
        .findByIdAndUpdate(job._id, {
          $set: {
            status: 'completed',
            completedAt,
            lastError: null,
            storeIds: scope.storeIdStrings,
            scopeCounts: finalCounts,
          },
        })
        .exec();

      this.storesService.invalidateStoreCaches(sellerEmail);
      await this.auditService.record({
        action: AuditAction.SELLER_DELETE,
        actorEmail: admin.email,
        resourceType: ResourceType.USER,
        resourceId: sellerId,
        details: {
          adminId: admin.id,
          jobId: String(job._id),
          counts: finalCounts,
          stores: scope.storeIdStrings,
          durationMs: Date.now() - startedAt,
          reason: dto.reason ?? null,
        },
      });

      this.logger.log(
        `[SELLER_DELETE] seller=${sellerId} admin=${admin.id} event=complete durationMs=${Date.now() - startedAt}`,
      );

      return {
        jobId: String(job._id),
        sellerId,
        deleted: true,
        alreadyDeleted: false,
        status: 'completed',
        counts: finalCounts,
        mediaCleanup: 'completed',
        warnings,
        completedAt: completedAt.toISOString(),
      };
    } catch (error) {
      if (error instanceof AppException) {
        if (
          error.errorCode === AppErrorCode.SELLER_DELETE_IN_PROGRESS ||
          error.errorCode === AppErrorCode.SELLER_DELETE_CONFIRMATION_MISMATCH
        ) {
          throw error;
        }
      }

      const message = this.errorMessage(error);
      await this.jobModel
        .findByIdAndUpdate(job._id, {
          $set: { status: 'failed', lastError: message },
        })
        .exec()
        .catch(() => undefined);
      this.logger.error(
        `[SELLER_DELETE] seller=${sellerId} event=failed reason=${message}`,
      );

      if (error instanceof AppException) throw error;
      throw new AppException(AppErrorCode.SELLER_DELETE_FAILED, {
        reason: message,
      });
    }
  }

  private async loadSeller(sellerId: string): Promise<SellerSource | null> {
    return (await this.userModel
      .findOne({ _id: new Types.ObjectId(sellerId), role: Role.VENDOR })
      .select('_id fullName email phoneNumber role profileImage')
      .lean()
      .exec()) as SellerSource | null;
  }

  private async resolveOwnedStores(scope: SellerScope): Promise<Record<string, any>[]> {
    return (await this.storeModel
      .find(ownedStoreFilter(scope))
      .select(
        '_id storeName storeSlug subdomain vendorId vendorEmail storeLogo coverImage boxesCategoryImage',
      )
      .sort({ createdAt: 1 })
      .lean()
      .exec()) as Record<string, any>[];
  }

  private async acquireJob(
    sellerId: Types.ObjectId,
    sellerEmail: string,
    dto: DeleteAdminSellerDto,
    admin: AdminPrincipal,
  ): Promise<JobRecord> {
    const existing = await this.jobModel.findOne({ sellerId }).lean().exec();
    if (!existing) {
      try {
        const created = await this.jobModel.create({
          sellerId,
          sellerEmail,
          status: 'in_progress',
          startedAt: new Date(),
          startedByAdminId: admin.id,
          startedByAdminEmail: admin.email,
          storeIds: [],
          attempts: 1,
          reason: dto.reason ?? null,
        });
        return created.toObject ? created.toObject() : created;
      } catch (error: any) {
        if (error?.code !== 11000) throw error;
      }
    }

    const current =
      existing ?? (await this.jobModel.findOne({ sellerId }).lean().exec());
    if (!current) {
      throw new AppException(AppErrorCode.SELLER_DELETE_FAILED, {
        reason: 'job_lock_unavailable',
      });
    }
    if (current.status === 'completed') return current;

    const updatedAt = current.updatedAt ? new Date(current.updatedAt).getTime() : 0;
    if (current.status === 'in_progress' && Date.now() - updatedAt < JOB_STALE_MS) {
      throw new AppException(AppErrorCode.SELLER_DELETE_IN_PROGRESS, {
        jobId: String(current._id),
        status: current.status,
      });
    }

    return (
      (await this.jobModel
        .findOneAndUpdate(
          { _id: current._id },
          {
            $set: {
              status: 'in_progress',
              sellerEmail,
              lastError: null,
              reason: dto.reason ?? current.reason ?? null,
            },
            $inc: { attempts: 1 },
          },
          { new: true },
        )
        .lean()
        .exec()) ?? current
    );
  }

  private async freeze(
    scope: SellerScope,
    seller: SellerSource | null,
    admin: AdminPrincipal,
  ): Promise<void> {
    const now = new Date();

    if (seller) {
      await this.userModel
        .updateOne(
          { _id: scope.sellerId, role: Role.VENDOR },
          {
            $set: {
              isActive: false,
              refreshToken: null,
              refreshTokenExpiresAt: null,
            },
            $inc: { tokenVersion: 1 },
          },
        )
        .exec();
    }

    if (scope.storeIds.length === 0) return;

    await this.storeModel
      .updateMany(
        { _id: { $in: scope.storeIds } },
        {
          $set: {
            // Keep the legacy mirror consistent with the authoritative pair.
            status: StoreStatus.CLOSED,
            adminStatus: StoreAdminStatus.SUSPENDED,
            adminStatusReason: 'Seller account scheduled for permanent deletion',
            adminStatusChangedAt: now,
            adminStatusChangedBy: Types.ObjectId.isValid(admin.id)
              ? new Types.ObjectId(admin.id)
              : null,
            adminStatusChangedByEmail: admin.email,
          },
        },
      )
      .exec();
  }

  private async countScope(
    scope: SellerScope,
  ): Promise<SellerDeletionPreviewCounts> {
    const [
      products,
      variants,
      orders,
      boxes,
      promoCodes,
      storefrontConfigs,
      categories,
      subscriptions,
      teamMembers,
      deliveryConfigs,
    ] = await Promise.all([
      this.productModel.countDocuments(productScopedFilter(scope)).exec(),
      this.variantModel.countDocuments(storeIdOnlyFilter(scope)).exec(),
      this.orderModel.countDocuments(storeScopedFilter(scope)).exec(),
      this.boxModel.countDocuments(storeScopedFilter(scope)).exec(),
      this.promoCodeModel.countDocuments(storeIdOnlyFilter(scope)).exec(),
      this.storefrontConfigModel.countDocuments(storeIdOnlyFilter(scope)).exec(),
      this.categoryModel.countDocuments(storeIdOnlyFilter(scope)).exec(),
      this.subscriptionModel.countDocuments(storeIdOnlyFilter(scope)).exec(),
      this.storeMemberModel.countDocuments(storeMemberOwnedFilter(scope)).exec(),
      this.deliveryConfigModel.countDocuments(deliveryScopedFilter(scope)).exec(),
    ]);

    return {
      products,
      variants,
      orders,
      boxes,
      promoCodes,
      storefrontConfigs,
      categories,
      subscriptions,
      teamMembers,
      deliveryConfigs,
    };
  }

  private async countActiveParcelOrders(scope: SellerScope): Promise<number> {
    if (scope.storeIdStrings.length === 0) return 0;
    return this.orderModel
      .countDocuments({
        $and: [
          storeScopedFilter(scope),
          { deliveryParcelId: { $type: 'string' } },
          { 'status.slug': { $nin: TERMINAL_ORDER_STATUSES } },
        ],
      })
      .exec();
  }

  private async purgeDatabase(
    scope: SellerScope,
    sellerPhoneNumber?: string | null,
  ): Promise<Omit<SellerDeletionCounts, 'mediaObjects'>> {
    const counts: Omit<SellerDeletionCounts, 'mediaObjects'> = {
      stores: 0,
      products: 0,
      variants: 0,
      orders: 0,
      boxes: 0,
      promoCodes: 0,
      storefrontConfigs: 0,
      categories: 0,
      subscriptions: 0,
      teamMembers: 0,
      deliveryConfigs: 0,
    };

    const storeOnlyFilter = storeIdOnlyFilter(scope);
    const storeFilter = storeScopedFilter(scope);
    const productFilter = productScopedFilter(scope);
    const deliveryFilter = deliveryScopedFilter(scope);

    // 1–3: inventory children.
    await this.deleteManyBatched(this.reservationModel, storeOnlyFilter);
    await this.deleteManyBatched(this.movementModel, storeOnlyFilter);
    await this.deleteManyBatched(this.balanceModel, storeOnlyFilter);

    // 4–7: variant/option graph.
    await this.deleteManyBatched(this.variantOptionValueModel, storeOnlyFilter);
    counts.variants = await this.deleteManyBatched(this.variantModel, storeOnlyFilter);
    await this.deleteManyBatched(this.optionValueModel, storeOnlyFilter);
    await this.deleteManyBatched(this.optionModel, storeOnlyFilter);

    // 8–13: commerce rows.
    counts.boxes = await this.deleteManyBatched(this.boxModel, storeFilter);
    counts.promoCodes = await this.deleteManyBatched(this.promoCodeModel, storeOnlyFilter);
    counts.storefrontConfigs = await this.deleteManyBatched(
      this.storefrontConfigModel,
      storeOnlyFilter,
    );
    await this.deleteManyBatched(this.parcelStatusModel, storeOnlyFilter);
    await this.deleteManyBatched(this.posHoldModel, storeOnlyFilter);
    counts.orders = await this.deleteManyBatched(this.orderModel, storeFilter);
    await this.deleteManyBatched(this.itemViewModel, storeOnlyFilter);

    // 14–16: delivery, tracking, subscriptions.
    counts.deliveryConfigs = await this.deleteManyBatched(
      this.deliveryConfigModel,
      deliveryFilter,
    );
    await this.deleteManyBatched(this.deliveryAttributionModel, deliveryFilter);
    await this.deleteManyBatched(this.deliveryFeeModel, deliveryFilter);
    await this.deleteManyBatched(this.trackingConfigModel, storeFilter);
    await this.deleteManyBatched(this.subscriptionEventModel, storeOnlyFilter);
    counts.subscriptions = await this.deleteManyBatched(
      this.subscriptionModel,
      storeOnlyFilter,
    );

    // 17: cross-store references that need the still-present product ids. This MUST run
    // before `products` is deleted, otherwise a retry can no longer recompute the ids.
    const productDocs = (await this.productModel
      .find(productFilter)
      .select('_id')
      .lean()
      .exec()) as Array<{ _id?: Types.ObjectId }>;
    const productIds = productDocs
      .map((doc) => doc._id)
      .filter((id): id is Types.ObjectId => Boolean(id));

    await this.deleteManyBatched(
      this.savedProductModel,
      savedProductFilter(scope, productIds),
    );
    if (productIds.length > 0) {
      await this.userModel
        .updateMany(
          { _id: { $ne: scope.sellerId }, savedProductIds: { $in: productIds } },
          { $pull: { savedProductIds: { $in: productIds } } },
        )
        .exec();
    }

    // 18–22: catalog, taxonomy, store, team.
    counts.products = await this.deleteManyBatched(this.productModel, productFilter);
    await this.deleteManyBatched(this.subCategoryModel, storeOnlyFilter);
    counts.categories = await this.deleteManyBatched(this.categoryModel, storeOnlyFilter);
    counts.teamMembers = await this.deleteManyBatched(
      this.storeMemberModel,
      storeMemberOwnedFilter(scope),
    );
    await this.deleteManyBatched(
      this.storeInvitationModel,
      storeInvitationFilter(scope),
    );
    counts.stores = await this.deleteManyBatched(this.storeModel, {
      _id: { $in: scope.storeIds },
    });

    // 23: remaining cross-store cleanup (pointer nulls only).
    await this.movementModel
      .updateMany(
        { actorUserId: idForms(scope.sellerId) },
        { $set: { actorUserId: null } },
      )
      .exec();
    await this.storeMemberModel
      .updateMany(
        { invitedBy: idForms(scope.sellerId) },
        { $set: { invitedBy: null } },
      )
      .exec();
    await this.storeMemberModel
      .updateMany(
        { deactivatedBy: idForms(scope.sellerId) },
        { $set: { deactivatedBy: null } },
      )
      .exec();

    await this.deleteManyBatched(
      this.auditLogModel,
      auditLogScopedFilter(scope),
    );
    await this.deleteManyBatched(this.passwordResetTokenModel, {
      userId: idForms(scope.sellerId),
    });
    const phone = typeof sellerPhoneNumber === 'string' ? sellerPhoneNumber.trim() : '';
    if (phone) {
      await this.deleteManyBatched(this.otpModel, { phoneNumber: phone });
    }

    return counts;
  }

  private async deleteManyBatched(
    model: Model<any>,
    filter: Record<string, unknown>,
  ): Promise<number> {
    let deleted = 0;
    while (true) {
      const docs = (await model
        .find(filter)
        .select('_id')
        .limit(BATCH_SIZE)
        .lean()
        .exec()) as Array<{ _id?: Types.ObjectId }>;
      if (docs.length === 0) break;

      const ids = docs
        .map((doc) => doc._id)
        .filter((id): id is Types.ObjectId => Boolean(id));
      if (ids.length === 0) break;

      const result = await model.deleteMany({ _id: { $in: ids } }).exec();
      deleted += result.deletedCount ?? 0;
      if (docs.length < BATCH_SIZE) break;
    }
    return deleted;
  }

  private async verifyDatabaseEmpty(scope: SellerScope): Promise<string[]> {
    const storeOnly = storeIdOnlyFilter(scope);
    const storeScoped = storeScopedFilter(scope);
    const checks: Array<[string, Model<any>, Record<string, unknown>]> = [
      ['inventoryreservations', this.reservationModel, storeOnly],
      ['inventorymovements', this.movementModel, storeOnly],
      ['inventorybalances', this.balanceModel, storeOnly],
      ['variantoptionvalues', this.variantOptionValueModel, storeOnly],
      ['productvariants', this.variantModel, storeOnly],
      ['productoptionvalues', this.optionValueModel, storeOnly],
      ['productoptions', this.optionModel, storeOnly],
      ['boxes', this.boxModel, storeScoped],
      ['promocodes', this.promoCodeModel, storeOnly],
      ['storefrontconfigs', this.storefrontConfigModel, storeOnly],
      ['deliveryparcelstatuses', this.parcelStatusModel, storeOnly],
      ['posholds', this.posHoldModel, storeOnly],
      ['orders', this.orderModel, storeScoped],
      ['itemviewdaily', this.itemViewModel, storeOnly],
      ['deliveryconfigs', this.deliveryConfigModel, deliveryScopedFilter(scope)],
      ['deliveryattributions', this.deliveryAttributionModel, deliveryScopedFilter(scope)],
      ['deliveryfees', this.deliveryFeeModel, deliveryScopedFilter(scope)],
      ['trackingconfigs', this.trackingConfigModel, storeScoped],
      ['subscriptionevents', this.subscriptionEventModel, storeOnly],
      ['subscriptions', this.subscriptionModel, storeOnly],
      ['products', this.productModel, productScopedFilter(scope)],
      ['subcategories', this.subCategoryModel, storeOnly],
      ['categories', this.categoryModel, storeOnly],
      ['storemembers', this.storeMemberModel, storeMemberOwnedFilter(scope)],
      ['storeinvitations', this.storeInvitationModel, storeInvitationFilter(scope)],
      ['stores', this.storeModel, ownedStoreFilter(scope)],
      ['savedproducts', this.savedProductModel, { userId: idForms(scope.sellerId) }],
      ['auditlogs', this.auditLogModel, auditLogScopedFilter(scope)],
      ['passwordresettokens', this.passwordResetTokenModel, { userId: idForms(scope.sellerId) }],
    ];

    const remaining: string[] = [];
    for (const [name, model, filter] of checks) {
      const count = await model.countDocuments(filter).exec();
      if (count > 0) remaining.push(`${name}:${count}`);
    }
    return remaining;
  }

  private async collectLegacyMedia(
    scope: SellerScope,
    stores: Record<string, any>[],
    seller: SellerSource | null,
  ): Promise<{ keys: string[]; values: string[] }> {
    const raws = new Set<string>();
    const add = (value: unknown) => {
      if (typeof value === 'string' && value.trim()) raws.add(value.trim());
    };
    const addAll = (values: unknown) => {
      if (Array.isArray(values)) values.forEach(add);
    };

    const [products, variants, optionValues, boxes, categories] = await Promise.all([
      this.productModel
        .find(productScopedFilter(scope))
        .select('image images')
        .lean()
        .exec() as Promise<Array<Record<string, any>>>,
      this.variantModel
        .find(storeIdOnlyFilter(scope))
        .select('image')
        .lean()
        .exec() as Promise<Array<Record<string, any>>>,
      this.optionValueModel
        .find(storeIdOnlyFilter(scope))
        .select('image')
        .lean()
        .exec() as Promise<Array<Record<string, any>>>,
      this.boxModel
        .find(storeScopedFilter(scope))
        .select('image images')
        .lean()
        .exec() as Promise<Array<Record<string, any>>>,
      this.categoryModel
        .find(storeIdOnlyFilter(scope))
        .select('image')
        .lean()
        .exec() as Promise<Array<Record<string, any>>>,
    ]);

    for (const product of products) {
      add(product.image);
      addAll(product.images);
    }
    for (const variant of variants) add(variant.image);
    for (const value of optionValues) add(value.image);
    for (const box of boxes) {
      add(box.image);
      addAll(box.images);
    }
    for (const category of categories) add(category.image);
    for (const store of stores) {
      add(store.storeLogo);
      add(store.coverImage);
      add(store.boxesCategoryImage);
    }
    add(seller?.profileImage);

    const ownedStoreIds = new Set(scope.storeIdStrings);
    const keys = new Set<string>();
    const values = new Set<string>();
    for (const raw of raws) {
      const key = this.uploadService.extractKeyFromUrl(raw);
      if (!key) continue;
      const namespaced = /^(store|order-labels)\/([^/]+)\//.exec(key);
      if (namespaced) {
        const owner = namespaced[2];
        // Owned store prefixes are handled after DB deletion; another store's key is never
        // touched. A seller-id namespace (e.g. an avatar) is reviewed as a legacy key.
        if (ownedStoreIds.has(owner) || owner !== scope.sellerIdString) continue;
      }
      if (key.startsWith('admin/')) continue;
      keys.add(key);
      values.add(raw);
      values.add(key);
    }

    return { keys: Array.from(keys), values: Array.from(values) };
  }

  private async findSharedLegacyKeys(
    scope: SellerScope,
    media: { keys: string[]; values: string[] },
  ): Promise<Set<string>> {
    const shared = new Set<string>();
    if (media.keys.length === 0) return shared;

    const legacyKeys = new Set(media.keys);
    const candidates = Array.from(
      new Set([...(media.values ?? []), ...media.keys]),
    );

    const collect = (docs: Record<string, any>[], fields: string[]) => {
      for (const doc of docs) {
        for (const field of fields) {
          const values = Array.isArray(doc[field]) ? doc[field] : [doc[field]];
          for (const value of values) {
            if (typeof value !== 'string') continue;
            const key = this.uploadService.extractKeyFromUrl(value);
            if (key && legacyKeys.has(key)) shared.add(key);
          }
        }
      }
    };

    const notScoped = (filter: Record<string, unknown>) => ({ $nor: [filter] });

    const [products, variants, optionValues, boxes, categories, stores, users] =
      await Promise.all([
        this.productModel
          .find({
            $and: [
              notScoped(productScopedFilter(scope)),
              { $or: [{ image: { $in: candidates } }, { images: { $in: candidates } }] },
            ],
          })
          .select('image images')
          .lean()
          .exec() as Promise<Record<string, any>[]>,
        this.variantModel
          .find({
            $and: [
              notScoped(storeIdOnlyFilter(scope)),
              { image: { $in: candidates } },
            ],
          })
          .select('image')
          .lean()
          .exec() as Promise<Record<string, any>[]>,
        this.optionValueModel
          .find({
            $and: [
              notScoped(storeIdOnlyFilter(scope)),
              { image: { $in: candidates } },
            ],
          })
          .select('image')
          .lean()
          .exec() as Promise<Record<string, any>[]>,
        this.boxModel
          .find({
            $and: [
              notScoped(storeScopedFilter(scope)),
              { $or: [{ image: { $in: candidates } }, { images: { $in: candidates } }] },
            ],
          })
          .select('image images')
          .lean()
          .exec() as Promise<Record<string, any>[]>,
        this.categoryModel
          .find({
            $and: [
              notScoped(storeIdOnlyFilter(scope)),
              { image: { $in: candidates } },
            ],
          })
          .select('image')
          .lean()
          .exec() as Promise<Record<string, any>[]>,
        this.storeModel
          .find({
            _id: { $nin: scope.storeIds },
            $or: [
              { storeLogo: { $in: candidates } },
              { coverImage: { $in: candidates } },
              { boxesCategoryImage: { $in: candidates } },
            ],
          })
          .select('storeLogo coverImage boxesCategoryImage')
          .lean()
          .exec() as Promise<Record<string, any>[]>,
        this.userModel
          .find({ _id: { $ne: scope.sellerId }, profileImage: { $in: candidates } })
          .select('profileImage')
          .lean()
          .exec() as Promise<Record<string, any>[]>,
      ]);

    collect(products, ['image', 'images']);
    collect(variants, ['image']);
    collect(optionValues, ['image']);
    collect(boxes, ['image', 'images']);
    collect(categories, ['image']);
    collect(stores, ['storeLogo', 'coverImage', 'boxesCategoryImage']);
    collect(users, ['profileImage']);

    return shared;
  }

  private async deleteKeysWithRetry(
    keys: string[],
  ): Promise<{ deleted: number; pending: boolean }> {
    let remaining = Array.from(new Set(keys));
    let deleted = 0;

    for (let attempt = 1; attempt <= MEDIA_ATTEMPTS; attempt += 1) {
      if (remaining.length === 0) return { deleted, pending: false };
      try {
        const result = await this.uploadService.deleteObjects(remaining);
        deleted += result.deleted;
        remaining = result.failed.map((failure) => failure.key);
      } catch (error) {
        this.logger.warn(
          `[SELLER_DELETE] legacy media attempt ${attempt} failed: ${this.errorMessage(error)}`,
        );
      }
      if (remaining.length > 0 && attempt < MEDIA_ATTEMPTS) {
        await this.sleep(250 * 2 ** (attempt - 1));
      }
    }

    return { deleted, pending: remaining.length > 0 };
  }

  private async deletePrefixWithRetry(
    prefix: string,
  ): Promise<{ deleted: number; pending: boolean }> {
    let deleted = 0;
    let pending = false;

    for (let attempt = 1; attempt <= MEDIA_ATTEMPTS; attempt += 1) {
      pending = false;
      try {
        const keys = await this.uploadService.listObjectKeysByPrefix(prefix);
        if (keys.length === 0) return { deleted, pending: false };
        const result = await this.uploadService.deleteObjects(keys);
        deleted += result.deleted;
        if (result.failed.length > 0) pending = true;
      } catch (error) {
        pending = true;
        this.logger.warn(
          `[SELLER_DELETE] prefix ${prefix} attempt ${attempt} failed: ${this.errorMessage(error)}`,
        );
      }
      if (!pending) return { deleted, pending: false };
      if (attempt < MEDIA_ATTEMPTS) await this.sleep(250 * 2 ** (attempt - 1));
    }

    return { deleted, pending };
  }

  private async countPrefixObjects(storeIds: string[]): Promise<number> {
    let total = 0;
    for (const prefix of mediaPrefixesForStores(storeIds)) {
      try {
        total += (await this.uploadService.listObjectKeysByPrefix(prefix)).length;
      } catch {
        total += 1;
      }
    }
    return total;
  }

  private async appendJobStep(
    jobId: unknown,
    name: string,
    status: string,
    deleted = 0,
  ): Promise<void> {
    const bounded = {
      name,
      status,
      deleted,
      at: new Date(),
    };
    await this.jobModel
      .findByIdAndUpdate(jobId, {
        $push: { steps: { $each: [bounded], $slice: -50 } },
      })
      .exec()
      .catch(() => undefined);
  }

  private completedResult(job: JobRecord, alreadyDeleted: boolean): SellerDeletionResult {
    const counts = (job.scopeCounts ?? {}) as Partial<SellerDeletionCounts>;
    return {
      jobId: String(job._id),
      sellerId: String(job.sellerId),
      deleted: true,
      alreadyDeleted,
      status: 'completed',
      counts,
      mediaCleanup: 'completed',
      warnings: [],
      completedAt: job.completedAt
        ? new Date(job.completedAt).toISOString()
        : null,
    };
  }

  private pendingResult(
    jobId: unknown,
    sellerId: string,
    warnings: string[],
    counts: Partial<SellerDeletionCounts> = {},
  ): SellerDeletionResult {
    return {
      jobId: String(jobId),
      sellerId,
      deleted: false,
      alreadyDeleted: false,
      status: 'storage_pending',
      counts,
      mediaCleanup: 'pending',
      warnings,
      completedAt: null,
    };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
