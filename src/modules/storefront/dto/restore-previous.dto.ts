import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class RestorePreviousDto {
  @ApiProperty({ description: 'Current draftRevision' })
  @IsInt()
  @Min(0)
  expectedRevision: number;
}
