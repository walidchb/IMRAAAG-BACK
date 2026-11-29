import {
  IsBoolean,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

/**
 * The only fields an admin may edit. Mirrors the supported subset of `UpdateProductDto`.
 *
 * Deliberately absent: `image`, `images`, `slug`, `storeId`, `vendorEmail`, `vendorId` and
 * `isArchived`. Ownership and the archive dimension are never client-settable; `isArchived`
 * changes only through the dedicated archive/restore routes.
 */
export class AdminUpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  nameEn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  nameAr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  nameFr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  storyEn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  storyAr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  storyFr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  subCategory?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  originalPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price?: number;

  @ApiPropertyOptional({ description: 'Low-stock alert threshold for the product' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  lowStockThreshold?: number;

  @ApiPropertyOptional({ description: 'Weight in kg' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  weight?: number;

  @ApiPropertyOptional({ description: 'Whether the product is publicly visible' })
  @IsOptional()
  @IsBoolean()
  published?: boolean;
}
