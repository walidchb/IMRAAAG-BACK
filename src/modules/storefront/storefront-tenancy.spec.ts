import { Types } from 'mongoose';
import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { StorefrontService } from './storefront.service';
import { createDefaultStorefrontConfig } from './storefront.constants';

const storeA = new Types.ObjectId();
const storeB = new Types.ObjectId();
const FOREIGN_PRODUCT = 'cccccccccccccccccccccccc';
const FOREIGN_CATEGORY = 'dddddddddddddddddddddddd';
const SECTION_ID = '11111111-1111-4111-8111-111111111111';

const query = (result: unknown) => {
  const q: any = {};
  for (const m of ['sort', 'skip', 'limit', 'select', 'lean', 'populate']) {
    q[m] = jest.fn().mockReturnValue(q);
  }
  q.exec = jest.fn().mockResolvedValue(result);
  return q;
};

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
    findOne: jest.fn().mockImplementation(async (id: string) => ({
      _id: new Types.ObjectId(id),
    })),
  };
  const service = new StorefrontService(
    configModel,
    productModel,
    categoryModel,
    boxModel,
    storesService,
  );
  return { service, configModel, productModel, categoryModel, storesService };
}

describe('StorefrontService tenancy isolation', () => {
  it('scopes draft saves, reads and mode writes by the session store id only', async () => {
    const { service, configModel } = build();
    configModel.findOne.mockReturnValue(query({ storeId: storeA, draftRevision: 0 }));
    configModel.findOneAndUpdate.mockReturnValue(
      query({ storeId: storeA, draftRevision: 1, mode: 'default' }),
    );

    await service.saveDraft(storeA, 'actor', createDefaultStorefrontConfig(), 0);
    expect(configModel.findOne.mock.calls[0][0]).toEqual({ storeId: storeA });
    expect(configModel.findOneAndUpdate.mock.calls[0][0]).toEqual({
      storeId: storeA,
      draftRevision: 0,
    });

    configModel.findOne.mockReturnValue(query({ storeId: storeA, draftRevision: 1 }));
    await service.setMode(storeB, 'default');
    expect(configModel.findOne.mock.calls[1][0]).toEqual({ storeId: storeB });
    expect(configModel.findOneAndUpdate.mock.calls[1][0]).toEqual({ storeId: storeB });
  });

  it('rejects a product owned by another store on draft save', async () => {
    const { service, configModel, productModel } = build();
    configModel.findOne.mockReturnValue(query({ storeId: storeA, draftRevision: 0 }));
    // The store-scoped query returns nothing: the id belongs to storeB (or does not exist).
    productModel.find.mockReturnValue(query([]));

    const config = {
      ...createDefaultStorefrontConfig(),
      sections: [
        {
          id: SECTION_ID,
          type: 'productCollection',
          enabled: true,
          title: 'Manual',
          source: { kind: 'manual', productIds: [FOREIGN_PRODUCT] },
          limit: 8,
        },
      ],
    };

    await expect(
      service.saveDraft(storeA, 'actor', config, 0),
    ).rejects.toMatchObject({
      errorCode: AppErrorCode.STOREFRONT_CONFIG_INVALID,
      errorParams: {
        path: 'sections[0].source.productIds[0]',
        reason: 'product_not_in_store',
      },
    });
    expect(productModel.find).toHaveBeenCalledWith({
      _id: { $in: [new Types.ObjectId(FOREIGN_PRODUCT)] },
      storeId: storeA,
    });
    expect(configModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects a category owned by another store on draft save', async () => {
    const { service, configModel, categoryModel } = build();
    configModel.findOne.mockReturnValue(query({ storeId: storeA, draftRevision: 0 }));
    categoryModel.find.mockReturnValue(query([]));

    const config = {
      ...createDefaultStorefrontConfig(),
      sections: [
        {
          id: SECTION_ID,
          type: 'categories',
          enabled: true,
          title: 'Cats',
          categoryIds: [FOREIGN_CATEGORY],
          displayStyle: 'cards',
          columns: 4,
          showImages: true,
        },
      ],
    };

    await expect(
      service.saveDraft(storeA, 'actor', config, 0),
    ).rejects.toMatchObject({
      errorCode: AppErrorCode.STOREFRONT_CONFIG_INVALID,
      errorParams: {
        path: 'sections[0].categoryIds[0]',
        reason: 'category_not_in_store',
      },
    });
    expect(categoryModel.find).toHaveBeenCalledWith({
      _id: { $in: [new Types.ObjectId(FOREIGN_CATEGORY)] },
      storeId: storeA,
      isDeleted: false,
    });
  });

  it('public read resolves store availability and only reads the requested store row', async () => {
    const { service, configModel, storesService } = build();
    configModel.findOne.mockReturnValue(query(null));

    const result = await service.getPublic(storeB.toHexString());

    expect(storesService.findOne).toHaveBeenCalledWith(storeB.toHexString());
    expect(configModel.findOne).toHaveBeenCalledWith({ storeId: storeB });
    expect(result.storeId).toBe(storeB.toHexString());

    configModel.findOne.mockClear();
    configModel.findOne.mockReturnValue(query(null));
    await service.getPublic(storeA.toHexString());
    expect(configModel.findOne).toHaveBeenCalledWith({ storeId: storeA });
  });

  it('public read propagates STORE_NOT_FOUND without reading config rows', async () => {
    const { service, configModel, storesService } = build();
    storesService.findOne.mockRejectedValue(
      new AppException(AppErrorCode.STORE_NOT_FOUND),
    );
    await expect(service.getPublic(storeA.toHexString())).rejects.toMatchObject({
      errorCode: AppErrorCode.STORE_NOT_FOUND,
    });
    expect(configModel.findOne).not.toHaveBeenCalled();
  });
});
