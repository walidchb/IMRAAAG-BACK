import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { StorefrontService } from './storefront.service';

/**
 * Unauthenticated storefront configuration read. Exposes only `{ storeId, mode, published }`;
 * drafts, previous snapshots, revisions and seller identity are never selected or returned.
 */
@ApiTags('Storefront')
@Controller('storefront/public')
export class PublicStorefrontController {
  constructor(private readonly storefrontService: StorefrontService) {}

  @Public()
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @Get(':storeId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Get the published storefront configuration for a store (public)' })
  @ApiResponse({ status: 200, description: 'Public storefront configuration' })
  @ApiResponse({ status: 400, description: 'Invalid store id' })
  @ApiResponse({ status: 404, description: 'Store not found' })
  @ApiResponse({ status: 403, description: 'Store is not active' })
  getPublic(@Param('storeId') storeId: string) {
    return this.storefrontService.getPublic(storeId);
  }
}
