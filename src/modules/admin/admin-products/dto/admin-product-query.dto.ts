import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const ADMIN_PRODUCT_STATUSES = ['enabled', 'disabled'] as const;
export const ADMIN_PRODUCT_PUBLICATIONS = ['published', 'unpublished'] as const;
export const ADMIN_PRODUCT_STOCK_BUCKETS = ['in', 'low', 'out'] as const;

/**
 * Query contract for `GET /admin/products`.
 *
 * Deliberately has no `sort`/`order`: the admin catalogue uses a fixed
 * `{ createdAt: -1, _id: -1 }` ordering (plan D21). Dates are parsed/validated in the service.
 */
export class AdminProductQueryDto {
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

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  sellerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  subCategoryId?: string;

  @ApiPropertyOptional({ enum: ADMIN_PRODUCT_STATUSES })
  @IsOptional()
  @IsIn(ADMIN_PRODUCT_STATUSES)
  status?: (typeof ADMIN_PRODUCT_STATUSES)[number];

  @ApiPropertyOptional({ enum: ADMIN_PRODUCT_PUBLICATIONS })
  @IsOptional()
  @IsIn(ADMIN_PRODUCT_PUBLICATIONS)
  publication?: (typeof ADMIN_PRODUCT_PUBLICATIONS)[number];

  @ApiPropertyOptional({ enum: ADMIN_PRODUCT_STOCK_BUCKETS })
  @IsOptional()
  @IsIn(ADMIN_PRODUCT_STOCK_BUCKETS)
  stock?: (typeof ADMIN_PRODUCT_STOCK_BUCKETS)[number];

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

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;
}
