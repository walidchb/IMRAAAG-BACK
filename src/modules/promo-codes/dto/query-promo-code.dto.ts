import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const PROMO_CODE_STATUS_FILTERS = [
  'active',
  'scheduled',
  'expired',
  'disabled',
  'exhausted',
] as const;

export const PROMO_CODE_SORTS = [
  'newest',
  'oldest',
  'code',
  'startsAt',
  'endsAt',
  'usedCount',
] as const;

export class QueryPromoCodeDto {
  @ApiPropertyOptional({ description: 'Match against code / description' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: PROMO_CODE_STATUS_FILTERS })
  @IsOptional()
  @IsIn(PROMO_CODE_STATUS_FILTERS as unknown as string[])
  status?: (typeof PROMO_CODE_STATUS_FILTERS)[number];

  @ApiPropertyOptional({ enum: ['percentage', 'fixed'] })
  @IsOptional()
  @IsIn(['percentage', 'fixed'])
  discountType?: 'percentage' | 'fixed';

  @ApiPropertyOptional({ description: 'Only codes overlapping [validFrom, ...)' })
  @IsOptional()
  @IsString()
  validFrom?: string;

  @ApiPropertyOptional({ description: 'Only codes overlapping (..., validTo)' })
  @IsOptional()
  @IsString()
  validTo?: string;

  @ApiPropertyOptional({ enum: PROMO_CODE_SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(PROMO_CODE_SORTS as unknown as string[])
  sort?: (typeof PROMO_CODE_SORTS)[number];

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
