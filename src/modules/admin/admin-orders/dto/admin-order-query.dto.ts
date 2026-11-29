import { Type } from 'class-transformer';
import {
  IsBooleanString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ORDER_STATUS_VALUES } from '../../../../common/constants/order-statuses.const';
import { ORDER_SOURCE_VALUES } from '../../../../common/constants/order-sources.const';

export const ADMIN_ORDER_PAYMENT_METHODS = ['COD', 'CASH'] as const;
export const ADMIN_ORDER_SORTS = ['createdAt', 'date', 'orderNo', 'total'] as const;

/** Query contract for `GET /admin/orders`. Dates are parsed/validated in the service. */
export class AdminOrderQueryDto {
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
  @IsString()
  @MaxLength(40)
  storeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  sellerId?: string;

  @ApiPropertyOptional({ enum: ORDER_STATUS_VALUES })
  @IsOptional()
  @IsIn(ORDER_STATUS_VALUES)
  status?: string;

  @ApiPropertyOptional({ enum: ORDER_SOURCE_VALUES })
  @IsOptional()
  @IsIn(ORDER_SOURCE_VALUES)
  source?: string;

  @ApiPropertyOptional({ enum: ADMIN_ORDER_PAYMENT_METHODS })
  @IsOptional()
  @IsIn(ADMIN_ORDER_PAYMENT_METHODS)
  paymentMethod?: string;

  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  deliveryCompanyId?: string;

  @ApiPropertyOptional({ maxLength: 10 })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  wilaya?: string;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  commune?: string;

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
  minTotal?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxTotal?: number;

  @ApiPropertyOptional({ enum: ['true', 'false'], default: 'false' })
  @IsOptional()
  @IsBooleanString()
  archived?: string = 'false';

  @ApiPropertyOptional({ enum: ADMIN_ORDER_SORTS, default: 'createdAt' })
  @IsOptional()
  @IsIn(ADMIN_ORDER_SORTS)
  sort?: (typeof ADMIN_ORDER_SORTS)[number] = 'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc' = 'desc';
}

/** Commune lookup query for `GET /admin/orders/communes`. */
export class AdminOrderCommuneQueryDto {
  @ApiPropertyOptional({ description: 'Wilaya code (1-2 digits)' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  wilayaCode?: string;
}
