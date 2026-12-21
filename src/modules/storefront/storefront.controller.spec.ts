import 'reflect-metadata';
import { Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Role } from '../../common/constants/roles.enum';
import { StorePermission } from '../../common/constants/store-permissions.const';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { PERMISSIONS_KEY } from '../team/decorators/require-permissions.decorator';
import { UpdateStorefrontDraftDto } from './dto/update-storefront-draft.dto';
import { SetStorefrontModeDto } from './dto/set-storefront-mode.dto';
import { PublishStorefrontDto } from './dto/publish-storefront.dto';
import { RestorePreviousDto } from './dto/restore-previous.dto';
import { StorefrontController } from './storefront.controller';
import { PublicStorefrontController } from './public-storefront.controller';
import { createDefaultStorefrontConfig } from './storefront.constants';

const validateDto = (cls: any, raw: Record<string, unknown>) =>
  validateSync(plainToInstance(cls, raw), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('Storefront DTO validation', () => {
  describe('UpdateStorefrontDraftDto', () => {
    it('accepts a config object and a non-negative integer revision', () => {
      expect(
        validateDto(UpdateStorefrontDraftDto, { config: {}, expectedRevision: 0 }),
      ).toHaveLength(0);
      expect(
        validateDto(UpdateStorefrontDraftDto, {
          config: createDefaultStorefrontConfig(),
          expectedRevision: 3,
        }),
      ).toHaveLength(0);
    });

    it('requires config to be a plain object and expectedRevision an integer >= 0', () => {
      expect(validateDto(UpdateStorefrontDraftDto, { expectedRevision: 0 }).length).toBeGreaterThan(0);
      expect(validateDto(UpdateStorefrontDraftDto, { config: [] , expectedRevision: 0 }).length).toBeGreaterThan(0);
      expect(validateDto(UpdateStorefrontDraftDto, { config: 'x', expectedRevision: 0 }).length).toBeGreaterThan(0);
      expect(validateDto(UpdateStorefrontDraftDto, { config: {} }).length).toBeGreaterThan(0);
      expect(validateDto(UpdateStorefrontDraftDto, { config: {}, expectedRevision: -1 }).length).toBeGreaterThan(0);
      expect(validateDto(UpdateStorefrontDraftDto, { config: {}, expectedRevision: 1.5 }).length).toBeGreaterThan(0);
      expect(validateDto(UpdateStorefrontDraftDto, { config: {}, expectedRevision: '0' }).length).toBeGreaterThan(0);
    });

    it('rejects a smuggled top-level storeId/seller identifier', () => {
      expect(
        validateDto(UpdateStorefrontDraftDto, {
          config: {},
          expectedRevision: 0,
          storeId: '6abd12d59676e6a09f1e7ad2',
        }).length,
      ).toBeGreaterThan(0);
      expect(
        validateDto(UpdateStorefrontDraftDto, {
          config: {},
          expectedRevision: 0,
          vendorEmail: 'other@test.com',
        }).length,
      ).toBeGreaterThan(0);
    });
  });

  describe('SetStorefrontModeDto', () => {
    it('accepts default/custom with an optional non-negative revision', () => {
      expect(validateDto(SetStorefrontModeDto, { mode: 'default' })).toHaveLength(0);
      expect(validateDto(SetStorefrontModeDto, { mode: 'custom', expectedRevision: 2 })).toHaveLength(0);
    });

    it('rejects invalid modes, revisions and unknown keys', () => {
      expect(validateDto(SetStorefrontModeDto, { mode: 'preview' }).length).toBeGreaterThan(0);
      expect(validateDto(SetStorefrontModeDto, {}).length).toBeGreaterThan(0);
      expect(validateDto(SetStorefrontModeDto, { mode: 'custom', expectedRevision: -1 }).length).toBeGreaterThan(0);
      expect(validateDto(SetStorefrontModeDto, { mode: 'custom', storeId: 'x' }).length).toBeGreaterThan(0);
    });
  });

  describe('PublishStorefrontDto', () => {
    it('requires expectedDraftRevision to be a non-negative integer', () => {
      expect(validateDto(PublishStorefrontDto, { expectedDraftRevision: 0 })).toHaveLength(0);
      expect(validateDto(PublishStorefrontDto, { expectedDraftRevision: 4 })).toHaveLength(0);
      expect(validateDto(PublishStorefrontDto, {}).length).toBeGreaterThan(0);
      expect(validateDto(PublishStorefrontDto, { expectedDraftRevision: -1 }).length).toBeGreaterThan(0);
      expect(validateDto(PublishStorefrontDto, { expectedDraftRevision: 1.2 }).length).toBeGreaterThan(0);
      expect(validateDto(PublishStorefrontDto, { expectedDraftRevision: 0, storeId: 'x' }).length).toBeGreaterThan(0);
    });
  });

  describe('RestorePreviousDto', () => {
    it('requires expectedRevision to be a non-negative integer', () => {
      expect(validateDto(RestorePreviousDto, { expectedRevision: 0 })).toHaveLength(0);
      expect(validateDto(RestorePreviousDto, {}).length).toBeGreaterThan(0);
      expect(validateDto(RestorePreviousDto, { expectedRevision: -1 }).length).toBeGreaterThan(0);
    });
  });
});

describe('StorefrontController', () => {
  const storeA = new Types.ObjectId();
  const state = {
    storeId: String(storeA),
    mode: 'default',
    draft: createDefaultStorefrontConfig(),
    published: null,
    previousPublished: null,
    draftRevision: 0,
    publishedRevision: null,
    draftUpdatedAt: null,
    publishedAt: null,
    savedAt: null,
    hasUnpublishedChanges: false,
  };

  function build() {
    const service = {
      getMine: jest.fn().mockResolvedValue(state),
      saveDraft: jest.fn().mockResolvedValue(state),
      publish: jest.fn().mockResolvedValue(state),
      setMode: jest.fn().mockResolvedValue(state),
      restorePrevious: jest.fn().mockResolvedValue(state),
      getPublic: jest.fn().mockResolvedValue({
        storeId: String(storeA),
        mode: 'default',
        published: null,
      }),
    };
    const storesService = {
      findByMemberIdOrThrow: jest.fn().mockResolvedValue({
        _id: storeA,
        storeName: 'Shop A',
      }),
    };
    const controller = new StorefrontController(service as any, storesService as any);
    const publicController = new PublicStorefrontController(service as any);
    return { controller, publicController, service, storesService };
  }

  const req = { user: { id: 'user-1', email: 'vendor@test.com', role: Role.VENDOR } };

  it('resolves the store from the session and returns storeName with the state', async () => {
    const { controller, service, storesService } = build();
    const result = await controller.getMine(req);

    expect(storesService.findByMemberIdOrThrow).toHaveBeenCalledWith('user-1');
    expect(service.getMine).toHaveBeenCalledWith(storeA);
    expect(result).toEqual(expect.objectContaining({ storeName: 'Shop A', mode: 'default' }));
  });

  it('forwards draft, actor and expectedRevision to saveDraft', async () => {
    const { controller, service } = build();
    const config = createDefaultStorefrontConfig() as unknown as Record<string, unknown>;
    await controller.saveDraft({ config, expectedRevision: 2 }, req);

    expect(service.saveDraft).toHaveBeenCalledWith(storeA, 'vendor@test.com', config, 2);
  });

  it('forwards publish, mode and restore calls to the service', async () => {
    const { controller, service } = build();
    await controller.publish({ expectedDraftRevision: 3 }, req);
    expect(service.publish).toHaveBeenCalledWith(storeA, 'vendor@test.com', 3);

    await controller.setMode({ mode: 'custom', expectedRevision: 4 }, req);
    expect(service.setMode).toHaveBeenCalledWith(storeA, 'custom', 4);

    await controller.restorePrevious({ expectedRevision: 5 }, req);
    expect(service.restorePrevious).toHaveBeenCalledWith(storeA, 'vendor@test.com', 5);
  });

  it('delegates the public route to getPublic', async () => {
    const { publicController, service } = build();
    const result = await publicController.getPublic(String(storeA));
    expect(service.getPublic).toHaveBeenCalledWith(String(storeA));
    expect(result).toEqual({ storeId: String(storeA), mode: 'default', published: null });
  });

  it('protects vendor routes with VENDOR/ADMIN roles, STORE_UPDATE and never @Public', () => {
    for (const method of ['getMine', 'saveDraft', 'publish', 'setMode', 'restorePrevious']) {
      const handler = (StorefrontController.prototype as any)[method];
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeFalsy();
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(
        expect.arrayContaining([Role.VENDOR, Role.ADMIN]),
      );
      expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([
        StorePermission.STORE_UPDATE,
      ]);
    }
  });

  it('marks the public route @Public with no role/permission metadata', () => {
    const handler = (PublicStorefrontController.prototype as any).getPublic;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toBeUndefined();
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toBeUndefined();
  });
});
