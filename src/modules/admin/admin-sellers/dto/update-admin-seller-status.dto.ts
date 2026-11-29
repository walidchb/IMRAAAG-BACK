import { IsBoolean } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** `false` disables the seller account, `true` reactivates it. */
export class UpdateAdminSellerStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}
