import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { StoresModule } from '../stores/stores.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { DesignerSubscriptionGuard } from '../subscriptions/guards/designer-subscription.guard';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { Category, CategorySchema } from '../categories/schemas/category.schema';
import { Box, BoxSchema } from '../boxes/schemas/box.schema';
import {
  StorefrontConfig,
  StorefrontConfigSchema,
} from './schemas/storefront-config.schema';
import { StorefrontService } from './storefront.service';
import { StorefrontController } from './storefront.controller';
import { PublicStorefrontController } from './public-storefront.controller';

/**
 * Storefront homepage builder. Direction: `StorefrontModule -> StoresModule` (acyclic);
 * StoresModule registers the config schema directly for its deletion cascade.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: StorefrontConfig.name, schema: StorefrontConfigSchema },
      { name: Product.name, schema: ProductSchema },
      { name: Category.name, schema: CategorySchema },
      { name: Box.name, schema: BoxSchema },
    ]),
    StoresModule,
    SubscriptionsModule,
  ],
  controllers: [StorefrontController, PublicStorefrontController],
  providers: [StorefrontService, DesignerSubscriptionGuard],
  exports: [StorefrontService, MongooseModule],
})
export class StorefrontModule {}
