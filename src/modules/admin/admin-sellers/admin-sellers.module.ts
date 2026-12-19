import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { AuthModule } from '../../auth/auth.module';
import { UsersModule } from '../../users/users.module';
import { StoresModule } from '../../stores/stores.module';
import { UploadModule } from '../../upload/upload.module';
import { AuditModule } from '../../audit/audit.module';
import { AdminSellersController } from './admin-sellers.controller';
import { AdminSellersService } from './admin-sellers.service';
import { AdminSellerDeletionService } from './admin-seller-deletion.service';
import { SellerDeletionJob, SellerDeletionJobSchema } from '../schemas/seller-deletion-job.schema';
import { User, UserSchema } from '../../users/schemas/user.schema';
import { Store, StoreSchema } from '../../stores/schemas/store.schema';
import { StoreMember, StoreMemberSchema } from '../../team/schemas/store-member.schema';
import {
  StoreInvitation,
  StoreInvitationSchema,
} from '../../team/schemas/store-invitation.schema';
import { Product, ProductSchema } from '../../products/schemas/product.schema';
import {
  ProductVariant,
  ProductVariantSchema,
} from '../../inventory/schemas/product-variant.schema';
import {
  ProductOption,
  ProductOptionSchema,
} from '../../inventory/schemas/product-option.schema';
import {
  ProductOptionValue,
  ProductOptionValueSchema,
} from '../../inventory/schemas/product-option-value.schema';
import {
  VariantOptionValue,
  VariantOptionValueSchema,
} from '../../inventory/schemas/variant-option-value.schema';
import {
  InventoryBalance,
  InventoryBalanceSchema,
} from '../../inventory/schemas/inventory-balance.schema';
import {
  InventoryMovement,
  InventoryMovementSchema,
} from '../../inventory/schemas/inventory-movement.schema';
import {
  InventoryReservation,
  InventoryReservationSchema,
} from '../../inventory/schemas/inventory-reservation.schema';
import { Box, BoxSchema } from '../../boxes/schemas/box.schema';
import { Order, OrderSchema } from '../../orders/schemas/order.schema';
import { PosHold, PosHoldSchema } from '../../orders/schemas/pos-hold.schema';
import { PromoCode, PromoCodeSchema } from '../../promo-codes/schemas/promo-code.schema';
import {
  StorefrontConfig,
  StorefrontConfigSchema,
} from '../../storefront/schemas/storefront-config.schema';
import { Category, CategorySchema } from '../../categories/schemas/category.schema';
import {
  SubCategory,
  SubCategorySchema,
} from '../../categories/schemas/sub-category.schema';
import {
  DeliveryConfig,
  DeliveryConfigSchema,
} from '../../delivery/schemas/delivery-config.schema';
import {
  DeliveryAttribution,
  DeliveryAttributionSchema,
} from '../../delivery/schemas/delivery-attribution.schema';
import {
  DeliveryParcelStatus,
  DeliveryParcelStatusSchema,
} from '../../delivery/schemas/delivery-parcel-status.schema';
import {
  DeliveryFee,
  DeliveryFeeSchema,
} from '../../delivery-fees/schemas/delivery-fee.schema';
import {
  TrackingConfig,
  TrackingConfigSchema,
} from '../../tracking/schemas/tracking-config.schema';
import {
  Subscription,
  SubscriptionSchema,
} from '../../subscriptions/schemas/subscription.schema';
import {
  SubscriptionEvent,
  SubscriptionEventSchema,
} from '../../subscriptions/schemas/subscription-event.schema';
import {
  ItemViewDaily,
  ItemViewDailySchema,
} from '../../item-views/schemas/item-view-daily.schema';
import {
  SavedProduct,
  SavedProductSchema,
} from '../../saved-products/schemas/saved-product.schema';
import {
  PasswordResetToken,
  PasswordResetTokenSchema,
} from '../../auth/schemas/password-reset-token.schema';
import { Otp, OtpSchema } from '../../auth/schemas/otp.schema';
import { AuditLog, AuditLogSchema } from '../../audit/schemas/audit-log.schema';

@Module({
  imports: [
    AdminAuthModule,
    UsersModule,
    StoresModule,
    AuthModule,
    UploadModule,
    AuditModule,
    MongooseModule.forFeature([
      { name: SellerDeletionJob.name, schema: SellerDeletionJobSchema },
      { name: User.name, schema: UserSchema },
      { name: Store.name, schema: StoreSchema },
      { name: StoreMember.name, schema: StoreMemberSchema },
      { name: StoreInvitation.name, schema: StoreInvitationSchema },
      { name: Product.name, schema: ProductSchema },
      { name: ProductVariant.name, schema: ProductVariantSchema },
      { name: ProductOption.name, schema: ProductOptionSchema },
      { name: ProductOptionValue.name, schema: ProductOptionValueSchema },
      { name: VariantOptionValue.name, schema: VariantOptionValueSchema },
      { name: InventoryBalance.name, schema: InventoryBalanceSchema },
      { name: InventoryMovement.name, schema: InventoryMovementSchema },
      { name: InventoryReservation.name, schema: InventoryReservationSchema },
      { name: Box.name, schema: BoxSchema },
      { name: Order.name, schema: OrderSchema },
      { name: PosHold.name, schema: PosHoldSchema },
      { name: PromoCode.name, schema: PromoCodeSchema },
      { name: StorefrontConfig.name, schema: StorefrontConfigSchema },
      { name: Category.name, schema: CategorySchema },
      { name: SubCategory.name, schema: SubCategorySchema },
      { name: DeliveryConfig.name, schema: DeliveryConfigSchema },
      { name: DeliveryAttribution.name, schema: DeliveryAttributionSchema },
      { name: DeliveryParcelStatus.name, schema: DeliveryParcelStatusSchema },
      { name: DeliveryFee.name, schema: DeliveryFeeSchema },
      { name: TrackingConfig.name, schema: TrackingConfigSchema },
      { name: Subscription.name, schema: SubscriptionSchema },
      { name: SubscriptionEvent.name, schema: SubscriptionEventSchema },
      { name: ItemViewDaily.name, schema: ItemViewDailySchema },
      { name: SavedProduct.name, schema: SavedProductSchema },
      { name: PasswordResetToken.name, schema: PasswordResetTokenSchema },
      { name: Otp.name, schema: OtpSchema },
      { name: AuditLog.name, schema: AuditLogSchema },
    ]),
  ],
  controllers: [AdminSellersController],
  providers: [AdminSellersService, AdminSellerDeletionService],
})
export class AdminSellersModule {}
