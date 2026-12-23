import { ExecutionContext } from '@nestjs/common';
import { DesignerSubscriptionGuard } from './designer-subscription.guard';
import { StorefrontController } from '../../storefront/storefront.controller';
import { UploadController } from '../../upload/upload.controller';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';

function context(user: any): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => StorefrontController.prototype.getMine,
    getClass: () => StorefrontController,
  } as unknown as ExecutionContext;
}

function setup(options: {
  enabled?: boolean;
  featureEnforcement?: boolean;
  canUseDesigner?: boolean;
}) {
  const accessService: any = {
    isEnabled: jest.fn(() => options.enabled ?? true),
    isFeatureEnforcementEnabled: jest.fn(() => options.featureEnforcement ?? false),
    getCapabilities: jest.fn(async () => ({
      canUseDesigner: options.canUseDesigner ?? false,
    })),
  };
  const storesService: any = {
    findByMemberIdOrThrow: jest.fn(async () => ({ _id: 'store-1' })),
  };
  const guard = new DesignerSubscriptionGuard(accessService, storesService);
  return { guard, accessService, storesService };
}

const vendor = { id: 'u1', role: 'VENDOR' };

describe('DesignerSubscriptionGuard', () => {
  it('is a no-op while subscriptions and feature enforcement are both disabled', async () => {
    const { guard, accessService, storesService } = setup({
      enabled: false,
      featureEnforcement: false,
    });
    await expect(guard.canActivate(context(vendor))).resolves.toBe(true);
    expect(accessService.getCapabilities).not.toHaveBeenCalled();
    expect(storesService.findByMemberIdOrThrow).not.toHaveBeenCalled();
  });

  it('still enforces Designer when feature enforcement is on but subscriptions display is off', async () => {
    const { guard } = setup({
      enabled: false,
      featureEnforcement: true,
      canUseDesigner: false,
    });
    await expect(guard.canActivate(context(vendor))).rejects.toMatchObject({
      errorCode: AppErrorCode.SUBSCRIPTION_FEATURE_NOT_INCLUDED,
      errorParams: { feature: 'designer' },
    });
  });

  it('lets a platform admin through without a store membership', async () => {
    const { guard, storesService } = setup({ canUseDesigner: false });
    await expect(guard.canActivate(context({ id: 'admin', role: 'ADMIN' }))).resolves.toBe(true);
    expect(storesService.findByMemberIdOrThrow).not.toHaveBeenCalled();
  });

  it('refuses the designer when the plan does not include it', async () => {
    const { guard, accessService, storesService } = setup({ canUseDesigner: false });
    await expect(guard.canActivate(context(vendor))).rejects.toMatchObject({
      errorCode: AppErrorCode.SUBSCRIPTION_FEATURE_NOT_INCLUDED,
      errorParams: { feature: 'designer' },
    } satisfies Partial<AppException>);
    expect(storesService.findByMemberIdOrThrow).toHaveBeenCalledWith('u1');
    expect(accessService.getCapabilities).toHaveBeenCalledWith('store-1');
  });

  it('allows the designer when the plan includes it', async () => {
    const { guard } = setup({ canUseDesigner: true });
    await expect(guard.canActivate(context(vendor))).resolves.toBe(true);
  });

  it('protects every vendor designer route through the controller guard', () => {
    const guards = Reflect.getMetadata('__guards__', StorefrontController) as unknown[];
    expect(guards).toContain(DesignerSubscriptionGuard);
  });

  it('protects the designer image upload endpoint', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      UploadController.prototype.uploadStorefrontImage,
    ) as unknown[];
    expect(guards).toContain(DesignerSubscriptionGuard);
  });
});
