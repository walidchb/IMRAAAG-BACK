import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const ADMIN_CATEGORY_LEVELS = ['all', 'category', 'subcategory'] as const;
export const ADMIN_CATEGORY_PUBLICATIONS = ['all', 'published', 'unpublished'] as const;

/**
 * Query contract for `GET /admin/categories`.
 *
 * Deliberately has no `sort`/`order`: the admin taxonomy view uses a fixed
 * `{ createdAt: -1, _id: -1 }` ordering. Dates are parsed/validated in the service.
 */
export class AdminCategoryQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  storeId?: string;

  @ApiPropertyOptional({ enum: ADMIN_CATEGORY_LEVELS })
  @IsOptional()
  @IsIn(ADMIN_CATEGORY_LEVELS)
  level?: (typeof ADMIN_CATEGORY_LEVELS)[number] = 'all';

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  parentCategoryId?: string;

  @ApiPropertyOptional({ enum: ADMIN_CATEGORY_PUBLICATIONS })
  @IsOptional()
  @IsIn(ADMIN_CATEGORY_PUBLICATIONS)
  publication?: (typeof ADMIN_CATEGORY_PUBLICATIONS)[number] = 'all';

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  createdFrom?: string;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  createdTo?: string;
}
