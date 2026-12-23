import { Body, Controller, Get, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role } from '../../common/constants/roles.enum';
import { StorePermission } from '../../common/constants/store-permissions.const';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../team/decorators/require-permissions.decorator';
import { StoresService } from '../stores/stores.service';
import { DesignerSubscriptionGuard } from '../subscriptions/guards/designer-subscription.guard';
import { UpdateStorefrontDraftDto } from './dto/update-storefront-draft.dto';
import { SetStorefrontModeDto } from './dto/set-storefront-mode.dto';
import { PublishStorefrontDto } from './dto/publish-storefront.dto';
import { RestorePreviousDto } from './dto/restore-previous.dto';
import { StorefrontService } from './storefront.service';

@ApiTags('Storefront')
@ApiBearerAuth()
@Controller('storefront')
@UseGuards(DesignerSubscriptionGuard)
export class StorefrontController {
  constructor(
    private readonly storefrontService: StorefrontService,
    private readonly storesService: StoresService,
  ) {}

  /**
   * Session-derived store only: body/query `storeId`/`vendorEmail`/seller identifiers are
   * never accepted (and the strict ValidationPipe rejects unknown properties anyway).
   */
  private async storeFor(req: any) {
    return this.storesService.findByMemberIdOrThrow(String(req.user.id));
  }

  private actorFor(req: any): string {
    return String(req.user?.email ?? req.user?.id ?? 'vendor');
  }

  private withStoreName(store: { storeName?: string }, state: Record<string, unknown>) {
    return { ...state, storeName: store.storeName };
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.STORE_UPDATE)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('me')
  @ApiOperation({ summary: 'Get the session store storefront designer state' })
  @ApiResponse({ status: 200, description: 'Designer state (mode, draft, published, revisions)' })
  async getMine(@Req() req: any) {
    const store = await this.storeFor(req);
    const state = await this.storefrontService.getMine(store._id);
    return this.withStoreName(store as any, state as any);
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.STORE_UPDATE)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Put('me/draft')
  @ApiOperation({ summary: 'Save the storefront draft (optimistic revision check)' })
  @ApiResponse({ status: 200, description: 'Draft saved' })
  @ApiResponse({ status: 400, description: 'Invalid storefront configuration' })
  @ApiResponse({ status: 409, description: 'Configuration was changed in another session' })
  async saveDraft(@Body() dto: UpdateStorefrontDraftDto, @Req() req: any) {
    const store = await this.storeFor(req);
    const state = await this.storefrontService.saveDraft(
      store._id,
      this.actorFor(req),
      dto.config,
      dto.expectedRevision,
    );
    return this.withStoreName(store as any, state as any);
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.STORE_UPDATE)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('me/publish')
  @ApiOperation({ summary: 'Publish the stored storefront draft' })
  @ApiResponse({ status: 200, description: 'Published' })
  @ApiResponse({ status: 400, description: 'Invalid or missing draft' })
  @ApiResponse({ status: 409, description: 'Concurrent publish / revision conflict' })
  async publish(@Body() dto: PublishStorefrontDto, @Req() req: any) {
    const store = await this.storeFor(req);
    const state = await this.storefrontService.publish(
      store._id,
      this.actorFor(req),
      dto.expectedDraftRevision,
    );
    return this.withStoreName(store as any, state as any);
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.STORE_UPDATE)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Patch('me/mode')
  @ApiOperation({ summary: 'Switch storefront mode (default/custom); saved config is preserved' })
  @ApiResponse({ status: 200, description: 'Mode updated' })
  @ApiResponse({ status: 409, description: 'Revision conflict' })
  async setMode(@Body() dto: SetStorefrontModeDto, @Req() req: any) {
    const store = await this.storeFor(req);
    const state = await this.storefrontService.setMode(
      store._id,
      dto.mode,
      dto.expectedRevision,
    );
    return this.withStoreName(store as any, state as any);
  }

  @Roles(Role.VENDOR, Role.ADMIN)
  @RequirePermissions(StorePermission.STORE_UPDATE)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('me/restore-previous')
  @ApiOperation({ summary: 'Copy the previously published configuration into the draft' })
  @ApiResponse({ status: 200, description: 'Draft replaced with the previous published snapshot' })
  @ApiResponse({ status: 409, description: 'No previous snapshot or revision conflict' })
  async restorePrevious(@Body() dto: RestorePreviousDto, @Req() req: any) {
    const store = await this.storeFor(req);
    const state = await this.storefrontService.restorePrevious(
      store._id,
      this.actorFor(req),
      dto.expectedRevision,
    );
    return this.withStoreName(store as any, state as any);
  }
}
