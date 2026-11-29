import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminProtected } from '../decorators/admin-protected.decorator';
import { CurrentAdmin } from '../decorators/current-admin.decorator';
import type { AdminPrincipal } from '../decorators/current-admin.decorator';
import { AdminIdParamDto } from '../dto/admin-id-param.dto';
import { AdminSellersService } from './admin-sellers.service';
import { AdminSellerQueryDto } from './dto/admin-seller-query.dto';
import { UpdateAdminSellerStatusDto } from './dto/update-admin-seller-status.dto';

@ApiTags('Admin Sellers')
@AdminProtected()
@Controller('admin/sellers')
export class AdminSellersController {
  constructor(private readonly adminSellersService: AdminSellersService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'List, search, filter and paginate seller accounts' })
  list(@Query() query: AdminSellerQueryDto) {
    return this.adminSellersService.list(query);
  }

  @Get(':id')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Seller account details, owned store and memberships' })
  get(@Param() params: AdminIdParamDto) {
    return this.adminSellersService.get(params.id);
  }

  @Patch(':id/status')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Disable or reactivate a seller account' })
  setStatus(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param() params: AdminIdParamDto,
    @Body() dto: UpdateAdminSellerStatusDto,
  ) {
    return this.adminSellersService.setStatus(params.id, dto.isActive, admin.id);
  }

  @Post(':id/recovery-email')
  @Throttle({ default: { limit: 3, ttl: 300000 } })
  @ApiOperation({ summary: 'Send the seller a secure password reset email' })
  sendRecoveryEmail(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param() params: AdminIdParamDto,
  ) {
    return this.adminSellersService.sendRecoveryEmail(params.id, admin.id);
  }
}
