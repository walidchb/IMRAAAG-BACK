import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const ADMIN_SELLER_STATUSES = ['active', 'disabled'] as const;
export const ADMIN_SELLER_STORE_FILTERS = ['yes', 'no'] as const;
export const ADMIN_SELLER_SORTS = ['createdAt', 'fullName', 'lastLogin'] as const;

/** Query contract for `GET /admin/sellers`. Dates are parsed in the service. */
export class AdminSellerQueryDto {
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

  @ApiPropertyOptional({ enum: ADMIN_SELLER_STATUSES })
  @IsOptional()
  @IsIn(ADMIN_SELLER_STATUSES)
  status?: (typeof ADMIN_SELLER_STATUSES)[number];

  @ApiPropertyOptional({ enum: ADMIN_SELLER_STORE_FILTERS })
  @IsOptional()
  @IsIn(ADMIN_SELLER_STORE_FILTERS)
  hasStore?: (typeof ADMIN_SELLER_STORE_FILTERS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  createdFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  createdTo?: string;

  @ApiPropertyOptional({ enum: ADMIN_SELLER_SORTS, default: 'createdAt' })
  @IsOptional()
  @IsIn(ADMIN_SELLER_SORTS)
  sort?: (typeof ADMIN_SELLER_SORTS)[number] = 'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc' = 'desc';
}
