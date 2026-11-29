import { IsMongoId } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AdminCategoryParamDto {
  @ApiProperty()
  @IsMongoId()
  categoryId!: string;
}

export class AdminSubcategoryParamDto {
  @ApiProperty()
  @IsMongoId()
  categoryId!: string;

  @ApiProperty()
  @IsMongoId()
  subId!: string;
}
