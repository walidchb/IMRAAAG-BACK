import { Types } from 'mongoose';
import { AdminProductsService } from './admin-products.service';
import { AppException } from '../../../common/errors/app-exception';
import { AppErrorCode } from '../../../common/errors/error-codes.enum';
import { StoreAdminStatus, StoreOwnerStatus, StoreStatus } from '../../stores/schemas/store-status.enum';

const PRODUCT_ID = '507f1f77bcf86cd799439011';
const STORE_ID = '507f1f77bcf86cd799439012';
const SELLER_ID = '607f1f77bcf86cd799439013';
const CATEGORY_ID = '707f1f77bcf86cd799439014';
const SUB_CATEGORY_ID = '707f1f77bcf86cd799439015';

function execQuery(result: unknown) {
  const q: any = { exec: jest.fn(async () => result) };
  return q;
}

function chainQuery(result: unknown) {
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

function aggregateQuery(result: unknown) {
  return { exec: jest.fn(async () => result) } as any;
}

function productDoc(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-01-01T10:00:00.000Z');
  return {
    _id: PRODUCT_ID,
    vendorEmail: 'owner@imraaah.com',
    storeId: STORE_ID,
    nameEn: 'Candle',
    nameAr: 'شمعة',
    nameFr: 'Bougie',
    slug: 'candle',
    category: CATEGORY_ID,
    subCategory: SUB_CATEGORY_ID,
    price: 1000,
    originalPrice: 1500,
    lowStockThreshold: 5,
    weight: 1,
    image: 'https://cdn.example/candle.jpg',
    images: ['https://cdn.example/candle.jpg'],
    published: true,
    isArchived: false,
    archivedAt: null,
    archivedBy: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function storeDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: STORE_ID,
    storeName: 'Atelier',
    storeSlug: 'atelier',
    subdomain: 'atelier',
    vendorId: new Types.ObjectId(SELLER_ID),
    vendorEmail: 'owner@imraaah.com',
    status: StoreStatus.ACTIVE,
    ownerStatus: StoreOwnerStatus.ENABLED,
    adminStatus: StoreAdminStatus.ACTIVE,
    ...overrides,
  };
}

function sellerDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: SELLER_ID,
    fullName: 'Owner Name',
    email: 'owner@imraaah.com',
    phoneNumber: '0550000000',
    ...overrides,
  };
}

function summary(overrides: Record<string, unknown> = {}) {
  return {
    variantCount: 2,
    activeVariantCount: 2,
    availableTotal: 9,
    inStock: true,
    hasPriceOverride: false,
    overrideMin: null,
    overrideMax: null,
    ...overrides,
  };
}

describe('AdminProductsService', () => {
  let productModel: any;
  let categoryModel: any;
  let subCategoryModel: any;
  let orderModel: any;
  let variantModel: any;
  let balanceModel: any;
  let storeModel: any;
  let userModel: any;
  let productsService: any;
  let variantsService: any;
  let service: AdminProductsService;

  beforeEach(() => {
    productModel = {
      find: jest.fn(),
      countDocuments: jest.fn(),
      aggregate: jest.fn(),
      findById: jest.fn(),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn(),
    };
    categoryModel = { find: jest.fn(() => chainQuery([])) };
    subCategoryModel = { find: jest.fn(() => chainQuery([])) };
    orderModel = { find: jest.fn(() => chainQuery([])), countDocuments: jest.fn(() => execQuery(0)) };
    variantModel = { collection: { name: 'productvariants' } };
    balanceModel = { collection: { name: 'inventorybalances' } };
    storeModel = { find: jest.fn(() => chainQuery([])), findById: jest.fn(), findOne: jest.fn() };
    userModel = { find: jest.fn(() => chainQuery([])), findById: jest.fn() };
    productsService = { update: jest.fn(), archive: jest.fn(), restore: jest.fn() };
    variantsService = {
      getProductSummaries: jest.fn(async () => new Map()),
      getMatrix: jest.fn(async () => ({ options: [], variants: [] })),
      listVariantIdsForProduct: jest.fn(async () => []),
    };

    service = new AdminProductsService(
      productModel,
      categoryModel,
      subCategoryModel,
      orderModel,
      variantModel,
      balanceModel,
      storeModel,
      userModel,
      productsService,
      variantsService,
    );
  });

  function listMocks(docs: unknown[] = [productDoc()], total = docs.length) {
    const pageQuery = chainQuery(docs);
    productModel.find.mockReturnValue(pageQuery);
    productModel.countDocuments.mockReturnValue(execQuery(total));
    productModel.aggregate.mockReturnValue(aggregateQuery([]));
    variantsService.getProductSummaries.mockResolvedValue(
      new Map([[PRODUCT_ID, summary()]]),
    );
    return pageQuery;
  }

  it('uses fixed createdAt desc ordering and defaults to page 1 / limit 20 (no sort input)', async () => {
    const pageQuery = listMocks();

    const result = await service.list({} as any);

    expect(pageQuery.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(pageQuery.skip).toHaveBeenCalledWith(0);
    expect(pageQuery.limit).toHaveBeenCalledWith(20);
    expect(result).toMatchObject({ total: 1, page: 1, limit: 20, totalPages: 1 });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ id: PRODUCT_ID, stockState: 'in' });
  });

  it('composes status and publication as two independent dimensions', async () => {
    const pageQuery = listMocks([productDoc({ isArchived: true, published: true })]);

    await service.list({ status: 'disabled', publication: 'published' } as any);

    const filter = productModel.find.mock.calls[0][0];
    expect(filter.$and).toEqual(
      expect.arrayContaining([{ isArchived: true }, { published: true }]),
    );
    expect(pageQuery.limit).toHaveBeenCalledWith(20);
  });

  it('includes disabled and unpublished products when no status/publication filter is set', async () => {
    listMocks([productDoc({ isArchived: true, published: false })]);

    const result = await service.list({} as any);

    const filter = productModel.find.mock.calls[0][0];
    expect(JSON.stringify(filter)).not.toContain('isArchived');
    expect(result.items[0]).toMatchObject({ isArchived: true, published: false });
  });

  it('escapes regex metacharacters and adds an exact _id branch only for a valid ObjectId', async () => {
    listMocks([]);

    await service.list({ search: 'C++ (test) [1]' } as any);
    let filter = productModel.find.mock.calls[0][0];
    const regex: RegExp = filter.$and[0].$or[0].nameEn;
    expect(regex.test('C++ (test) [1]')).toBe(true);
    expect(filter.$and[0].$or.some((clause: any) => clause._id)).toBe(false);

    listMocks([]);
    productModel.find.mockClear();
    await service.list({ search: PRODUCT_ID } as any);
    filter = productModel.find.mock.calls[0][0];
    expect(filter.$and[0].$or.some((clause: any) => clause._id)).toBe(true);
  });

  it('resolves a store filter through both stored id shapes plus the legacy email', async () => {
    listMocks([]);
    storeModel.findById.mockReturnValue(chainQuery({ vendorEmail: 'owner@imraaah.com' }));

    await service.list({ storeId: STORE_ID } as any);

    const filter = productModel.find.mock.calls[0][0];
    const storeBranch = filter.$and[0];
    expect(storeBranch.$or[0].storeId.$in.map(String)).toEqual(
      expect.arrayContaining([STORE_ID]),
    );
    expect(storeBranch.$or.some((clause: any) => clause.vendorEmail)).toBe(true);
  });

  it('resolves a seller filter through the owned store (ObjectId or BSON string)', async () => {
    listMocks([]);
    userModel.findById.mockReturnValue(chainQuery({ email: 'owner@imraaah.com' }));
    storeModel.findOne.mockReturnValue(chainQuery({ _id: STORE_ID, vendorEmail: 'owner@imraaah.com' }));

    await service.list({ sellerId: SELLER_ID } as any);

    expect(storeModel.findOne).toHaveBeenCalledWith({
      vendorId: { $in: [new Types.ObjectId(SELLER_ID), SELLER_ID] },
    });
    const filter = productModel.find.mock.calls[0][0];
    expect(filter.$and[0].$or.some((clause: any) => clause.storeId)).toBe(true);
  });

  it('computes counts over the scope but ignores status and publication', async () => {
    listMocks([]);
    productModel.aggregate.mockReturnValue(
      aggregateQuery([
        { _id: { published: true, archived: false }, count: 3 },
        { _id: { published: true, archived: true }, count: 2 },
        { _id: { published: false, archived: false }, count: 1 },
      ]),
    );

    const result = await service.list({ status: 'disabled' } as any);

    const pipeline = productModel.aggregate.mock.calls[0][0];
    expect(pipeline[0].$match).toEqual({});
    expect(result.counts).toEqual({
      all: 6,
      enabled: 4,
      disabled: 2,
      published: 5,
      unpublished: 1,
    });
  });

  it('runs the stock aggregation only when a stock bucket is selected', async () => {
    listMocks([]);
    productModel.aggregate
      .mockReturnValueOnce(aggregateQuery([]))
      .mockReturnValueOnce(aggregateQuery([{ rows: [productDoc()], count: [{ total: 1 }] }]));

    const result = await service.list({ stock: 'low' } as any);

    expect(productModel.find).not.toHaveBeenCalled();
    const stockPipeline = productModel.aggregate.mock.calls[1][0];
    expect(JSON.stringify(stockPipeline)).toContain('$facet');
    expect(JSON.stringify(stockPipeline)).toContain('$lookup');
    expect(result.total).toBe(1);
  });

  it('rejects inverted date and price ranges', async () => {
    listMocks([]);
    await expect(
      service.list({ createdFrom: '2026-02-01', createdTo: '2026-01-01' } as any),
    ).rejects.toBeInstanceOf(AppException);

    await expect(
      service.list({ minPrice: 10, maxPrice: 5 } as any),
    ).rejects.toMatchObject({
      errorCode: AppErrorCode.VALIDATION_INVALID_VALUE,
    });
  });

  it('degrades the detail matrix and related orders instead of failing the page', async () => {
    const source = productDoc();
    productModel.findById.mockReturnValue(chainQuery(source));
    storeModel.find.mockReturnValue(chainQuery([storeDoc()]));
    userModel.find.mockReturnValue(chainQuery([sellerDoc()]));
    categoryModel.find.mockReturnValue(
      chainQuery([{ _id: CATEGORY_ID, nameEn: 'Home', nameAr: 'منزل', nameFr: 'Maison', slug: 'home', isPublished: true, isDeleted: false }]),
    );
    subCategoryModel.find.mockReturnValue(
      chainQuery([{ _id: SUB_CATEGORY_ID, categoryId: CATEGORY_ID, nameEn: 'Candles', nameAr: 'شموع', nameFr: 'Bougies', slug: 'candles', isPublished: true }]),
    );
    variantsService.getProductSummaries.mockResolvedValue(new Map([[PRODUCT_ID, summary()]]));
    variantsService.getMatrix.mockRejectedValue(new Error('matrix failed'));
    orderModel.countDocuments.mockReturnValueOnce(execQuery(3)).mockReturnValueOnce(execQuery(1));
    orderModel.find.mockReturnValue(
      chainQuery([
        {
          _id: '807f1f77bcf86cd799439016',
          orderNo: '000001',
          status: { slug: 'delivered' },
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
          total: 1200,
          customer: { name: 'Customer' },
        },
      ]),
    );

    const result = await service.get(PRODUCT_ID);

    expect(result.product.matrix).toBeNull();
    expect(result.product.relatedOrders).toMatchObject({ total: 3, activeCount: 1 });
    expect(result.product.relatedOrders.recent[0]).toMatchObject({
      orderNo: '000001',
      status: 'delivered',
      customerName: 'Customer',
    });
    expect(result.product.canEdit).toBe(true);
    expect(result.product.category?.nameEn).toBe('Home');

    const selectArg = productModel.findById.mock.results[0].value.select.mock.calls[0][0];
    expect(String(selectArg)).not.toContain('storeId_vendorEmail');
  });

  it('marks an archived product as readable but not editable', async () => {
    productModel.findById.mockReturnValue(chainQuery(productDoc({ isArchived: true })));
    variantsService.getProductSummaries.mockResolvedValue(new Map([[PRODUCT_ID, summary()]]));

    const result = await service.get(PRODUCT_ID);

    expect(result.product).toMatchObject({
      isArchived: true,
      canEdit: false,
      canDisable: false,
      canEnable: true,
    });
  });

  it('lists store categories and subcategories with the store-first grouping', async () => {
    categoryModel.find.mockReturnValue(
      chainQuery([
        { _id: CATEGORY_ID, nameEn: 'Home', nameAr: 'منزل', nameFr: 'Maison', slug: 'home', isPublished: true, isDeleted: false },
      ]),
    );
    subCategoryModel.find.mockReturnValue(
      chainQuery([
        { _id: SUB_CATEGORY_ID, categoryId: CATEGORY_ID, nameEn: 'Candles', nameAr: 'شموع', nameFr: 'Bougies', slug: 'candles', isPublished: true },
      ]),
    );

    const result = await service.listCategories(STORE_ID);

    expect(categoryModel.find).toHaveBeenCalledWith({
      storeId: { $in: [new Types.ObjectId(STORE_ID), STORE_ID] },
      isDeleted: false,
    });
    expect(result.categories).toHaveLength(1);
    expect(result.categories[0].subCategories[0]).toMatchObject({
      id: SUB_CATEGORY_ID,
      categoryId: CATEGORY_ID,
    });
  });

  it('delegates an edit to ProductsService.update with the resolved owner identity', async () => {
    productModel.findById.mockReturnValue(
      chainQuery({ _id: PRODUCT_ID, storeId: STORE_ID, vendorEmail: 'owner@imraaah.com' }),
    );
    storeModel.findById.mockReturnValue(chainQuery(storeDoc()));
    productsService.update.mockResolvedValue({});
    const getSpy = jest
      .spyOn(service, 'get')
      .mockResolvedValue({ product: { id: PRODUCT_ID } } as any);

    await service.update(PRODUCT_ID, { price: 900 }, { id: 'admin-1' } as any);

    expect(productsService.update).toHaveBeenCalledWith(
      PRODUCT_ID,
      { price: 900 },
      'owner@imraaah.com',
      SELLER_ID,
    );
    expect(getSpy).toHaveBeenCalledWith(PRODUCT_ID);
    expect(productModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(productModel.updateOne).not.toHaveBeenCalled();
  });

  it('falls back to the legacy owner email when the store has no valid vendorId', async () => {
    productModel.findById.mockReturnValue(
      chainQuery({ _id: PRODUCT_ID, storeId: STORE_ID, vendorEmail: 'owner@imraaah.com' }),
    );
    storeModel.findById.mockReturnValue(
      chainQuery(storeDoc({ vendorId: 'not-an-object-id' })),
    );
    productsService.update.mockResolvedValue({});
    jest.spyOn(service, 'get').mockResolvedValue({ product: {} } as any);

    await service.update(PRODUCT_ID, { published: true }, { id: 'admin-1' } as any);

    expect(productsService.update).toHaveBeenCalledWith(
      PRODUCT_ID,
      { published: true },
      'owner@imraaah.com',
      undefined,
    );
  });

  it('returns the detail without writing when no updatable field is present', async () => {
    productModel.findById.mockReturnValue(
      chainQuery({ _id: PRODUCT_ID, storeId: STORE_ID, vendorEmail: 'owner@imraaah.com' }),
    );
    const getSpy = jest
      .spyOn(service, 'get')
      .mockResolvedValue({ product: { id: PRODUCT_ID } } as any);

    await service.update(PRODUCT_ID, {}, { id: 'admin-1' } as any);

    expect(productsService.update).not.toHaveBeenCalled();
    expect(getSpy).toHaveBeenCalledWith(PRODUCT_ID);
  });

  it('refuses a category edit when the product has no store scope', async () => {
    productModel.findById.mockReturnValue(
      chainQuery({ _id: PRODUCT_ID, storeId: null, vendorEmail: 'owner@imraaah.com' }),
    );

    await expect(
      service.update(PRODUCT_ID, { category: CATEGORY_ID }, { id: 'admin-1' } as any),
    ).rejects.toMatchObject({
      errorCode: AppErrorCode.VALIDATION_INVALID_VALUE,
      errorParams: { field: 'category' },
    });
    expect(productsService.update).not.toHaveBeenCalled();
  });

  it('propagates domain errors unchanged and never writes the product directly', async () => {
    productModel.findById.mockReturnValue(
      chainQuery({ _id: PRODUCT_ID, storeId: STORE_ID, vendorEmail: 'owner@imraaah.com' }),
    );
    storeModel.findById.mockReturnValue(chainQuery(storeDoc()));
    productsService.update.mockRejectedValue(
      new AppException(AppErrorCode.PRODUCT_ARCHIVED, { id: PRODUCT_ID }),
    );

    await expect(
      service.update(PRODUCT_ID, { price: 900 }, { id: 'admin-1' } as any),
    ).rejects.toMatchObject({ errorCode: AppErrorCode.PRODUCT_ARCHIVED });
    expect(productModel.updateOne).not.toHaveBeenCalled();
    expect(productModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('delegates disable and enable to archive/restore with the owner identity', async () => {
    productModel.findById.mockReturnValue(
      chainQuery({ _id: PRODUCT_ID, storeId: STORE_ID, vendorEmail: 'owner@imraaah.com' }),
    );
    storeModel.findById.mockReturnValue(chainQuery(storeDoc()));
    productsService.archive.mockResolvedValue({});
    productsService.restore.mockResolvedValue({});
    jest.spyOn(service, 'get').mockResolvedValue({ product: {} } as any);

    await service.archive(PRODUCT_ID, { id: 'admin-1' } as any);
    await service.restore(PRODUCT_ID, { id: 'admin-1' } as any);

    expect(productsService.archive).toHaveBeenCalledWith(
      PRODUCT_ID,
      'owner@imraaah.com',
      SELLER_ID,
    );
    expect(productsService.restore).toHaveBeenCalledWith(
      PRODUCT_ID,
      'owner@imraaah.com',
      SELLER_ID,
    );
    expect(productModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(productModel.updateOne).not.toHaveBeenCalled();
  });
});
