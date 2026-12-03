import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role } from '../../common/constants/roles.enum';
import { StorePermission } from '../../common/constants/store-permissions.const';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../team/decorators/require-permissions.decorator';
import { StoresService } from '../stores/stores.service';
import { StoreSubscriptionGuard } from '../subscriptions/guards/store-subscription.guard';
import { CreatePromoCodeDto } from './dto/create-promo-code.dto';
import { QueryPromoCodeDto } from './dto/query-promo-code.dto';
import { UpdatePromoCodeDto } from './dto/update-promo-code.dto';
import { PromoCodesService } from './promo-codes.service';

@ApiTags('Promo Codes')
@Controller('promo-codes')
@UseGuards(StoreSubscriptionGuard)
export class PromoCodesController {
  constructor(
    private readonly promoCodesService: PromoCodesService,
    private readonly storesService: StoresService,
  ) {}

  /** Resolves the owning store from the session only; a body/query `storeId` is ignored. */
  private async storeFor(req: any) {
    return this.storesService.findByMemberIdOrThrow(String(req.user.id));
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.PROMO_CODES_VIEW)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Get()
  @ApiOperation({ summary: 'List the session store promo codes with derived status + summary' })
  async list(@Query() query: QueryPromoCodeDto, @Req() req: any) {
    const store = await this.storeFor(req);
    return this.promoCodesService.list(store._id, query);
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.PROMO_CODES_VIEW)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Get(':id')
  @ApiOperation({ summary: 'Get one promo code' })
  @ApiResponse({ status: 404, description: 'Promo code not found' })
  async findOne(@Param('id') id: string, @Req() req: any) {
    const store = await this.storeFor(req);
    return this.promoCodesService.findOne(store._id, id);
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.PROMO_CODES_MANAGE)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post()
  @ApiOperation({ summary: 'Create a promo code' })
  async create(@Body() dto: CreatePromoCodeDto, @Req() req: any) {
    const store = await this.storeFor(req);
    return this.promoCodesService.create(store._id, dto, String(req.user.id));
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.PROMO_CODES_MANAGE)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Patch(':id')
  @ApiOperation({ summary: 'Edit a promo code / enable-disable toggle' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdatePromoCodeDto,
    @Req() req: any,
  ) {
    const store = await this.storeFor(req);
    return this.promoCodesService.update(store._id, id, dto, String(req.user.id));
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.PROMO_CODES_DELETE)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Delete(':id')
  @ApiOperation({ summary: 'Soft-delete a promo code' })
  async remove(@Param('id') id: string, @Req() req: any) {
    const store = await this.storeFor(req);
    return this.promoCodesService.remove(store._id, id, String(req.user.id));
  }
}
