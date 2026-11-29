import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { OrdersModule } from '../../orders/orders.module';
import { StoresModule } from '../../stores/stores.module';
import { UsersModule } from '../../users/users.module';
import { DeliveryModule } from '../../delivery/delivery.module';
import { DeliveryStatusModule } from '../../delivery/delivery-status/delivery-status.module';
import { TerritoriesModule } from '../../territories/territories.module';
import { AdminOrdersController } from './admin-orders.controller';
import { AdminOrdersService } from './admin-orders.service';

/**
 * Admin Orders V1 — a global, admin-only view over the existing `orders` collection.
 *
 * Reads are whitelisted projections with batch enrichment. The only write delegates to
 * `OrdersService.update`, so the transition map, inventory atomicity, carrier booking,
 * history and audit all behave exactly as they do for a seller. No schema, collection,
 * status or error code is introduced.
 */
@Module({
  imports: [
    AdminAuthModule,
    OrdersModule,
    StoresModule,
    UsersModule,
    DeliveryModule,
    DeliveryStatusModule,
    TerritoriesModule,
  ],
  controllers: [AdminOrdersController],
  providers: [AdminOrdersService],
})
export class AdminOrdersModule {}
