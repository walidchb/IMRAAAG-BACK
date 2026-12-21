import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { StoresModule } from '../stores/stores.module';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { Category, CategorySchema } from '../categories/schemas/category.schema';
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
    ]),
    StoresModule,
  ],
  controllers: [StorefrontController, PublicStorefrontController],
  providers: [StorefrontService],
  exports: [StorefrontService, MongooseModule],
})
export class StorefrontModule {}
