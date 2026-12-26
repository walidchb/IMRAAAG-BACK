import { Types } from 'mongoose';
import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { StorefrontService } from './storefront.service';
import { createDefaultStorefrontConfig } from './storefront.constants';

const storeA = new Types.ObjectId();
const storeB = new Types.ObjectId();

const PRODUCT_1 = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const PRODUCT_2 = 'aaaaaaaaaaaaaaaaaaaaaaab';
const PRODUCT_3 = 'aaaaaaaaaaaaaaaaaaaaaaac';
const CATEGORY_1 = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const CATEGORY_2 = 'bbbbbbbbbbbbbbbbbbbbbbbc';
const CATEGORY_3 = 'bbbbbbbbbbbbbbbbbbbbbbbd';
const BOX_1 = 'dddddddddddddddddddddddd';

const SECTION_IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555',
];

const query = (result: unknown) => {
  const q: any = {};
  for (const m of ['sort', 'skip', 'limit', 'select', 'lean', 'populate']) {
    q[m] = jest.fn().mockReturnValue(q);
  }
  q.exec = jest.fn().mockResolvedValue(result);
  return q;
};

const configWith = (sections: any[] = []) => ({
  ...createDefaultStorefrontConfig(),
  sections,
});

const categoriesSection = (categoryIds: string[] = [CATEGORY_1, CATEGORY_2]) => ({
  id: SECTION_IDS[0],
  type: 'categories',
  enabled: true,
  title: 'Categories',
  categoryIds,
  displayStyle: 'cards',
  columns: 4,
  showImages: true,
});

const manualSection = (productIds: string[] = [PRODUCT_1, PRODUCT_2]) => ({
  id: SECTION_IDS[1],
  type: 'productCollection',
  enabled: true,
  title: 'Manual',
  source: { kind: 'manual', productIds },
  limit: 8,
});

const categoryCollectionSection = (categoryId = CATEGORY_3) => ({
  id: SECTION_IDS[2],
  type: 'productCollection',
  enabled: true,
  title: 'By category',
  source: { kind: 'category', categoryId },
  limit: 4,
});

const promoSection = (productId = PRODUCT_3) => ({
  id: SECTION_IDS[3],
  type: 'promoBanner',
  enabled: true,
  productId,
  boxId: null,
  image: null,
  heading: 'Promo',
  description: '',
  layout: 'split',
  textColor: '#333333',
  backgroundColor: '#FFFFFF',
  textAlign: 'start',
});

const promoBoxSection = (boxId = BOX_1) => ({
  ...promoSection(''),
  boxId,
});

const configWithAllRefs = () =>
  configWith([
    categoriesSection(),
    manualSection(),
    categoryCollectionSection(),
    promoSection(),
  ]);

const row = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  storeId: storeA,
  mode: 'default',
  draft: null,
  published: null,
  previousPublished: null,
  draftRevision: 0,
  publishedRevision: null,
  draftUpdatedAt: null,
  draftUpdatedBy: null,
  publishedAt: null,
  publishedBy: null,
  ...overrides,
});

function build() {
  const configModel: any = {
    findOne: jest.fn(() => query(null)),
    findOneAndUpdate: jest.fn(() => query(null)),
    create: jest.fn(),
  };
  const productModel: any = { find: jest.fn(() => query([])) };
  const categoryModel: any = { find: jest.fn(() => query([])) };
  const boxModel: any = { find: jest.fn(() => query([])) };
  const storesService: any = {
    findOne: jest.fn().mockResolvedValue({ _id: storeA }),
  };
  const service = new StorefrontService(
    configModel,
    productModel,
    categoryModel,
    boxModel,
    storesService,
  );
  return { service, configModel, productModel, categoryModel, boxModel, storesService };
}

function mockAllReferencesFound(productModel: any, categoryModel: any, boxModel?: any) {
  productModel.find.mockReturnValue(
    query([{ _id: PRODUCT_1 }, { _id: PRODUCT_2 }, { _id: PRODUCT_3 }]),
  );
  categoryModel.find.mockReturnValue(
    query([{ _id: CATEGORY_1 }, { _id: CATEGORY_2 }, { _id: CATEGORY_3 }]),
  );
  if (boxModel) boxModel.find.mockReturnValue(query([{ _id: BOX_1 }]));
}

async function expectError(promise: Promise<unknown>, check: (err: AppException) => void) {
  let thrown: unknown;
  try {
    await promise;
  } catch (err) {
    thrown = err;
  }
  expect(thrown).toBeInstanceOf(AppException);
  check(thrown as AppException);
}

describe('StorefrontService', () => {
  describe('getMine', () => {
    it('returns the materialized default template when no row exists', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));

      const state = await service.getMine(storeA);

      expect(configModel.findOne).toHaveBeenCalledWith({ storeId: storeA });
      expect(state.storeId).toBe(String(storeA));
      expect(state.mode).toBe('default');
      expect(state.draft.sections).toEqual([]);
      expect(state.draft.schemaVersion).toBe(1);
      expect(state.published).toBeNull();
      expect(state.previousPublished).toBeNull();
      expect(state.draftRevision).toBe(0);
      expect(state.publishedRevision).toBeNull();
      expect(state.hasUnpublishedChanges).toBe(false);
    });

    it('reports unpublished changes by comparing draft and published revisions', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query(
          row({
            mode: 'custom',
            draft: configWith([]),
            published: configWith([]),
            draftRevision: 3,
            publishedRevision: 2,
            draftUpdatedAt: new Date('2026-12-15T10:00:00.000Z'),
            publishedAt: new Date('2026-12-14T10:00:00.000Z'),
          }),
        ),
      );

      const state = await service.getMine(storeA);
      expect(state.mode).toBe('custom');
      expect(state.draftRevision).toBe(3);
      expect(state.publishedRevision).toBe(2);
      expect(state.hasUnpublishedChanges).toBe(true);
      expect(state.draftUpdatedAt).toBe('2026-12-15T10:00:00.000Z');
      expect(state.publishedAt).toBe('2026-12-14T10:00:00.000Z');
    });

    it('reports no unpublished changes when published matches the draft revision', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query(
          row({
            draft: configWith([]),
            published: configWith([]),
            draftRevision: 2,
            publishedRevision: 2,
          }),
        ),
      );
      const state = await service.getMine(storeA);
      expect(state.hasUnpublishedChanges).toBe(false);
    });

    it('reports unpublished changes when a saved draft has never been published', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query(row({ draft: configWith([]), draftRevision: 1 })),
      );
      const state = await service.getMine(storeA);
      expect(state.hasUnpublishedChanges).toBe(true);
    });

    it('does not report changes for an empty custom row with a materialized draft', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query(row({ mode: 'custom', draft: null, draftRevision: 0 })),
      );
      const state = await service.getMine(storeA);
      expect(state.mode).toBe('custom');
      expect(state.draft.sections).toEqual([]);
      expect(state.hasUnpublishedChanges).toBe(false);
    });
  });

  describe('saveDraft', () => {
    it('rejects an invalid configuration before reading or writing', async () => {
      const { service, configModel, productModel } = build();
      await expectError(service.saveDraft(storeA, 'actor', { schemaVersion: 1 }, 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
      });
      expect(configModel.findOne).not.toHaveBeenCalled();
      expect(productModel.find).not.toHaveBeenCalled();
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(configModel.create).not.toHaveBeenCalled();
    });

    it('creates the first row with draftRevision 1 when expectedRevision is 0', async () => {
      const { service, configModel } = build();
      const payload = configWith([]);
      configModel.findOne.mockReturnValue(query(null));
      configModel.create.mockImplementation(async (data: any) => ({ ...row(data) }));

      const state = await service.saveDraft(storeA, 'vendor@test.com', payload, 0);

      expect(configModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          storeId: storeA,
          mode: 'default',
          draft: payload,
          published: null,
          previousPublished: null,
          draftRevision: 1,
          publishedRevision: null,
          draftUpdatedBy: 'vendor@test.com',
          draftUpdatedAt: expect.any(Date),
        }),
      );
      expect(state.draftRevision).toBe(1);
      expect(state.mode).toBe('default');
      expect(state.published).toBeNull();
      expect(state.hasUnpublishedChanges).toBe(true);
    });

    it('conflicts when creating with a non-zero expectedRevision', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));
      await expectError(service.saveDraft(storeA, 'actor', configWith([]), 2), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('revision_mismatch');
      });
      expect(configModel.create).not.toHaveBeenCalled();
    });

    it('maps a duplicate-key race on create to STOREFRONT_CONFIG_CONFLICT', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));
      configModel.create.mockRejectedValue({ code: 11000 });
      await expectError(service.saveDraft(storeA, 'actor', configWith([]), 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('revision_mismatch');
      });
    });

    it('updates conditionally on draftRevision and never touches mode/published', async () => {
      const { service, configModel } = build();
      const payload = configWith([]);
      const existing = row({ draftRevision: 3, mode: 'custom', draft: configWith([]) });
      configModel.findOne.mockReturnValue(query(existing));
      configModel.findOneAndUpdate.mockReturnValue(
        query(row({ draft: payload, draftRevision: 4, mode: 'custom' })),
      );

      const state = await service.saveDraft(storeA, 'vendor@test.com', payload, 3);

      expect(configModel.findOneAndUpdate).toHaveBeenCalledWith(
        { storeId: storeA, draftRevision: 3 },
        {
          $set: {
            draft: payload,
            draftUpdatedAt: expect.any(Date),
            draftUpdatedBy: 'vendor@test.com',
          },
          $inc: { draftRevision: 1 },
        },
        { new: true },
      );
      const update = configModel.findOneAndUpdate.mock.calls[0][1];
      expect(update.$set.mode).toBeUndefined();
      expect(update.$set.published).toBeUndefined();
      expect(state.draftRevision).toBe(4);
      expect(state.mode).toBe('custom');
    });

    it('returns a revision conflict when the conditional update loses the race', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 3 })));
      configModel.findOneAndUpdate.mockReturnValue(query(null));

      await expectError(service.saveDraft(storeA, 'actor', configWith([]), 3), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('revision_mismatch');
      });
    });

    it('validates referenced products and categories against the session store', async () => {
      const { service, configModel, productModel, categoryModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      mockAllReferencesFound(productModel, categoryModel);
      productModel.find.mockReturnValue(
        query([{ _id: PRODUCT_1 }, { _id: PRODUCT_2 }, { _id: PRODUCT_3 }]),
      );
      configModel.findOneAndUpdate.mockReturnValue(query(row({ draftRevision: 2 })));

      await service.saveDraft(storeA, 'actor', configWithAllRefs(), 1);

      expect(productModel.find).toHaveBeenCalledWith({
        _id: {
          $in: [
            new Types.ObjectId(PRODUCT_1),
            new Types.ObjectId(PRODUCT_2),
            new Types.ObjectId(PRODUCT_3),
          ],
        },
        storeId: storeA,
      });
      expect(categoryModel.find).toHaveBeenCalledWith({
        _id: {
          $in: [
            new Types.ObjectId(CATEGORY_1),
            new Types.ObjectId(CATEGORY_2),
            new Types.ObjectId(CATEGORY_3),
          ],
        },
        storeId: storeA,
        isDeleted: false,
      });
      // Save-time ownership does not require publication or non-archive status.
      const productFilter = productModel.find.mock.calls[0][0];
      expect(productFilter.published).toBeUndefined();
      expect(productFilter.isArchived).toBeUndefined();
    });

    it('rejects a missing or foreign product with its section path', async () => {
      const { service, configModel, productModel, categoryModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      mockAllReferencesFound(productModel, categoryModel);
      productModel.find.mockReturnValue(query([{ _id: PRODUCT_1 }]));

      await expectError(
        service.saveDraft(storeA, 'actor', configWithAllRefs(), 1),
        (err) => {
          expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
          expect(err.errorParams.path).toBe('sections[1].source.productIds[1]');
          expect(err.errorParams.reason).toBe('product_not_in_store');
        },
      );
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(configModel.create).not.toHaveBeenCalled();
    });

    it('rejects a missing or foreign category with its section path', async () => {
      const { service, configModel, productModel, categoryModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      mockAllReferencesFound(productModel, categoryModel);
      categoryModel.find.mockReturnValue(query([{ _id: CATEGORY_1 }]));

      await expectError(
        service.saveDraft(storeA, 'actor', configWithAllRefs(), 1),
        (err) => {
          expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
          expect(err.errorParams.path).toBe('sections[0].categoryIds[1]');
          expect(err.errorParams.reason).toBe('category_not_in_store');
        },
      );
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('rejects a promo banner referencing a foreign product', async () => {
      const { service, configModel, productModel, categoryModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      mockAllReferencesFound(productModel, categoryModel);
      productModel.find.mockReturnValue(query([{ _id: PRODUCT_1 }, { _id: PRODUCT_2 }]));

      await expectError(service.saveDraft(storeA, 'actor', configWithAllRefs(), 1), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.path).toBe('sections[3].productId');
        expect(err.errorParams.reason).toBe('product_not_in_store');
      });
    });

    it('accepts a promo banner referencing a box in the store', async () => {
      const { service, configModel, productModel, categoryModel, boxModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      configModel.findOneAndUpdate.mockReturnValue(query(row({ draftRevision: 2 })));
      mockAllReferencesFound(productModel, categoryModel, boxModel);
      const config = configWith([
        categoriesSection(),
        manualSection(),
        promoBoxSection(),
      ]);

      await service.saveDraft(storeA, 'actor', config, 1);

      expect(boxModel.find.mock.calls[0][0]).toEqual({
        _id: { $in: [new Types.ObjectId(BOX_1)] },
        storeId: storeA,
      });
      expect(configModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('rejects a promo banner referencing a foreign box', async () => {
      const { service, configModel, productModel, categoryModel, boxModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      mockAllReferencesFound(productModel, categoryModel, boxModel);
      boxModel.find.mockReturnValue(query([]));
      const config = configWith([
        categoriesSection(),
        manualSection(),
        promoBoxSection(),
      ]);

      await expectError(service.saveDraft(storeA, 'actor', config, 1), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.path).toBe('sections[2].boxId');
        expect(err.errorParams.reason).toBe('box_not_in_store');
      });
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('does not query products/categories/boxes when the config has no references', async () => {
      const { service, configModel, productModel, categoryModel, boxModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      configModel.findOneAndUpdate.mockReturnValue(query(row({ draftRevision: 2 })));

      await service.saveDraft(storeA, 'actor', configWith([]), 1);

      expect(productModel.find).not.toHaveBeenCalled();
      expect(categoryModel.find).not.toHaveBeenCalled();
      expect(boxModel.find).not.toHaveBeenCalled();
    });

    it('persists FAQ items in order without requiring reference lookups', async () => {
      const { service, configModel, productModel, categoryModel, boxModel } = build();
      const faqSection = {
        id: SECTION_IDS[0],
        type: 'faq',
        enabled: true,
        title: 'FAQ',
        subtitle: 'Help',
        items: [
          {
            id: 'f1111111-1111-4111-8111-111111111111',
            question: 'First?',
            answer: 'First answer.',
          },
          {
            id: 'f2222222-2222-4222-8222-222222222222',
            question: 'Second?',
            answer: 'Second answer.',
          },
        ],
      };
      const payload = configWith([faqSection]);
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      configModel.findOneAndUpdate.mockReturnValue(
        query(row({ draft: payload, draftRevision: 2 })),
      );

      const state = await service.saveDraft(storeA, 'actor', payload, 1);

      expect(configModel.findOneAndUpdate).toHaveBeenCalledWith(
        { storeId: storeA, draftRevision: 1 },
        {
          $set: {
            draft: expect.objectContaining({
              sections: [
                expect.objectContaining({
                  type: 'faq',
                  items: [
                    expect.objectContaining({ id: 'f1111111-1111-4111-8111-111111111111' }),
                    expect.objectContaining({ id: 'f2222222-2222-4222-8222-222222222222' }),
                  ],
                }),
              ],
            }),
            draftUpdatedAt: expect.any(Date),
            draftUpdatedBy: 'actor',
          },
          $inc: { draftRevision: 1 },
        },
        { new: true },
      );
      const saved: any = state.draft.sections[0];
      expect(saved.items.map((item: any) => item.question.en)).toEqual(['First?', 'Second?']);
      expect(productModel.find).not.toHaveBeenCalled();
      expect(categoryModel.find).not.toHaveBeenCalled();
      expect(boxModel.find).not.toHaveBeenCalled();
    });

    it('rejects a malformed FAQ item before reading or writing', async () => {
      const { service, configModel, productModel } = build();
      const payload = configWith([
        {
          id: SECTION_IDS[0],
          type: 'faq',
          enabled: true,
          title: 'FAQ',
          subtitle: '',
          items: [
            {
              id: 'f1111111-1111-4111-8111-111111111111',
              question: 'Question?',
              answer: '   ',
            },
          ],
        },
      ]);

      await expectError(service.saveDraft(storeA, 'actor', payload, 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.path).toBe('sections[0].items[0].answer');
        expect(err.errorParams.reason).toBe('required');
      });
      expect(configModel.findOne).not.toHaveBeenCalled();
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(productModel.find).not.toHaveBeenCalled();
    });

    it('persists features grid items in order without requiring reference lookups', async () => {
      const { service, configModel, productModel, categoryModel, boxModel } = build();
      const featuresSection = {
        id: SECTION_IDS[0],
        type: 'featuresGrid',
        enabled: true,
        title: 'Store highlights',
        subtitle: 'Why shop with us',
        items: [
          {
            id: 'c1111111-1111-4111-8111-111111111111',
            icon: 'truck',
            heading: 'Delivery to all 58 wilayas',
            description: 'Home delivery or pickup point.',
          },
          {
            id: 'c2222222-2222-4222-8222-222222222222',
            icon: 'creditCard',
            heading: 'Cash on delivery',
            description: 'Pay when your order arrives.',
          },
        ],
      };
      const payload = configWith([featuresSection]);
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 1 })));
      configModel.findOneAndUpdate.mockReturnValue(
        query(row({ draft: payload, draftRevision: 2 })),
      );

      const state = await service.saveDraft(storeA, 'actor', payload, 1);

      expect(configModel.findOneAndUpdate).toHaveBeenCalledWith(
        { storeId: storeA, draftRevision: 1 },
        {
          $set: {
            draft: expect.objectContaining({
              sections: [
                expect.objectContaining({
                  type: 'featuresGrid',
                  items: [
                    expect.objectContaining({
                      id: 'c1111111-1111-4111-8111-111111111111',
                      icon: 'truck',
                    }),
                    expect.objectContaining({
                      id: 'c2222222-2222-4222-8222-222222222222',
                      icon: 'creditCard',
                    }),
                  ],
                }),
              ],
            }),
            draftUpdatedAt: expect.any(Date),
            draftUpdatedBy: 'actor',
          },
          $inc: { draftRevision: 1 },
        },
        { new: true },
      );
      const saved: any = state.draft.sections[0];
      expect(saved.items.map((item: any) => item.id)).toEqual([
        'c1111111-1111-4111-8111-111111111111',
        'c2222222-2222-4222-8222-222222222222',
      ]);
      expect(saved.items.map((item: any) => item.heading.en)).toEqual([
        'Delivery to all 58 wilayas',
        'Cash on delivery',
      ]);
      expect(productModel.find).not.toHaveBeenCalled();
      expect(categoryModel.find).not.toHaveBeenCalled();
      expect(boxModel.find).not.toHaveBeenCalled();
    });

    it('rejects a malformed features grid item before reading or writing', async () => {
      const { service, configModel, productModel } = build();
      const payload = configWith([
        {
          id: SECTION_IDS[0],
          type: 'featuresGrid',
          enabled: true,
          title: 'Highlights',
          subtitle: '',
          items: [
            {
              id: 'c1111111-1111-4111-8111-111111111111',
              icon: 'not-a-real-icon',
              heading: 'Cash on delivery',
              description: 'Pay when your order arrives.',
            },
          ],
        },
      ]);

      await expectError(service.saveDraft(storeA, 'actor', payload, 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.path).toBe('sections[0].items[0].icon');
        expect(err.errorParams.reason).toBe('invalid_value');
      });
      expect(configModel.findOne).not.toHaveBeenCalled();
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(productModel.find).not.toHaveBeenCalled();
    });
  });

  describe('publish', () => {
    it('rejects publish when there is no row or no draft', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));
      await expectError(service.publish(storeA, 'actor', 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.reason).toBe('draft_missing');
      });

      configModel.findOne.mockReturnValue(query(row({ draft: null })));
      await expectError(service.publish(storeA, 'actor', 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.reason).toBe('draft_missing');
      });
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('re-validates a malformed stored draft before publishing', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query(row({ draft: { schemaVersion: 1, sections: 'nope' }, draftRevision: 1 })),
      );
      await expectError(service.publish(storeA, 'actor', 1), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
      });
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('rejects publish when a referenced product/category no longer exists in store', async () => {
      const { service, configModel, productModel, categoryModel } = build();
      configModel.findOne.mockReturnValue(
        query(row({ draft: configWithAllRefs(), draftRevision: 1 })),
      );
      mockAllReferencesFound(productModel, categoryModel);
      categoryModel.find.mockReturnValue(query([]));

      await expectError(service.publish(storeA, 'actor', 1), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.reason).toBe('category_not_in_store');
        expect(err.errorParams.path).toBe('sections[0].categoryIds[0]');
      });
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
      // Ownership still does not filter by published/archived on publish.
      expect(productModel.find.mock.calls[0][0]).toEqual({
        _id: {
          $in: [
            new Types.ObjectId(PRODUCT_1),
            new Types.ObjectId(PRODUCT_2),
            new Types.ObjectId(PRODUCT_3),
          ],
        },
        storeId: storeA,
      });
    });

    it('rejects publish when a referenced box no longer exists in store', async () => {
      const { service, configModel, boxModel } = build();
      configModel.findOne.mockReturnValue(
        query(row({ draft: configWith([promoBoxSection()]), draftRevision: 1 })),
      );
      boxModel.find.mockReturnValue(query([]));

      await expectError(service.publish(storeA, 'actor', 1), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
        expect(err.errorParams.reason).toBe('box_not_in_store');
        expect(err.errorParams.path).toBe('sections[0].boxId');
      });
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('publishes atomically with a pipeline update and keeps mode untouched', async () => {
      const { service, configModel } = build();
      const draft = configWith([]);
      configModel.findOne.mockReturnValue(
        query(row({ mode: 'custom', draft, draftRevision: 2 })),
      );
      configModel.findOneAndUpdate.mockReturnValue(
        query(
          row({
            mode: 'custom',
            draft,
            published: draft,
            previousPublished: null,
            draftRevision: 2,
            publishedRevision: 2,
            publishedAt: new Date('2026-12-15T12:00:00.000Z'),
            publishedBy: 'actor',
          }),
        ),
      );

      const state = await service.publish(storeA, 'actor@test.com', 2);

      expect(configModel.findOneAndUpdate).toHaveBeenCalledWith(
        { storeId: storeA, draftRevision: 2 },
        [
          {
            $set: {
              previousPublished: {
                $cond: [
                  { $ne: [{ $ifNull: ['$published', null] }, null] },
                  '$published',
                  '$previousPublished',
                ],
              },
              published: draft,
              publishedRevision: '$draftRevision',
              publishedAt: expect.any(Date),
              publishedBy: 'actor@test.com',
              updatedAt: expect.any(Date),
            },
          },
        ],
        { new: true, updatePipeline: true },
      );
      const pipeline = configModel.findOneAndUpdate.mock.calls[0][1];
      expect(pipeline[0].$set.mode).toBeUndefined();
      expect(state.mode).toBe('custom');
      expect(state.publishedRevision).toBe(2);
      expect(state.hasUnpublishedChanges).toBe(false);
    });

    it('returns a conflict when expectedDraftRevision does not match', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draft: configWith([]), draftRevision: 2 })));
      configModel.findOneAndUpdate.mockReturnValue(query(null));

      await expectError(service.publish(storeA, 'actor', 1), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('concurrent_publish');
      });
    });
  });

  describe('setMode', () => {
    it('updates only mode on an existing row and preserves all config fields', async () => {
      const { service, configModel } = build();
      const existing = row({
        mode: 'default',
        draft: configWith([]),
        published: configWith([]),
        draftRevision: 4,
        publishedRevision: 3,
      });
      configModel.findOne.mockReturnValue(query(existing));
      configModel.findOneAndUpdate.mockReturnValue(
        query({ ...existing, mode: 'custom' }),
      );

      const state = await service.setMode(storeA, 'custom');

      expect(configModel.findOneAndUpdate).toHaveBeenCalledWith(
        { storeId: storeA },
        { $set: { mode: 'custom' } },
        { new: true },
      );
      expect(state.mode).toBe('custom');
      expect(state.draftRevision).toBe(4);
      expect(state.publishedRevision).toBe(3);
    });

    it('checks expectedRevision when supplied', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(row({ draftRevision: 4 })));
      configModel.findOneAndUpdate.mockReturnValue(query(row({ mode: 'default', draftRevision: 4 })));

      await service.setMode(storeA, 'default', 4);
      expect(configModel.findOneAndUpdate).toHaveBeenCalledWith(
        { storeId: storeA, draftRevision: 4 },
        { $set: { mode: 'default' } },
        { new: true },
      );

      configModel.findOneAndUpdate.mockReturnValue(query(null));
      await expectError(service.setMode(storeA, 'default', 3), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('revision_mismatch');
      });
    });

    it('creates a config row with draft null when switching a brand-new store to custom', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));
      configModel.create.mockImplementation(async (data: any) => ({ ...row(data) }));

      const state = await service.setMode(storeA, 'custom');

      expect(configModel.create).toHaveBeenCalledWith({
        storeId: storeA,
        mode: 'custom',
        draft: null,
        published: null,
        previousPublished: null,
        draftRevision: 0,
        publishedRevision: null,
      });
      expect(state.mode).toBe('custom');
      expect(state.draft.sections).toEqual([]);
      expect(state.hasUnpublishedChanges).toBe(false);
    });

    it('does not write when switching a brand-new store to default', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));

      const state = await service.setMode(storeA, 'default');

      expect(configModel.create).not.toHaveBeenCalled();
      expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(state.mode).toBe('default');
    });

    it('conflicts when a brand-new store supplies a non-zero expectedRevision', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));
      await expectError(service.setMode(storeA, 'custom', 1), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
      });
      expect(configModel.create).not.toHaveBeenCalled();
    });

    it('maps a duplicate-key race on create to a conflict', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));
      configModel.create.mockRejectedValue({ code: 11000 });
      await expectError(service.setMode(storeA, 'custom'), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
      });
    });
  });

  describe('restorePrevious', () => {
    it('returns a no_previous conflict when no row or previous snapshot exists', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));
      await expectError(service.restorePrevious(storeA, 'actor', 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('no_previous');
      });

      configModel.findOne.mockReturnValue(query(row({ previousPublished: null })));
      await expectError(service.restorePrevious(storeA, 'actor', 0), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('no_previous');
      });
    });

    it('copies the previous published snapshot into the draft without publishing', async () => {
      const { service, configModel } = build();
      const previous = configWith([]);
      configModel.findOne.mockReturnValue(
        query(row({ draftRevision: 2, previousPublished: previous })),
      );
      configModel.findOneAndUpdate.mockReturnValue(
        query(row({ draft: previous, draftRevision: 3, previousPublished: previous })),
      );

      const state = await service.restorePrevious(storeA, 'actor@test.com', 2);

      const [filter, update, options] = configModel.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({ storeId: storeA, draftRevision: 2 });
      expect(update).toEqual({
        $set: {
          draft: previous,
          draftUpdatedAt: expect.any(Date),
          draftUpdatedBy: 'actor@test.com',
        },
        $inc: { draftRevision: 1 },
      });
      expect(update.$set.published).toBeUndefined();
      expect(options).toEqual({ new: true });
      expect(state.draftRevision).toBe(3);
    });

    it('conflicts when the restore loses the revision race', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query(row({ draftRevision: 2, previousPublished: configWith([]) })),
      );
      configModel.findOneAndUpdate.mockReturnValue(query(null));
      await expectError(service.restorePrevious(storeA, 'actor', 2), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_CONFLICT);
        expect(err.errorParams.reason).toBe('revision_mismatch');
      });
    });
  });

  describe('getPublic', () => {
    it('rejects an invalid store id before touching the database', async () => {
      const { service, storesService, configModel } = build();
      await expectError(service.getPublic('not-an-id'), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.VALIDATION_INVALID_ID);
      });
      expect(storesService.findOne).not.toHaveBeenCalled();
      expect(configModel.findOne).not.toHaveBeenCalled();
    });

    it('propagates store unavailability errors', async () => {
      const { service, storesService } = build();
      storesService.findOne.mockRejectedValue(
        new AppException(AppErrorCode.STORE_NOT_ACTIVE),
      );
      await expectError(service.getPublic(storeA.toHexString()), (err) => {
        expect(err.errorCode).toBe(AppErrorCode.STORE_NOT_ACTIVE);
      });
    });

    it('returns default with no published config when the store has no row', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query(null));

      const result = await service.getPublic(storeA.toHexString());

      expect(configModel.findOne).toHaveBeenCalledWith({ storeId: storeA });
      expect(configModel.findOne.mock.results[0].value.select).toHaveBeenCalledWith(
        'mode published',
      );
      expect(result).toEqual({
        storeId: storeA.toHexString(),
        mode: 'default',
        published: null,
      });
    });

    it('never exposes published config while the store is in default mode', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query({ mode: 'default', published: configWith([]) }),
      );
      const result = await service.getPublic(storeA.toHexString());
      expect(result).toEqual({
        storeId: storeA.toHexString(),
        mode: 'default',
        published: null,
      });
    });

    it('normalizes legacy categories sections in the public payload', async () => {
      const { service, configModel } = build();
      const published = configWith([
        {
          ...categoriesSection([CATEGORY_1]),
          displayStyle: 'cards',
        },
      ]);
      configModel.findOne.mockReturnValue(query({ mode: 'custom', published }));

      const result = await service.getPublic(storeA.toHexString());
      const section: any = (result.published as any)?.sections?.[0];
      expect(section).toEqual(
        expect.objectContaining({
          type: 'categories',
          displayStyle: 'slider',
          columns: 4,
          rows: 1,
          imageShape: 'rounded',
          showImages: true,
        }),
      );
      expect(section.categoryIds).toEqual([CATEGORY_1]);
    });

    it('returns only storeId, mode and published for a valid custom config', async () => {
      const { service, configModel } = build();
      const published = configWith([manualSection()]);
      configModel.findOne.mockReturnValue(query({ mode: 'custom', published }));

      const result = await service.getPublic(storeA.toHexString());

      expect(Object.keys(result).sort()).toEqual(['mode', 'published', 'storeId']);
      expect(result.mode).toBe('custom');
      expect(result.published).toEqual(
        expect.objectContaining({ schemaVersion: 1, sections: expect.any(Array) }),
      );
      expect((result as any).draft).toBeUndefined();
      expect((result as any).previousPublished).toBeUndefined();
      expect((result as any).draftRevision).toBeUndefined();
    });

    it('fails closed to published null when the stored published payload is malformed', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query({ mode: 'custom', published: { schemaVersion: 1, sections: 'oops' } }),
      );
      const result = await service.getPublic(storeA.toHexString());
      expect(result).toEqual({
        storeId: storeA.toHexString(),
        mode: 'custom',
        published: null,
      });
    });

    it('fails closed for unsupported schema versions', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(
        query({ mode: 'custom', published: { ...configWith([]), schemaVersion: 2 } }),
      );
      const result = await service.getPublic(storeA.toHexString());
      expect(result).toEqual({
        storeId: storeA.toHexString(),
        mode: 'custom',
        published: null,
      });
    });

    it('handles a custom store with no published payload', async () => {
      const { service, configModel } = build();
      configModel.findOne.mockReturnValue(query({ mode: 'custom', published: null }));
      const result = await service.getPublic(storeA.toHexString());
      expect(result).toEqual({
        storeId: storeA.toHexString(),
        mode: 'custom',
        published: null,
      });
    });
  });

  it('uses distinct store object ids in every query (tenancy)', async () => {
    const { service, configModel } = build();
    configModel.findOne.mockReturnValue(query(null));
    await service.getMine(storeA);
    await service.getMine(storeB);

    expect(configModel.findOne.mock.calls[0][0]).toEqual({ storeId: storeA });
    expect(configModel.findOne.mock.calls[1][0]).toEqual({ storeId: storeB });
    expect(configModel.findOne.mock.calls[0][0].storeId).not.toEqual(
      configModel.findOne.mock.calls[1][0].storeId,
    );
  });
});
