import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminProtected } from '../decorators/admin-protected.decorator';
import { AdminCategoriesService } from './admin-categories.service';
import { AdminCategoryQueryDto } from './dto/admin-category-query.dto';
import {
  AdminCategoryParamDto,
  AdminSubcategoryParamDto,
} from './dto/admin-category-param.dto';

@ApiTags('Admin Categories')
@AdminProtected()
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly adminCategoriesService: AdminCategoriesService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({
    summary: 'List, search, filter and paginate categories and subcategories across all stores',
  })
  list(@Query() query: AdminCategoryQueryDto) {
    return this.adminCategoriesService.list(query);
  }

  // Declared before `:categoryId` so the deeper literal path never gets swallowed by the param.
  @Get(':categoryId/subcategories/:subId')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Subcategory detail and its owning store/parent category' })
  getSubcategory(@Param() params: AdminSubcategoryParamDto) {
    return this.adminCategoriesService.getSubcategory(params.categoryId, params.subId);
  }

  @Get(':categoryId')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({ summary: 'Category detail, its store and subcategories' })
  getCategory(@Param() params: AdminCategoryParamDto) {
    return this.adminCategoriesService.getCategory(params.categoryId);
  }
}
