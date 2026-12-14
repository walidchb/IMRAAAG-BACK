import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { SeoService } from './seo.service';

/**
 * Public, credential-free, read-only sitemap data.
 *
 * The storefront's sitemap routes call these directly; they expose only the fields a sitemap
 * needs (id/slug/updatedAt, store slug/subdomain) and never private store/product data.
 */
@ApiTags('SEO')
@Controller('seo')
export class SeoController {
  constructor(private readonly seoService: SeoService) {}

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('sitemap/products')
  @ApiOperation({ summary: 'Published products for the sitemap (public, cursor paginated)' })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false, description: '1..100 (default 100)' })
  @ApiResponse({ status: 200, description: 'Sitemap product page' })
  listProducts(@Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    return this.seoService.listProducts(cursor, limit ? Number(limit) : undefined);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('sitemap/stores')
  @ApiOperation({ summary: 'Active stores for the sitemap (public, cursor paginated)' })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false, description: '1..100 (default 100)' })
  @ApiResponse({ status: 200, description: 'Sitemap store page' })
  listStores(@Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    return this.seoService.listStores(cursor, limit ? Number(limit) : undefined);
  }
}
