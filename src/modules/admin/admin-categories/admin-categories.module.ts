import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { Category, CategorySchema } from '../../categories/schemas/category.schema';
import {
  SubCategory,
  SubCategorySchema,
} from '../../categories/schemas/sub-category.schema';
import { Product, ProductSchema } from '../../products/schemas/product.schema';
import { Store, StoreSchema } from '../../stores/schemas/store.schema';
import { AdminCategoriesController } from './admin-categories.controller';
import { AdminCategoriesService } from './admin-categories.service';

/**
 * Admin Categories V1 — a read-only, admin-only view over the existing store-owned
 * `categories` + `subcategories` collections.
 *
 * The four sources are registered locally (mirroring `AdminProductsModule`) so this module
 * pulls no write dependencies from `CategoriesModule`, `ProductsModule` or `StoresModule`.
 * Every query is a read (`find`, `findOne`, `countDocuments`, `aggregate`).
 */
@Module({
  imports: [
    AdminAuthModule,
    MongooseModule.forFeature([
      { name: Category.name, schema: CategorySchema },
      { name: SubCategory.name, schema: SubCategorySchema },
      { name: Product.name, schema: ProductSchema },
      { name: Store.name, schema: StoreSchema },
    ]),
  ],
  controllers: [AdminCategoriesController],
  providers: [AdminCategoriesService],
})
export class AdminCategoriesModule {}
