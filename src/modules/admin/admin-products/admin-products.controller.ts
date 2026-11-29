import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminProtected } from '../decorators/admin-protected.decorator';
import { CurrentAdmin } from '../decorators/current-admin.decorator';
import type { AdminPrincipal } from '../decorators/current-admin.decorator';
import { AdminIdParamDto } from '../dto/admin-id-param.dto';
import { AdminProductsService } from './admin-products.service';
import { AdminProductQueryDto } from './dto/admin-product-query.dto';
import { AdminProductCategoryQueryDto } from './dto/admin-product-category-query.dto';
import { AdminUpdateProductDto } from './dto/admin-update-product.dto';

@ApiTags('Admin Products')
@AdminProtected()
@Controller('admin/products')
export class AdminProductsController {
  constructor(private readonly adminProductsService: AdminProductsService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'List, search, filter and paginate products across all stores' })
  list(@Query() query: AdminProductQueryDto) {
    return this.adminProductsService.list(query);
  }

  // Declared before `:id` so the literal path never gets swallowed by the id param.
  @Get('categories')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Non-deleted categories and subcategories for one store' })
  categories(@Query() query: AdminProductCategoryQueryDto) {
    return this.adminProductsService.listCategories(query.storeId);
  }

  @Get(':id')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Full product detail, variants matrix and related orders' })
  get(@Param() params: AdminIdParamDto) {
    return this.adminProductsService.get(params.id);
  }

  @Patch(':id')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Edit supported fields and/or publish/unpublish' })
  update(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param() params: AdminIdParamDto,
    @Body() dto: AdminUpdateProductDto,
  ) {
    return this.adminProductsService.update(params.id, dto, admin);
  }

  @Post(':id/archive')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Disable (archive) a product' })
  archive(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param() params: AdminIdParamDto,
  ) {
    return this.adminProductsService.archive(params.id, admin);
  }

  @Post(':id/restore')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Enable (restore) a product' })
  restore(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param() params: AdminIdParamDto,
  ) {
    return this.adminProductsService.restore(params.id, admin);
  }
}
