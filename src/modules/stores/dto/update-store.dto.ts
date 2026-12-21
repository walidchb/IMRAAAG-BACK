import {
  IsString,
  IsOptional,
  IsEmail,
  IsArray,
  ArrayMaxSize,
  ValidateNested,
  MaxLength,
  IsUrl,
  IsBoolean,
  IsNotEmpty,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Treats an empty/whitespace-only string as "not provided".
 *
 * `@IsOptional()` only skips validators for `null`/`undefined` - an empty string still runs
 * them, so the vendor edit form (which posts `storeLogo: ''`/`coverImage: ''` for a store
 * that has no image yet) was rejected by `@IsUrl()`/`@IsEmail()` with a 400. Optional
 * fields must tolerate being cleared.
 */
const EmptyToUndefined = () =>
  Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value));

/**
 * Optional URL fields the vendor must be able to **clear**. `EmptyToUndefined` would turn the
 * field into "not provided", leaving the old link in place forever; `null` explicitly clears it.
 */
const EmptyToNull = () =>
  Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? null : value));

export class StorePhoneContactDto {
  @ApiPropertyOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  phone: string;

  @ApiPropertyOptional({ description: 'Free-text service label (e.g. Customer service)' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  label?: string;

  @ApiPropertyOptional({ description: 'Show a WhatsApp contact button for this number' })
  @IsOptional()
  @IsBoolean()
  whatsapp?: boolean;
}

export class SocialMediaDto {
  @ApiPropertyOptional()
  @EmptyToUndefined()
  @IsOptional()
  @IsUrl()
  @MaxLength(2048)
  instagram?: string;

  @ApiPropertyOptional()
  @EmptyToUndefined()
  @IsOptional()
  @IsUrl()
  @MaxLength(2048)
  facebook?: string;

  @ApiPropertyOptional()
  @EmptyToUndefined()
  @IsOptional()
  @IsUrl()
  @MaxLength(2048)
  tiktok?: string;
}

class UpdateAddressDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  street?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  country?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  postalCode?: string;
}

export class UpdateStoreDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  storeName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional()
  @EmptyToUndefined()
  @IsOptional()
  @IsEmail()
  contactEmail?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  contactPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  contactPhones?: string[];

  @ApiPropertyOptional({ description: 'Structured phone entries with service label and WhatsApp flag' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => StorePhoneContactDto)
  phoneContacts?: StorePhoneContactDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  commune?: string;

  @ApiPropertyOptional({ description: 'Full physical street address (single free-text line)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  streetAddress?: string;

  @ApiPropertyOptional({ description: 'Optional Google Maps link to the physical store location' })
  @EmptyToNull()
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2048)
  googleMapsUrl?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => SocialMediaDto)
  socialMedia?: SocialMediaDto;

  @ApiPropertyOptional({
    description: 'Opt this store into variant inventory. Default false.',
  })
  @IsOptional()
  @IsBoolean()
  inventoryEnabled?: boolean;

  @ApiPropertyOptional()
  @EmptyToUndefined()
  @IsOptional()
  @IsUrl()
  @MaxLength(2048)
  storeLogo?: string;

  @ApiPropertyOptional({
    description: 'Square PNG favicon URL derived from the store logo (optional).',
  })
  @EmptyToNull()
  @IsOptional()
  @IsUrl()
  @MaxLength(2048)
  storeLogoIcon?: string | null;

  @ApiPropertyOptional()
  @EmptyToUndefined()
  @IsOptional()
  @IsUrl()
  @MaxLength(2048)
  coverImage?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  wilaya?: string;

  @ApiPropertyOptional({ description: 'Store categories (max 3)' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(3)
  categories?: string[];

  @ApiPropertyOptional({ description: 'Store tagline (one phrase)' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  tagline?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateAddressDto)
  address?: UpdateAddressDto;
}
