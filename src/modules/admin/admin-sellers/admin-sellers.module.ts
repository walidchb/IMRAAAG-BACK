import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { AuthModule } from '../../auth/auth.module';
import { UsersModule } from '../../users/users.module';
import { StoresModule } from '../../stores/stores.module';
import { AdminSellersController } from './admin-sellers.controller';
import { AdminSellersService } from './admin-sellers.service';

@Module({
  imports: [AdminAuthModule, UsersModule, StoresModule, AuthModule],
  controllers: [AdminSellersController],
  providers: [AdminSellersService],
})
export class AdminSellersModule {}
