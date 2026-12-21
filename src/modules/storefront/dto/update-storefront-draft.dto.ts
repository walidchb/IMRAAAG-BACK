import { ApiProperty } from '@nestjs/swagger';
import { IsDefined, IsInt, IsObject, Min } from 'class-validator';

/**
 * `PUT /api/storefront/me/draft`.
 *
 * The nested configuration is validated by the pure `validateStorefrontConfig` grammar in the
 * service (sections are a discriminated union that class-validator cannot express cleanly).
 * The strict global ValidationPipe still rejects unknown top-level keys.
 */
export class UpdateStorefrontDraftDto {
  @ApiProperty({ type: Object, description: 'Full storefront configuration payload' })
  @IsDefined()
  @IsObject()
  config: Record<string, unknown>;

  @ApiProperty({ description: 'Current draftRevision (0 for a store with no row)' })
  @IsInt()
  @Min(0)
  expectedRevision: number;
}
