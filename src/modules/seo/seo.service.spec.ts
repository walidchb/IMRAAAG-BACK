import { Types } from 'mongoose';
import { SeoService } from './seo.service';

function chain(rows: unknown[]) {
  const builder: any = {
    select: jest.fn(() => builder),
    sort: jest.fn(() => builder),
    limit: jest.fn(() => builder),
    lean: jest.fn(() => builder),
    exec: jest.fn(() => Promise.resolve(rows)),
  };
  return builder;
}

describe('SeoService', () => {
  const storeId = new Types.ObjectId();
  const storesService = {
    findAvailableStoreIds: jest.fn(async () => [storeId]),
  } as any;

  it('lists only published, non-archived products from available stores', async () => {
    const id = new Types.ObjectId();
    const find = jest.fn(() => chain([
      { _id: id, slug: 'robe', updatedAt: new Date('2026-01-01T00:00:00Z'), createdAt: new Date('2025-01-01T00:00:00Z') },
      { _id: new Types.ObjectId(), slug: 'extra', updatedAt: new Date(), createdAt: new Date() },
    ]));
    const productModel = {
      find,
      countDocuments: jest.fn(() => ({ exec: async () => 42 })),
    } as any;
    const service = new SeoService(productModel, {} as any, storesService);

    const page = await service.listProducts(undefined, 1);

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        published: true,
        isArchived: { $ne: true },
        storeId: { $in: [storeId] },
      }),
    );
    expect(page.items).toEqual([
      { id: String(id), slug: 'robe', updatedAt: '2026-01-01T00:00:00.000Z' },
    ]);
    expect(page.hasMore).toBe(true);
    expect(page.total).toBe(42);
    expect(page.nextCursor).toEqual({
      createdAt: '2025-01-01T00:00:00.000Z',
      _id: String(id),
    });
  });

  it('lists only available stores and projects public fields', async () => {
    const id = new Types.ObjectId();
    const find = jest.fn(() => chain([
      {
        _id: id,
        storeSlug: 'zainab',
        subdomain: 'zainab',
        updatedAt: new Date('2026-02-02T00:00:00Z'),
        createdAt: new Date('2025-02-02T00:00:00Z'),
      },
    ]));
    const storeModel = {
      find,
      countDocuments: jest.fn(() => ({ exec: async () => 1 })),
    } as any;
    const service = new SeoService({} as any, storeModel, storesService);

    const page = await service.listStores(undefined, 10);

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'Active',
        ownerStatus: { $ne: 'Disabled' },
        adminStatus: { $ne: 'Suspended' },
      }),
    );
    expect(page.items).toEqual([
      {
        id: String(id),
        storeSlug: 'zainab',
        subdomain: 'zainab',
        updatedAt: '2026-02-02T00:00:00.000Z',
      },
    ]);
    expect(page.hasMore).toBe(false);
  });
});
