import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { STOREFRONT_MODES } from '../storefront.constants';
import type { StorefrontMode } from '../storefront.constants';

export class SetStorefrontModeDto {
  @ApiProperty({ enum: STOREFRONT_MODES })
  @IsIn(STOREFRONT_MODES)
  mode: StorefrontMode;

  @ApiPropertyOptional({ description: 'Optional optimistic revision check' })
  @IsOptional()
  @IsInt()
  @Min(0)
  expectedRevision?: number;
}
