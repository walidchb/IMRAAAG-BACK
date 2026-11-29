import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ORDER_STATUS_VALUES } from '../../../../common/constants/order-statuses.const';

/**
 * The only write the Admin Panel performs on an order: one status transition.
 *
 * `forbidNonWhitelisted` rejects any other field, so an admin can never slip an `items`,
 * `total` or `customer` edit through this route. `expectedUpdatedAt` drives the same
 * optimistic-concurrency check the seller path uses.
 */
export class UpdateAdminOrderStatusDto {
  @ApiPropertyOptional({ enum: ORDER_STATUS_VALUES })
  @IsString()
  @IsIn(ORDER_STATUS_VALUES)
  status: string;

  @ApiPropertyOptional({ description: 'Expected updatedAt timestamp for conflict detection' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  expectedUpdatedAt?: string;
}
