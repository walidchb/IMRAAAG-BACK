import { Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AdminCategoriesService } from './admin-categories.service';
import { AdminCategoryQueryDto } from './dto/admin-category-query.dto';

const CATEGORY_ID = '607f1f77bcf86cd7994390aa';
const SUB_ID = '607f1f77bcf86cd7994390bb';
const STORE_ID = '507f1f77bcf86cd7994390cc';

function chain(result: unknown) {
  const q: any = {
    select: jest.fn(() => q),
    sort: jest.fn(() => q),
    skip: jest.fn(() => q),
    limit: jest.fn(() => q),
    lean: jest.fn(() => q),
    exec: jest.fn(async () => result),
  };
  return q;
}

function storeDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: STORE_ID,
    storeName: 'Atelier',
    storeSlug: 'atelier',
    subdomain: 'atelier',
    ownerStatus: 'Enabled',
    adminStatus: 'Active',
    status: 'Active',
    ...overrides,
  };
}

function categoryDoc(overrides: Record<string, unknown> = {}) {
  const at = new Date('2026-01-01T10:00:00.000Z');
  return {
    _id: CATEGORY_ID,
    storeId: STORE_ID,
    nameEn: 'Shoes',
    nameAr: 'أحذية',
    nameFr: 'Chaussures',
    slug: 'shoes',
    image: 'https://cdn/shoes.png',
    isPublished: true,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

function subcategoryDoc(overrides: Record<string, unknown> = {}) {
  const at = new Date('2026-01-02T10:00:00.000Z');
  return {
    _id: SUB_ID,
    storeId: null,
    categoryId: CATEGORY_ID,
    nameEn: 'Sneakers',
    nameAr: 'رياضية',
    nameFr: 'Baskets',
    slug: 'sneakers',
    isPublished: false,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

describe('AdminCategoriesService', () => {
  let categoryModel: any;
  let subCategoryModel: any;
  let productModel: any;
  let storeModel: any;
  let service: AdminCategoriesService;

  beforeEach(() => {
    categoryModel = { aggregate: jest.fn(), find: jest.fn(), findOne: jest.fn() };
    subCategoryModel = {
      aggregate: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
      collection: { name: 'subcategories' },
    };
    productModel = { aggregate: jest.fn(), countDocuments: jest.fn() };
    storeModel = { find: jest.fn(), findOne: jest.fn() };
    service = new AdminCategoriesService(
      categoryModel,
      subCategoryModel,
      productModel,
      storeModel,
    );
  });

  function wireListPage(rows: unknown[]) {
    categoryModel.aggregate.mockReturnValue(
      chain([{ rows, count: [{ total: rows.length }] }]),
    );
  }

  describe('list()', () => {
    it('unions categories and subcategories with dual-form store matching and filters', async () => {
      wireListPage([]);

      await service.list({
        storeId: STORE_ID,
        publication: 'published',
        createdFrom: '2026-01-01',
        createdTo: '2026-01-31',
        search: 'C++ (main)',
      } as any);

      const pipeline = categoryModel.aggregate.mock.calls[0][0];
      const base = pipeline[0].$match;
      const union = pipeline.find((stage: any) => stage.$unionWith);

      expect(base.isDeleted).toEqual({ $ne: true });
      expect(base.storeId.$in.map(String)).toEqual(
        expect.arrayContaining([STORE_ID]),
      );
      expect(base.isPublished).toBe(true);
      expect(base.createdAt.$gte.toISOString()).toBe('2026-01-01T00:00:00.000Z');
      expect(base.createdAt.$lte.toISOString()).toBe('2026-01-31T23:59:59.999Z');
      expect(base.$or[0].nameEn.test('C++ (main)')).toBe(true);
      expect(base.$or[0].nameEn.test('C main')).toBe(false);
      expect(base.$or.some((clause: any) => clause._id)).toBe(false);

      expect(union.$unionWith.coll).toBe('subcategories');
      const subMatch = union.$unionWith.pipeline[0].$match;
      expect(subMatch.storeId.$in.map(String)).toContain(STORE_ID);
    });

    it('adds an exact-id branch for a valid ObjectId search', async () => {
      wireListPage([]);
      await service.list({ search: CATEGORY_ID } as any);

      const base = categoryModel.aggregate.mock.calls[0][0][0].$match;
      expect(base.$or.some((clause: any) => clause._id instanceof Types.ObjectId)).toBe(
        true,
      );
    });

    it('ignores parentCategoryId and never unions when level is category', async () => {
      categoryModel.aggregate.mockReturnValue(
        chain([{ rows: [], count: [{ total: 0 }] }]),
      );

      await service.list({
        level: 'category',
        parentCategoryId: CATEGORY_ID,
      } as any);

      const pipeline = categoryModel.aggregate.mock.calls[0][0];
      expect(pipeline.some((stage: any) => stage.$unionWith)).toBe(false);
      expect(pipeline[0].$match).not.toHaveProperty('categoryId');
      expect(subCategoryModel.aggregate).not.toHaveBeenCalled();
    });

    it('scopes to a parent category when level is subcategory', async () => {
      subCategoryModel.aggregate.mockReturnValue(
        chain([{ rows: [], count: [{ total: 0 }] }]),
      );

      await service.list({
        level: 'subcategory',
        parentCategoryId: CATEGORY_ID,
      } as any);

      const match = subCategoryModel.aggregate.mock.calls[0][0][0].$match;
      expect(match.categoryId.$in.map(String)).toEqual(
        expect.arrayContaining([CATEGORY_ID]),
      );
      expect(categoryModel.aggregate).not.toHaveBeenCalled();
    });

    it('rejects an inverted created-at range', async () => {
      await expect(
        service.list({ createdFrom: '2026-02-01', createdTo: '2026-01-01' } as any),
      ).rejects.toMatchObject({ errorCode: 'VALIDATION_INVALID_VALUE' });
    });

    it('batch-enriches stores, parents, product counts and subcategory counts', async () => {
      wireListPage([
        // Real lean docs carry ObjectId instances for Mixed id fields.
        { ...categoryDoc({ storeId: new Types.ObjectId(STORE_ID) }), __kind: 'category' },
        {
          ...subcategoryDoc({ categoryId: new Types.ObjectId(CATEGORY_ID) }),
          __kind: 'subcategory',
        },
      ]);
      categoryModel.find.mockReturnValue(chain([categoryDoc()]));
      storeModel.find.mockReturnValue(chain([storeDoc()]));
      productModel.aggregate.mockReturnValue(
        chain([
          { _id: { category: CATEGORY_ID, subCategory: SUB_ID }, count: 2 },
          { _id: { category: CATEGORY_ID, subCategory: null }, count: 1 },
        ]),
      );
      subCategoryModel.aggregate.mockReturnValue(
        chain([{ _id: CATEGORY_ID, count: 1 }]),
      );

      const result = await service.list({} as any);

      const [category, sub] = result.items;
      expect(category.kind).toBe('category');
      expect(category.productCount).toBe(3);
      expect(category.subCategoryCount).toBe(1);
      expect(category.image).toBe('https://cdn/shoes.png');
      expect(category.store?.id).toBe(STORE_ID);
      expect(category.parentCategoryId).toBeNull();

      expect(sub.kind).toBe('subcategory');
      expect(sub.productCount).toBe(2);
      expect(sub.subCategoryCount).toBeNull();
      expect(sub.image).toBeNull();
      expect(sub.isPublished).toBe(false);
      expect(sub.parentCategoryId).toBe(CATEGORY_ID);
      expect(sub.parentCategory?.nameEn).toBe('Shoes');
      // Effective store falls back to the parent when the subcategory has none.
      expect(sub.storeId).toBe(STORE_ID);
      expect(sub.store?.id).toBe(STORE_ID);

      // One batch store query, no per-row lookups.
      expect(storeModel.find).toHaveBeenCalledTimes(1);
      expect(productModel.aggregate).toHaveBeenCalledTimes(1);
    });

    it('renders a null store and an unlinked storeId when no store is attached', async () => {
      wireListPage([{ ...categoryDoc({ storeId: null }), __kind: 'category' }]);
      productModel.aggregate.mockReturnValue(chain([]));
      subCategoryModel.aggregate.mockReturnValue(chain([]));

      const result = await service.list({} as any);

      expect(result.items[0].storeId).toBeNull();
      expect(result.items[0].store).toBeNull();
      expect(storeModel.find).not.toHaveBeenCalled();
    });

    it('keeps the parent id but renders a missing parent as null', async () => {
      wireListPage([
        {
          ...subcategoryDoc({ storeId: STORE_ID, categoryId: CATEGORY_ID }),
          __kind: 'subcategory',
        },
      ]);
      categoryModel.find.mockReturnValue(chain([]));
      storeModel.find.mockReturnValue(chain([storeDoc()]));
      productModel.aggregate.mockReturnValue(chain([]));

      const result = await service.list({} as any);

      expect(result.items[0].parentCategoryId).toBe(CATEGORY_ID);
      expect(result.items[0].parentCategory).toBeNull();
    });
  });

  describe('getCategory()', () => {
    it('returns the category, store, subcategories and consistent counts', async () => {
      categoryModel.findOne.mockReturnValue(chain(categoryDoc()));
      subCategoryModel.find.mockReturnValue(chain([subcategoryDoc()]));
      storeModel.findOne.mockReturnValue(chain(storeDoc()));
      productModel.countDocuments.mockReturnValue(chain(5));
      productModel.aggregate.mockReturnValue(chain([{ _id: SUB_ID, count: 3 }]));

      const result = await service.getCategory(CATEGORY_ID);

      expect(result.category.id).toBe(CATEGORY_ID);
      expect(result.category.productCount).toBe(5);
      expect(result.category.subCategoryCount).toBe(1);
      expect(result.category.subcategories[0].productCount).toBe(3);
      expect(result.category.store?.id).toBe(STORE_ID);

      const subFilter = subCategoryModel.find.mock.calls[0][0];
      expect(subFilter.categoryId.$in.map(String)).toContain(CATEGORY_ID);
      expect(subFilter.isDeleted).toEqual({ $ne: true });
    });

    it('renders a null store when the category has no store', async () => {
      categoryModel.findOne.mockReturnValue(chain(categoryDoc({ storeId: null })));
      subCategoryModel.find.mockReturnValue(chain([]));
      productModel.countDocuments.mockReturnValue(chain(0));

      const result = await service.getCategory(CATEGORY_ID);

      expect(result.category.storeId).toBeNull();
      expect(result.category.store).toBeNull();
      expect(storeModel.findOne).not.toHaveBeenCalled();
    });

    it('throws CATEGORY_NOT_FOUND for a missing or deleted category', async () => {
      categoryModel.findOne.mockReturnValue(chain(null));
      await expect(service.getCategory(CATEGORY_ID)).rejects.toMatchObject({
        errorCode: 'CATEGORY_NOT_FOUND',
      });
    });

    it('rejects an invalid id before querying', async () => {
      await expect(service.getCategory('not-an-id')).rejects.toMatchObject({
        errorCode: 'VALIDATION_INVALID_ID',
      });
      expect(categoryModel.findOne).not.toHaveBeenCalled();
    });
  });

  describe('getSubcategory()', () => {
    it('returns the subcategory, parent and store', async () => {
      subCategoryModel.findOne.mockReturnValue(chain(subcategoryDoc()));
      categoryModel.findOne.mockReturnValue(chain(categoryDoc()));
      storeModel.findOne.mockReturnValue(chain(storeDoc()));
      productModel.countDocuments.mockReturnValue(chain(3));

      const result = await service.getSubcategory(CATEGORY_ID, SUB_ID);

      expect(result.subcategory.id).toBe(SUB_ID);
      expect(result.subcategory.categoryId).toBe(CATEGORY_ID);
      expect(result.subcategory.parentCategory?.id).toBe(CATEGORY_ID);
      expect(result.subcategory.storeId).toBe(STORE_ID);
      expect(result.subcategory.store?.id).toBe(STORE_ID);
      expect(result.subcategory.productCount).toBe(3);

      const filter = subCategoryModel.findOne.mock.calls[0][0];
      expect(filter._id).toBeInstanceOf(Types.ObjectId);
      // Route parent must match the stored parent (dual-form).
      expect(filter.categoryId.$in.map(String)).toContain(CATEGORY_ID);
    });

    it('renders a missing parent as null without throwing', async () => {
      subCategoryModel.findOne.mockReturnValue(
        chain(subcategoryDoc({ storeId: STORE_ID })),
      );
      categoryModel.findOne.mockReturnValue(chain(null));
      storeModel.findOne.mockReturnValue(chain(storeDoc()));
      productModel.countDocuments.mockReturnValue(chain(0));

      const result = await service.getSubcategory(CATEGORY_ID, SUB_ID);

      expect(result.subcategory.parentCategory).toBeNull();
      expect(result.subcategory.storeId).toBe(STORE_ID);
    });

    it('throws SUBCATEGORY_NOT_FOUND when the parent does not match', async () => {
      subCategoryModel.findOne.mockReturnValue(chain(null));
      await expect(
        service.getSubcategory(CATEGORY_ID, SUB_ID),
      ).rejects.toMatchObject({ errorCode: 'SUBCATEGORY_NOT_FOUND' });
    });
  });

  it('validates the query DTO enums, ids and bounds', async () => {
    const bad = plainToInstance(AdminCategoryQueryDto, {
      level: 'grandchild',
      publication: 'archived',
      parentCategoryId: 'not-an-id',
      limit: 1000,
    });
    const errors = await validate(bad);
    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['level', 'publication', 'parentCategoryId', 'limit']),
    );
  });
});
