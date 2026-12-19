import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { StoresService } from './stores.service';
import { Store } from './schemas/store.schema';
import { StoreMember } from '../team/schemas/store-member.schema';
import { Product } from '../products/schemas/product.schema';
import { Category } from '../categories/schemas/category.schema';
import { SubCategory } from '../categories/schemas/sub-category.schema';
import { StoreStatus, StoreOwnerStatus, StoreAdminStatus } from './schemas/store-status.enum';
import { UploadService } from '../upload/upload.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { StorefrontConfig } from '../storefront/schemas/storefront-config.schema';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { AppException } from '../../common/errors/app-exception';

/**
 * Coverage for store -> vendor ownership resolution.
 *
 * This exists because of a real production-shaped bug. `Store.vendorId` is declared as
 * an ObjectId, so `findByVendorIdOrThrow()` queried with an ObjectId. Some rows had been
 * written by a raw-driver script that bypassed Mongoose casting and stored the same 24 hex
 * characters as a BSON **string**. MongoDB compares by BSON type, so the query silently
 * missed and `GET /api/tracking/config` returned 404 STORE_NOT_FOUND - a vendor locked out
 * of their own pixel settings.
 *
 * These tests pin both halves of the fix: the lookup must tolerate both shapes, and
 * `create()` must never produce a third one.
 */

const VENDOR_USER_ID = new Types.ObjectId();
const OTHER_USER_ID = new Types.ObjectId();

const query = (result: unknown) => {
  const q: any = {};
  for (const m of ['sort', 'limit', 'skip', 'select', 'lean', 'populate']) {
    q[m] = jest.fn().mockReturnValue(q);
  }
  q.exec = jest.fn().mockResolvedValue(result);
  return q;
};

const activeStore = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  vendorId: VENDOR_USER_ID,
  vendorEmail: 'vendor@test.com',
  storeName: 'Vendor Store',
  status: StoreStatus.ACTIVE,
  ...overrides,
});

describe('StoresService', () => {
  let service: StoresService;
  let storeModel: any;
  let productModel: any;
  let storefrontConfigModel: any;

  beforeEach(async () => {
    // A single jest.fn() acts as both the model constructor (`new this.storeModel(...)`)
    // and the query surface (`this.storeModel.findOne(...)`), so `create()` and the
    // finders are both drivable from one stub.
    const model: any = jest.fn();
    model.findOne = jest.fn().mockReturnValue(query(null));
    model.findById = jest.fn().mockReturnValue(query(null));
    model.findByIdAndDelete = jest.fn().mockReturnValue(query(null));
    model.find = jest.fn().mockReturnValue(query([]));
    // `create()` derives a public subdomain; a free label keeps the existing assertions.
    model.exists = jest.fn().mockReturnValue(query(null));
    model.prototype.save = jest.fn().mockImplementation(function (this: any) {
      this._id = this._id ?? new Types.ObjectId();
      return Promise.resolve(this);
    });

    productModel = { aggregate: jest.fn().mockReturnValue(query([])) };

    // Store creation seeds General/General. The upsert stubs return a real id so the
    // subcategory step can reference the just-created category.
    const generalId = new Types.ObjectId();
    const categoryModel = {
      findOne: jest.fn().mockReturnValue(query(null)),
      findOneAndUpdate: jest
        .fn()
        .mockReturnValue(query({ _id: generalId, slug: 'general' })),
      find: jest.fn().mockReturnValue(query([])),
      updateMany: jest.fn().mockReturnValue(query({ modifiedCount: 0 })),
      deleteMany: jest.fn().mockReturnValue(query({ deletedCount: 0 })),
    };
    const subCategoryModel = {
      findOne: jest.fn().mockReturnValue(query(null)),
      findOneAndUpdate: jest
        .fn()
        .mockReturnValue(query({ _id: new Types.ObjectId(), categoryId: generalId, slug: 'general' })),
      find: jest.fn().mockReturnValue(query([])),
      updateMany: jest.fn().mockReturnValue(query({ modifiedCount: 0 })),
      deleteMany: jest.fn().mockReturnValue(query({ deletedCount: 0 })),
    };

    storefrontConfigModel = {
      deleteMany: jest.fn().mockReturnValue(query({ deletedCount: 1 })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StoresService,
        { provide: getModelToken(Store.name), useValue: model },
        { provide: getModelToken(Product.name), useValue: productModel },
        { provide: getModelToken(Category.name), useValue: categoryModel },
        { provide: getModelToken(SubCategory.name), useValue: subCategoryModel },
        {
          provide: getModelToken(StoreMember.name),
          useValue: {
            findOne: jest.fn().mockReturnValue(query(null)),
            updateOne: jest.fn().mockReturnValue(query({})),
            deleteMany: jest.fn().mockReturnValue(query({ deletedCount: 0 })),
          },
        },
        {
          provide: getModelToken(StorefrontConfig.name),
          useValue: storefrontConfigModel,
        },
        {
          provide: UploadService,
          useValue: {
            extractKeyFromUrl: jest.fn().mockReturnValue(null),
            deleteFiles: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: SubscriptionsService,
          useValue: { assignDefaultSignupPlan: jest.fn().mockResolvedValue(undefined) },
        },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue(undefined) } },
      ],
    }).compile();

    service = module.get<StoresService>(StoresService);
    storeModel = module.get(getModelToken(Store.name));
  });

  describe('findByVendorIdOrThrow - BSON type tolerance (the 404 bug)', () => {
    it('matches a store whose vendorId is a real ObjectId', async () => {
      const store = activeStore();
      storeModel.findOne = jest.fn().mockReturnValue(query(store));

      const found = await service.findByVendorIdOrThrow(VENDOR_USER_ID.toString());

      expect(found).toBe(store);
      const filter = storeModel.findOne.mock.calls[0][0];
      expect(filter.vendorId.$in).toContainEqual(new Types.ObjectId(VENDOR_USER_ID.toString()));
    });

    it('matches a store whose vendorId is a BSON string (the regression that shipped)', async () => {
      // The vendor that hit 404: correct hex, wrong BSON type.
      const store = activeStore({ vendorId: VENDOR_USER_ID.toString() });
      storeModel.findOne = jest.fn().mockReturnValue(query(store));

      const found = await service.findByVendorIdOrThrow(VENDOR_USER_ID.toString());

      expect(found).toBe(store);
      const filter = storeModel.findOne.mock.calls[0][0];
      expect(filter.vendorId.$in).toContain(VENDOR_USER_ID.toString());
    });

    it('never widens the filter beyond the requested vendor (the tolerance is not a wildcard)', async () => {
      // The point of the two-branch filter is type tolerance, not a second lookup. It must
      // contain exactly two entries - the same id in both BSON shapes - and nothing else.
      storeModel.findOne = jest.fn().mockReturnValue(query(null));

      await expect(service.findByVendorIdOrThrow(OTHER_USER_ID.toString())).rejects.toMatchObject({
        errorCode: AppErrorCode.STORE_NOT_FOUND,
      });

      const branches = storeModel.findOne.mock.calls[0][0].vendorId.$in;
      expect(branches).toHaveLength(2);
      expect(branches).toContainEqual(new Types.ObjectId(OTHER_USER_ID.toString()));
      expect(branches).toContain(OTHER_USER_ID.toString());
      expect(branches).toEqual(
        expect.not.arrayContaining([VENDOR_USER_ID, VENDOR_USER_ID.toString()]),
      );
    });

    it('rejects a malformed id without querying the database', async () => {
      storeModel.findOne = jest.fn();

      await expect(service.findByVendorIdOrThrow('not-an-object-id')).rejects.toMatchObject({
        errorCode: AppErrorCode.STORE_NOT_FOUND,
      });
      expect(storeModel.findOne).not.toHaveBeenCalled();
    });

    it('rejects an empty id', async () => {
      storeModel.findOne = jest.fn();

      await expect(service.findByVendorIdOrThrow('')).rejects.toMatchObject({
        errorCode: AppErrorCode.STORE_NOT_FOUND,
      });
      expect(storeModel.findOne).not.toHaveBeenCalled();
    });

    it('still enforces the status check', async () => {
      const paused = activeStore({ status: StoreStatus.PAUSED });
      storeModel.findOne = jest.fn().mockReturnValue(query(paused));

      await expect(service.findByVendorIdOrThrow(VENDOR_USER_ID.toString())).rejects.toMatchObject({
        errorCode: AppErrorCode.STORE_NOT_ACTIVE,
      });
    });

    it('skips the status check when asked', async () => {
      const paused = activeStore({ status: StoreStatus.PAUSED });
      storeModel.findOne = jest.fn().mockReturnValue(query(paused));

      await expect(
        service.findByVendorIdOrThrow(VENDOR_USER_ID.toString(), { skipStatusCheck: true }),
      ).resolves.toBe(paused);
    });
  });

  describe('findByVendorId - non-throwing variant', () => {
    it('returns null rather than throwing when there is no store', async () => {
      storeModel.findOne = jest.fn().mockReturnValue(query(null));

      await expect(service.findByVendorId(VENDOR_USER_ID.toString())).resolves.toBeNull();
    });

    it('returns null for a malformed id without querying', async () => {
      storeModel.findOne = jest.fn();

      await expect(service.findByVendorId('nope')).resolves.toBeNull();
      expect(storeModel.findOne).not.toHaveBeenCalled();
    });

    it('tolerates the BSON string form, same as the throwing variant', async () => {
      const store = activeStore({ vendorId: VENDOR_USER_ID.toString() });
      storeModel.findOne = jest.fn().mockReturnValue(query(store));

      await expect(service.findByVendorId(VENDOR_USER_ID.toString())).resolves.toBe(store);
    });
  });

  describe('create - ownership is passed in, not trusted from the body', () => {
    const dto = () => ({
      vendorEmail: 'vendor@test.com',
      storeName: 'Vendor Store',
      description: 'A store',
    }) as any;

    beforeEach(() => {
      // No existing store, by default.
      storeModel.findOne = jest.fn().mockReturnValue(query(null));
    });

    it('stores vendorId as a real ObjectId, never a string', async () => {
      await service.create(dto(), VENDOR_USER_ID.toString());

      const doc = (service['storeModel'] as any).mock.calls[0][0];
      expect(doc.vendorId).toBeInstanceOf(Types.ObjectId);
      expect(doc.vendorId.toString()).toBe(VENDOR_USER_ID.toString());
    });

    it('never copies a vendorId supplied on the DTO', async () => {
      // `vendorId` was removed from CreateStoreDto precisely so it cannot be injected.
      // If a future refactor re-adds it, this catches the escalation coming back.
      const malicious = { ...dto(), vendorId: OTHER_USER_ID.toString() };

      await service.create(malicious, VENDOR_USER_ID.toString());

      const doc = (service['storeModel'] as any).mock.calls[0][0];
      expect(doc.vendorId.toString()).toBe(VENDOR_USER_ID.toString());
      expect(doc.vendorId.toString()).not.toBe(OTHER_USER_ID.toString());
    });

    it('creates an unlinked store when no vendorId is supplied (admin route)', async () => {
      await service.create(dto());

      const doc = (service['storeModel'] as any).mock.calls[0][0];
      expect(doc.vendorId).toBeUndefined();
    });

    it('rejects a malformed vendorId instead of writing it', async () => {
      await expect(service.create(dto(), 'not-an-object-id')).rejects.toMatchObject({
        errorCode: AppErrorCode.VALIDATION_INVALID_ID,
      });
    });

    it('refuses a second store for the same vendor', async () => {
      storeModel.findOne = jest
        .fn()
        .mockReturnValueOnce(query(null)) // vendorEmail check
        .mockReturnValueOnce(query(activeStore())); // vendorId check

      await expect(service.create(dto(), VENDOR_USER_ID.toString())).rejects.toMatchObject({
        errorCode: AppErrorCode.STORE_ALREADY_EXISTS,
      });
    });

    it('refuses a duplicate vendorEmail', async () => {
      storeModel.findOne = jest.fn().mockReturnValue(query(activeStore()));

      await expect(service.create(dto(), VENDOR_USER_ID.toString())).rejects.toMatchObject({
        errorCode: AppErrorCode.STORE_ALREADY_EXISTS,
      });
    });

    it('lowercases vendorEmail', async () => {
      await service.create({ ...dto(), vendorEmail: 'Vendor@Test.COM' }, VENDOR_USER_ID.toString());

      const doc = (service['storeModel'] as any).mock.calls[0][0];
      expect(doc.vendorEmail).toBe('vendor@test.com');
    });

    it('requires a vendorEmail', async () => {
      await expect(service.create({ ...dto(), vendorEmail: '' })).rejects.toMatchObject({
        errorCode: AppErrorCode.STORE_VENDOR_EMAIL_REQUIRED,
      });
    });

    it('rolls the store back when no default subscription can be assigned', async () => {
      const subscriptions = (service as any).subscriptionsService;
      subscriptions.assignDefaultSignupPlan.mockRejectedValueOnce(
        new AppException(AppErrorCode.SUBSCRIPTION_NOT_CONFIGURED, { reason: 'no_default_plan' }),
      );

      await expect(service.create(dto(), VENDOR_USER_ID.toString())).rejects.toMatchObject({
        errorCode: AppErrorCode.SUBSCRIPTION_NOT_CONFIGURED,
      });
      expect((service as any).storeModel.findByIdAndDelete).toHaveBeenCalled();
    });
  });

  describe('update - a store rename leaves the public subdomain untouched', () => {
    it('changes storeSlug but never carries subdomain in the update payload', async () => {
      const store = activeStore({ storeSlug: 'old-name', subdomain: 'stable-address' });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findOne = jest.fn().mockReturnValue(query(null));
      storeModel.findByIdAndUpdate = jest
        .fn()
        .mockReturnValue(query({ ...store, storeName: 'New Name' }));

      await service.update(String(store._id), { storeName: 'New Name' } as any);

      const update = storeModel.findByIdAndUpdate.mock.calls[0][1];
      expect(update).not.toHaveProperty('subdomain');
      expect(update.storeSlug).toBe('new-name');
    });
  });

  describe('update - structured phone contacts', () => {
    it('normalizes phone entries and mirrors the legacy phone fields', async () => {
      const store = activeStore();
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query(store));

      await service.update(String(store._id), {
        contactPhone: '0551111111',
        contactPhones: ['0662222222'],
        phoneContacts: [
          { phone: ' 0551111111 ', label: ' Customer service ', whatsapp: true },
          { phone: '0662222222', label: '', whatsapp: false },
          { phone: '   ', label: 'ignored', whatsapp: true },
        ],
      } as any);

      const update = storeModel.findByIdAndUpdate.mock.calls[0][1];
      expect(update.phoneContacts).toEqual([
        { phone: '0551111111', label: 'Customer service', whatsapp: true },
        { phone: '0662222222', label: '', whatsapp: false },
      ]);
      expect(update.contactPhone).toBe('0551111111');
      expect(update.contactPhones).toEqual(['0662222222']);
    });

    it('keeps existing labels and WhatsApp flags when a legacy client edits the string fields', async () => {
      const store = activeStore({
        contactPhone: '0551111111',
        contactPhones: ['0662222222'],
        phoneContacts: [
          { phone: '0551111111', label: 'Customer service', whatsapp: true },
          { phone: '0662222222', label: 'Complaints', whatsapp: false },
        ],
      });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query(store));

      await service.update(String(store._id), {
        contactPhone: '0551111111',
        contactPhones: ['0662222222', '0773333333'],
      } as any);

      const update = storeModel.findByIdAndUpdate.mock.calls[0][1];
      expect(update.phoneContacts).toEqual([
        { phone: '0551111111', label: 'Customer service', whatsapp: true },
        { phone: '0662222222', label: 'Complaints', whatsapp: false },
        { phone: '0773333333', label: '', whatsapp: false },
      ]);
    });
  });

  describe('update - storefront location fields', () => {
    it('writes a street address and Google Maps link', async () => {
      const store = activeStore();
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest
        .fn()
        .mockReturnValue(query({ ...store, streetAddress: '12 Rue Didouche Mourad', googleMapsUrl: 'https://maps.app.goo.gl/x' }));

      await service.update(String(store._id), {
        streetAddress: '12 Rue Didouche Mourad',
        googleMapsUrl: 'https://maps.app.goo.gl/x',
      } as any);

      expect(storeModel.findByIdAndUpdate.mock.calls[0][1]).toMatchObject({
        streetAddress: '12 Rue Didouche Mourad',
        googleMapsUrl: 'https://maps.app.goo.gl/x',
      });
    });

    it('clears the Google Maps link when the value is null', async () => {
      const store = activeStore({ googleMapsUrl: 'https://maps.app.goo.gl/x' });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query(store));

      await service.update(String(store._id), { googleMapsUrl: null } as any);

      expect(storeModel.findByIdAndUpdate.mock.calls[0][1]).toMatchObject({ googleMapsUrl: null });
    });

    it('leaves the fields untouched when they are absent from the patch', async () => {
      const store = activeStore({ streetAddress: 'Old address', googleMapsUrl: 'https://maps.app.goo.gl/x' });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query(store));

      await service.update(String(store._id), { tagline: 'New tagline' } as any);

      const update = storeModel.findByIdAndUpdate.mock.calls[0][1];
      expect(update).not.toHaveProperty('streetAddress');
      expect(update).not.toHaveProperty('googleMapsUrl');
    });
  });

  describe('findAll - public product counts', () => {
    it('replaces the stale totalProducts counter with a live published count', async () => {
      const store = activeStore({ totalProducts: 5 });
      storeModel.find = jest.fn().mockReturnValue(query([store]));
      productModel.aggregate = jest
        .fn()
        .mockReturnValue(query([{ _id: store._id, count: 12 }]));

      const result = await service.findAll({ limit: 10 });

      expect(result.stores[0].totalProducts).toBe(12);
      expect(productModel.aggregate).toHaveBeenCalledWith([
        { $match: { storeId: { $in: [store._id] }, published: true, isArchived: { $ne: true } } },
        { $group: { _id: '$storeId', count: { $sum: 1 } } },
      ]);
    });

    it('reports zero when the store has no published products', async () => {
      const store = activeStore({ totalProducts: 5 });
      storeModel.find = jest.fn().mockReturnValue(query([store]));
      productModel.aggregate = jest.fn().mockReturnValue(query([]));

      const result = await service.findAll({ limit: 10 });

      expect(result.stores[0].totalProducts).toBe(0);
    });
  });

  describe('owner/admin status writes - Mongoose 9 update pipeline', () => {
    it('toggles the owner status with `updatePipeline: true`', async () => {
      // Mongoose 9 throws "Cannot pass an array to query updates unless the
      // `updatePipeline` option is set" when a pipeline array is used as the update
      // without the option. This was the `PATCH /stores/mine/toggle-status` 500.
      const store = activeStore({
        ownerStatus: StoreOwnerStatus.ENABLED,
        adminStatus: StoreAdminStatus.ACTIVE,
      });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findOneAndUpdate = jest
        .fn()
        .mockReturnValue(query({ ...store, ownerStatus: StoreOwnerStatus.DISABLED }));

      const updated = await service.toggleOwnerStatus(String(store._id));

      expect(updated).toBeDefined();
      expect(Array.isArray(storeModel.findOneAndUpdate.mock.calls[0][1])).toBe(true);
      expect(storeModel.findOneAndUpdate.mock.calls[0][2]).toMatchObject({
        updatePipeline: true,
      });
    });

    it('writes the admin status with `updatePipeline: true`', async () => {
      const store = activeStore({
        ownerStatus: StoreOwnerStatus.ENABLED,
        adminStatus: StoreAdminStatus.ACTIVE,
      });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findOneAndUpdate = jest
        .fn()
        .mockReturnValue(query({ ...store, adminStatus: StoreAdminStatus.SUSPENDED }));

      const updated = await service.setAdminStatus(String(store._id), {
        adminStatus: StoreAdminStatus.SUSPENDED,
        actor: { id: String(VENDOR_USER_ID), email: 'admin@test.com' },
      });

      expect(updated).toBeDefined();
      expect(Array.isArray(storeModel.findOneAndUpdate.mock.calls[0][1])).toBe(true);
      expect(storeModel.findOneAndUpdate.mock.calls[0][2]).toMatchObject({
        updatePipeline: true,
      });
    });
  });

  describe('incrementProductCount - the HI-2 counter primitive', () => {
    beforeEach(() => {
      storeModel.updateOne = jest.fn().mockReturnValue(query({ matchedCount: 1, modifiedCount: 1 }));
    });

    it('applies a +1 $inc keyed on the lowercased vendorEmail', async () => {
      await service.incrementProductCount('Vendor@Test.COM', 1);

      expect(storeModel.updateOne).toHaveBeenCalledWith(
        { vendorEmail: 'vendor@test.com' },
        { $inc: { totalProducts: 1 } },
      );
    });

    it('accepts the negative delta the product-create rollback uses', async () => {
      // products.service.create() compensates a failed default-variant factory with -1;
      // the two calls must address the same document or the count drifts.
      await service.incrementProductCount('vendor@test.com', -1);

      expect(storeModel.updateOne).toHaveBeenCalledWith(
        { vendorEmail: 'vendor@test.com' },
        { $inc: { totalProducts: -1 } },
      );
    });

    it('defaults to +1 when no delta is given', async () => {
      await service.incrementProductCount('vendor@test.com');

      expect(storeModel.updateOne).toHaveBeenCalledWith(
        { vendorEmail: 'vendor@test.com' },
        { $inc: { totalProducts: 1 } },
      );
    });

    it('never touches the order counter', async () => {
      await service.incrementProductCount('vendor@test.com', 1);

      const update = storeModel.updateOne.mock.calls[0][1];
      expect(update.$inc).not.toHaveProperty('totalOrders');
    });
  });

  describe('setBoxesCategoryImage - dedicated-store-prefix persistence', () => {
    const storeId = new Types.ObjectId().toString();
    const prefix = `store/${storeId}/stores/boxes-category/`;
    const upload = (name: string) => ({
      url: `https://cdn.test/${prefix}${name}.webp`,
      key: `${prefix}${name}.webp`,
    });

    let uploadService: any;
    beforeEach(() => {
      uploadService = (service as any).uploadService;
      uploadService.deleteFile = jest.fn().mockResolvedValue(undefined);
      uploadService.extractKeyFromUrl = jest
        .fn()
        .mockImplementation((url: string) => (url ? url.replace('https://cdn.test/', '') : null));
    });

    it('persists the uploaded URL and returns the upload result', async () => {
      const store = activeStore({ boxesCategoryImage: null });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query({ ...store }));
      const file = upload('new');

      const result = await service.setBoxesCategoryImage(storeId, file);

      expect(result).toBe(file);
      expect(storeModel.findByIdAndUpdate).toHaveBeenCalledWith(
        storeId,
        { $set: { boxesCategoryImage: file.url } },
        { returnDocument: 'after' },
      );
      expect(uploadService.deleteFile).not.toHaveBeenCalled();
    });

    it('deletes the previous dedicated-folder asset after a successful replacement', async () => {
      const old = upload('old');
      const store = activeStore({ boxesCategoryImage: old.url });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query({ ...store }));

      await service.setBoxesCategoryImage(storeId, upload('new'));

      expect(uploadService.deleteFile).toHaveBeenCalledWith(old.key);
    });

    it('never deletes a logo, cover, external or foreign-folder asset', async () => {
      const external = 'https://other-cdn.test/some/logo.webp';
      const foreign = `https://cdn.test/store/${new Types.ObjectId().toString()}/stores/boxes-category/x.webp`;
      const logo = `https://cdn.test/store/${storeId}/stores/logos/logo.webp`;

      for (const oldUrl of [external, foreign, logo]) {
        uploadService.deleteFile.mockClear();
        const store = activeStore({ boxesCategoryImage: oldUrl });
        storeModel.findById = jest.fn().mockReturnValue(query(store));
        storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query({ ...store }));

        await service.setBoxesCategoryImage(storeId, upload('new'));

        expect(uploadService.deleteFile).not.toHaveBeenCalled();
      }
    });

    it('refuses a key outside the dedicated prefix without writing', async () => {
      storeModel.findById = jest.fn();
      storeModel.findByIdAndUpdate = jest.fn();

      await expect(
        service.setBoxesCategoryImage(storeId, {
          url: 'https://cdn.test/x.webp',
          key: `store/${storeId}/stores/logos/x.webp`,
        }),
      ).rejects.toMatchObject({ errorCode: AppErrorCode.UPLOAD_KEY_FORBIDDEN });

      expect(storeModel.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('deletes the new key when the DB write fails and rethrows', async () => {
      const file = upload('new');
      const store = activeStore({ boxesCategoryImage: null });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue({
        exec: jest.fn().mockRejectedValue(new Error('db down')),
      });

      await expect(service.setBoxesCategoryImage(storeId, file)).rejects.toThrow('db down');

      expect(uploadService.deleteFile).toHaveBeenCalledWith(file.key);
    });

    it('normal update() never includes boxesCategoryImage', async () => {
      const store = activeStore({ boxesCategoryImage: 'https://cdn.test/keep.webp' });
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findByIdAndUpdate = jest.fn().mockReturnValue(query({ ...store }));

      await service.update(storeId, {
        storeName: 'Renamed',
        description: 'New description',
      } as any);

      expect(storeModel.findByIdAndUpdate.mock.calls[0][1]).not.toHaveProperty(
        'boxesCategoryImage',
      );
    });
  });

  describe('findAvailableStoreIds - short TTL memo', () => {
    it('queries once and returns defensive copies', async () => {
      const id = new Types.ObjectId();
      storeModel.find = jest.fn().mockReturnValue(query([{ _id: id }]));

      const first = await service.findAvailableStoreIds();
      const second = await service.findAvailableStoreIds();

      expect(storeModel.find).toHaveBeenCalledTimes(1);
      expect(first).toEqual([id]);
      expect(second).toEqual([id]);
      expect(second).not.toBe(first);
    });

    it('re-queries after invalidateStoreCaches()', async () => {
      storeModel.find = jest.fn().mockReturnValue(query([{ _id: new Types.ObjectId() }]));

      await service.findAvailableStoreIds();
      service.invalidateStoreCaches();
      await service.findAvailableStoreIds();

      expect(storeModel.find).toHaveBeenCalledTimes(2);
    });

    it('re-queries after the 30 s TTL elapses', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
      storeModel.find = jest.fn().mockReturnValue(query([{ _id: new Types.ObjectId() }]));

      await service.findAvailableStoreIds();
      now.mockReturnValue(1_000 + 30_001);
      await service.findAvailableStoreIds();

      expect(storeModel.find).toHaveBeenCalledTimes(2);
      now.mockRestore();
    });

    it('drops the memo when an admin status write succeeds', async () => {
      storeModel.find = jest.fn().mockReturnValue(query([{ _id: new Types.ObjectId() }]));
      await service.findAvailableStoreIds();

      const store = activeStore();
      storeModel.findById = jest.fn().mockReturnValue(query(store));
      storeModel.findOneAndUpdate = jest
        .fn()
        .mockReturnValue(
          query(activeStore({ status: StoreStatus.CLOSED, adminStatus: StoreAdminStatus.SUSPENDED })),
        );

      await service.setAdminStatus(String(store._id), {
        adminStatus: StoreAdminStatus.SUSPENDED,
        reason: 'test',
        actor: { id: VENDOR_USER_ID.toString(), email: 'admin@test.com' },
      });
      await service.findAvailableStoreIds();

      expect(storeModel.find).toHaveBeenCalledTimes(2);
    });
  });

  describe('remove() - storefront configuration cascade', () => {
    it('deletes the storefront config row for the removed store', async () => {
      const store = activeStore();
      storeModel.findByIdAndDelete = jest.fn().mockReturnValue(query(store));

      await service.remove(String(store._id));

      expect(storefrontConfigModel.deleteMany).toHaveBeenCalledWith({
        storeId: store._id,
      });
    });
  });
});
