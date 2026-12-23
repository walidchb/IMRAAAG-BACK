import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';
import { StoresService } from '../../stores/stores.service';
import { SubscriptionAccessService } from '../subscription-access.service';

/**
 * IMRAAAH Designer feature gate. Mirrors the POS entitlement gate: the Owner's `*` permission
 * satisfies the permission guard but cannot bypass this subscription fact. Unlike POS, the
 * Designer feature follows the assigned plan whenever subscriptions are enabled, independently
 * of the broader feature-enforcement rollout switch. A no-op only while subscriptions are off.
 */
@Injectable()
export class DesignerSubscriptionGuard implements CanActivate {
  private readonly logger = new Logger(DesignerSubscriptionGuard.name);

  constructor(
    private readonly accessService: SubscriptionAccessService,
    private readonly storesService: StoresService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      !this.accessService.isEnabled() &&
      !this.accessService.isFeatureEnforcementEnabled()
    ) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const user = req.user as { id?: string; role?: string } | undefined;
    // Authentication/role rejection is someone else's job; admins have no store membership.
    if (!user?.id || user.role === 'ADMIN') return true;

    const store = await this.storesService.findByMemberIdOrThrow(user.id);
    const capabilities = await this.accessService.getCapabilities(String(store._id));
    if (!capabilities.canUseDesigner) {
      this.logger.warn(
        `[subscriptions] Designer rejected: feature not included store=${String(store._id)}`,
      );
      throw new AppException(AppErrorCode.SUBSCRIPTION_FEATURE_NOT_INCLUDED, {
        feature: 'designer',
      });
    }
    return true;
  }
}
