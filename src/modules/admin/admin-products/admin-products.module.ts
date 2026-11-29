import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { ProductsModule } from '../../products/products.module';
import { InventoryModule } from '../../inventory/inventory.module';
import { StoresModule } from '../../stores/stores.module';
import { UsersModule } from '../../users/users.module';
import {
  ProductVariant,
  ProductVariantSchema,
} from '../../inventory/schemas/product-variant.schema';
import {
  InventoryBalance,
  InventoryBalanceSchema,
} from '../../inventory/schemas/inventory-balance.schema';
import { AdminProductsController } from './admin-products.controller';
import { AdminProductsService } from './admin-products.service';

/**
 * Admin Products V1 — a global, admin-only view over the existing `products` collection.
 *
 * Reads are whitelisted projections with batch enrichment. Writes delegate to
 * `ProductsService.update` (edit + publish/unpublish) and `ProductsService.archive` /
 * `restore` (disable/enable), so every domain rule (archived refusal, price <= original,
 * category ownership, slug, subscription cap, live-order archive guard) is preserved.
 *
 * `ProductVariant` and `InventoryBalance` are registered here only for the stock-bucket
 * aggregation; `InventoryModule` itself is not modified.
 */
@Module({
  imports: [
    AdminAuthModule,
    ProductsModule,
    InventoryModule,
    StoresModule,
    UsersModule,
    MongooseModule.forFeature([
      { name: ProductVariant.name, schema: ProductVariantSchema },
      { name: InventoryBalance.name, schema: InventoryBalanceSchema },
    ]),
  ],
  controllers: [AdminProductsController],
  providers: [AdminProductsService],
})
export class AdminProductsModule {}
