import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Create an order-level promo code (PROMO-CODES-IMPLEMENTATION-PLAN.md §11.1). */
export class CreatePromoCodeDto {
  @ApiProperty({ description: 'Code (3–32 letters/digits/_/-, case-insensitive)' })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{3,32}$/)
  code: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ enum: ['percentage', 'fixed'] })
  @IsIn(['percentage', 'fixed'])
  discountType: 'percentage' | 'fixed';

  @ApiProperty({ description: 'Percentage 1–100, or fixed DZD >= 1' })
  @IsInt()
  @Min(1)
  discountValue: number;

  @ApiPropertyOptional({ description: 'Percentage-only cap on the discount' })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxDiscountAmount?: number;

  @ApiProperty({ enum: ['all', 'products'] })
  @IsIn(['all', 'products'])
  appliesTo: 'all' | 'products';

  @ApiPropertyOptional({ description: "The seller's product ids (required when appliesTo=products)" })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  productIds?: string[];

  @ApiProperty({ description: 'ISO-8601 instant with an explicit offset' })
  @IsString()
  startsAt: string;

  @ApiProperty({ description: 'ISO-8601 instant with an explicit offset' })
  @IsString()
  endsAt: string;

  @ApiPropertyOptional({ description: 'null/omitted = unlimited' })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxUses?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}
