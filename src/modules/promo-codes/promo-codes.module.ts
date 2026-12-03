import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { AuditModule } from '../audit/audit.module';
import { StoresModule } from '../stores/stores.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { StoreSubscriptionGuard } from '../subscriptions/guards/store-subscription.guard';
import { PromoCodesController } from './promo-codes.controller';
import { PromoCodesService } from './promo-codes.service';
import { PromoCode, PromoCodeSchema } from './schemas/promo-code.schema';

/**
 * Order-level promo codes. Direction: `OrdersModule → PromoCodesModule → StoresModule`
 * (acyclic). This module never imports `OrdersModule`.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PromoCode.name, schema: PromoCodeSchema },
      { name: Product.name, schema: ProductSchema },
    ]),
    StoresModule,
    AuditModule,
    SubscriptionsModule,
  ],
  controllers: [PromoCodesController],
  providers: [PromoCodesService, StoreSubscriptionGuard],
  exports: [PromoCodesService, MongooseModule],
})
export class PromoCodesModule {}
