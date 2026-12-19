import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class PublishStorefrontDto {
  @ApiProperty({ description: 'The draftRevision being published' })
  @IsInt()
  @Min(0)
  expectedDraftRevision: number;
}
