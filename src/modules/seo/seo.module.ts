import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { Store, StoreSchema } from '../stores/schemas/store.schema';
import { StoresModule } from '../stores/stores.module';
import { SeoController } from './seo.controller';
import { SeoService } from './seo.service';

/**
 * Sitemap read model. Read-only and additive: it owns no writes and registers the product
 * schema locally so the dependency on stores/products stays one-directional.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: Store.name, schema: StoreSchema },
    ]),
    StoresModule,
  ],
  controllers: [SeoController],
  providers: [SeoService],
})
export class SeoModule {}
