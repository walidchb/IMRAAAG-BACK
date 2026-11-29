import { Module } from '@nestjs/common';
import { AdminAuthModule } from './admin-auth/admin-auth.module';
import { AdminAccountsModule } from './admin-accounts/admin-accounts.module';
import { AdminStoresModule } from './admin-stores/admin-stores.module';
import { AdminSellersModule } from './admin-sellers/admin-sellers.module';
import { AdminOrdersModule } from './admin-orders/admin-orders.module';
import { AdminProductsModule } from './admin-products/admin-products.module';
import { AdminCategoriesModule } from './admin-categories/admin-categories.module';
import { AdminPlansModule } from '../subscriptions/admin-plans.module';
import { AdminSubscriptionsModule } from '../subscriptions/admin-subscriptions.module';

@Module({
  imports: [
    AdminAuthModule,
    AdminAccountsModule,
    AdminStoresModule,
    AdminSellersModule,
    AdminOrdersModule,
    AdminProductsModule,
    AdminCategoriesModule,
    AdminPlansModule,
    AdminSubscriptionsModule,
  ],
})
export class AdminModule {}

