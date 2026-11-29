import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminProtected } from '../decorators/admin-protected.decorator';
import { CurrentAdmin } from '../decorators/current-admin.decorator';
import type { AdminPrincipal } from '../decorators/current-admin.decorator';
import { AdminIdParamDto } from '../dto/admin-id-param.dto';
import { AdminOrdersService } from './admin-orders.service';
import {
  AdminOrderCommuneQueryDto,
  AdminOrderQueryDto,
} from './dto/admin-order-query.dto';
import { UpdateAdminOrderStatusDto } from './dto/update-admin-order-status.dto';

@ApiTags('Admin Orders')
@AdminProtected()
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly adminOrdersService: AdminOrdersService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'List, search, filter and paginate orders across all stores' })
  list(@Query() query: AdminOrderQueryDto) {
    return this.adminOrdersService.list(query);
  }

  // Literal routes must be declared before `:id`, or Express matches "lookups" as an id.
  @Get('lookups')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Status, transition, carrier and territory catalogues' })
  lookups() {
    return this.adminOrdersService.getLookups();
  }

  @Get('communes')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Commune options for a wilaya filter' })
  communes(@Query() query: AdminOrderCommuneQueryDto) {
    return this.adminOrdersService.getCommunes(query.wilayaCode);
  }

  @Get(':id')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Full order detail across all stores' })
  get(@Param() params: AdminIdParamDto) {
    return this.adminOrdersService.get(params.id);
  }

  @Patch(':id/status')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Apply one allowed order status transition' })
  updateStatus(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param() params: AdminIdParamDto,
    @Body() dto: UpdateAdminOrderStatusDto,
  ) {
    return this.adminOrdersService.updateStatus(params.id, dto, admin);
  }
}
