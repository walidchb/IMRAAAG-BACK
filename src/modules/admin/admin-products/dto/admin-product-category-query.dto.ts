import { IsMongoId } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** Store-scoped category lookup for the products list filters and edit dialog. */
export class AdminProductCategoryQueryDto {
  @ApiProperty({ description: 'The store whose categories and subcategories are returned' })
  @IsMongoId()
  storeId: string;
}
