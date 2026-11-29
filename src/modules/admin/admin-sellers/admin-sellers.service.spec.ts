import { Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AdminSellersService } from './admin-sellers.service';
import { AdminSellerQueryDto } from './dto/admin-seller-query.dto';
import { UpdateAdminSellerStatusDto } from './dto/update-admin-seller-status.dto';
import { StoreAdminStatus, StoreOwnerStatus } from '../../stores/schemas/store-status.enum';

const SELLER_ID = '607f1f77bcf86cd799439012';
const STORE_ID = '507f1f77bcf86cd799439011';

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

function userDoc(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-01-01T10:00:00.000Z');
  return {
    _id: SELLER_ID,
    fullName: 'Walid Seller',
    email: 'seller@imraaah.com',
    phoneNumber: '0550000000',
    role: 'VENDOR',
    isActive: true,
    profileImage: null,
    address: { city: 'Alger' },
    createdAt: now,
    updatedAt: now,
    lastLogin: null,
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
    vendorEmail: 'seller@imraaah.com',
    ownerStatus: StoreOwnerStatus.ENABLED,
    adminStatus: StoreAdminStatus.ACTIVE,
    wilaya: 'Alger',
    commune: 'Alger Centre',
    createdAt: new Date('2025-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('AdminSellersService', () => {
  let userModel: any;
  let storeModel: any;
  let storeMemberModel: any;
  let authService: any;
  let service: AdminSellersService;

  beforeEach(() => {
    userModel = {
      find: jest.fn(),
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
      countDocuments: jest.fn(),
    };
    storeModel = { find: jest.fn(), findOne: jest.fn() };
    storeMemberModel = { find: jest.fn() };
    authService = { forgotPassword: jest.fn(async () => ({ message: 'ok' })) };
    service = new AdminSellersService(
      userModel,
      storeModel,
      storeMemberModel,
      authService,
    );
  });

  function wireList(users: unknown[], stores: unknown[] = []) {
    userModel.find.mockReturnValue(chain(users));
    userModel.countDocuments.mockReturnValue(chain(users.length));
    storeModel.find.mockReturnValue(chain(stores));
  }

  it('scopes the list to VENDOR and reads only safe user fields', async () => {
    wireList([userDoc()], [storeDoc()]);

    const result = await service.list({} as any);

    const filter = userModel.find.mock.calls[0][0];
    expect(filter).toEqual({ role: 'VENDOR' });
    const projection = userModel.find.mock.calls[0][1] ?? userModel.find.mock.results[0].value.select.mock.calls[0][0];
    expect(projection).not.toMatch(/refreshToken|tokenVersion|password|savedProductIds/);

    const item = result.items[0] as any;
    expect(item.role).toBe('VENDOR');
    expect(item.store?.storeName).toBe('Atelier');
    expect(item.refreshToken).toBeUndefined();
    expect(item.tokenVersion).toBeUndefined();
    expect(item.password).toBeUndefined();
  });

  it('filters status without excluding legacy rows that lack isActive', async () => {
    wireList([]);
    await service.list({ status: 'active' } as any);
    expect(userModel.find.mock.calls[0][0].isActive).toEqual({ $ne: false });

    wireList([]);
    await service.list({ status: 'disabled' } as any);
    expect(userModel.find.mock.calls[1][0].isActive).toBe(false);
  });

  it('escapes the search term and adds an exact id branch for a valid ObjectId', async () => {
    wireList([]);
    await service.list({ search: 'C++ (main)' } as any);
    const searchFilter = userModel.find.mock.calls[0][0].$and[0].$or;
    expect(searchFilter[0].fullName.test('C++ (main)')).toBe(true);
    expect(searchFilter[0].fullName.test('C main')).toBe(false);
    expect(searchFilter.some((clause: any) => clause._id)).toBe(false);

    wireList([]);
    await service.list({ search: SELLER_ID } as any);
    const idFilter = userModel.find.mock.calls[1][0].$and[0].$or;
    expect(idFilter.some((clause: any) => clause._id instanceof Types.ObjectId)).toBe(true);
  });

  it('composes hasStore yes/no from one owner-reference query', async () => {
    userModel.find.mockReturnValue(chain([userDoc()]));
    userModel.countDocuments.mockReturnValue(chain(1));
    storeModel.find.mockReturnValue(chain([storeDoc()]));

    await service.list({ hasStore: 'yes' } as any);
    const yesFilter = userModel.find.mock.calls[0][0].$and[0];
    expect(yesFilter.$or.some((clause: any) => clause._id?.$in)).toBe(true);
    expect(yesFilter.$or.some((clause: any) => clause.email?.$in)).toBe(true);

    await service.list({ hasStore: 'no' } as any);
    expect(userModel.find.mock.calls[1][0].$and[0]).toHaveProperty('$nor');
  });

  it('parses date-only bounds to UTC day edges and rejects an inverted range', async () => {
    wireList([]);
    await service.list({ createdFrom: '2026-01-01', createdTo: '2026-01-31' } as any);
    const range = userModel.find.mock.calls[0][0].createdAt;
    expect(range.$gte.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(range.$lte.toISOString()).toBe('2026-01-31T23:59:59.999Z');

    await expect(
      service.list({ createdFrom: '2026-02-01', createdTo: '2026-01-01' } as any),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_INVALID_VALUE' });
    await expect(
      service.list({ createdFrom: 'not-a-date' } as any),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_INVALID_VALUE' });
  });

  it('enriches a page with the owned store via ObjectId/string vendorId and email fallback', async () => {
    const secondId = '607f1f77bcf86cd799439099';
    wireList(
      [
        userDoc(),
        userDoc({ _id: secondId, email: 'legacy@imraaah.com' }),
        userDoc({ _id: '607f1f77bcf86cd799439098', email: 'none@imraaah.com' }),
      ],
      [
        storeDoc(),
        storeDoc({ _id: '507f1f77bcf86cd799439013', vendorId: secondId, vendorEmail: 'legacy@imraaah.com' }),
      ],
    );

    const result = await service.list({} as any);

    const storeFilter = storeModel.find.mock.calls[0][0];
    expect(storeFilter.$or.some((clause: any) => clause.vendorId?.$in?.map(String).includes(SELLER_ID))).toBe(true);
    expect(storeFilter.$or.some((clause: any) => clause.vendorEmail?.$in?.includes('legacy@imraaah.com'))).toBe(true);
    expect(result.items[0].store?.id).toBe(STORE_ID);
    expect(result.items[1].store?.id).toBe('507f1f77bcf86cd799439013');
    expect(result.items[2].store).toBeNull();
  });

  it('returns safe detail with the single owned store and non-owner active memberships', async () => {
    userModel.findOne.mockReturnValue(chain(userDoc()));
    storeModel.findOne.mockReturnValue(chain(storeDoc()));
    storeMemberModel.find.mockReturnValue(
      chain([
        { _id: 'm1', storeId: STORE_ID, role: 'CASHIER', joinedAt: new Date('2026-01-01') },
      ]),
    );
    storeModel.find.mockReturnValue(chain([{ _id: STORE_ID, storeName: 'Atelier', storeSlug: 'atelier' }]));

    const result = await service.get(SELLER_ID);

    expect(userModel.findOne).toHaveBeenCalledWith({ _id: SELLER_ID, role: 'VENDOR' });
    expect(result.seller.id).toBe(SELLER_ID);
    expect((result.seller as any).refreshToken).toBeUndefined();
    expect((result.seller as any).tokenVersion).toBeUndefined();
    expect(result.store?.storeName).toBe('Atelier');
    expect(result.store?.isAvailable).toBe(true);
    expect(result.memberships).toHaveLength(1);
    expect(result.memberships[0].role).toBe('CASHIER');

    const memberFilter = storeMemberModel.find.mock.calls[0][0];
    expect(memberFilter.status).toBe('active');
    expect(memberFilter.role).toEqual({ $ne: 'OWNER' });
  });

  it('refuses a customer or missing id on detail with USER_NOT_FOUND', async () => {
    userModel.findOne.mockReturnValue(chain(null));
    await expect(service.get(SELLER_ID)).rejects.toMatchObject({ errorCode: 'USER_NOT_FOUND' });
  });

  it('disables by writing only user session fields and bumping tokenVersion', async () => {
    userModel.findOneAndUpdate.mockReturnValue(chain(userDoc({ isActive: false })));

    const result = await service.setStatus(SELLER_ID, false, 'admin-1');

    const [filter, update, options] = userModel.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({
      _id: SELLER_ID,
      role: 'VENDOR',
      isActive: { $ne: false },
    });
    expect(update).toEqual({
      $set: { isActive: false, refreshToken: null, refreshTokenExpiresAt: null },
      $inc: { tokenVersion: 1 },
    });
    expect(options).toEqual({ new: true });
    expect(Object.keys(update.$set).sort()).toEqual([
      'isActive',
      'refreshToken',
      'refreshTokenExpiresAt',
    ]);
    expect(result.seller.isActive).toBe(false);
  });

  it('reactivates by setting only isActive (no tokenVersion bump)', async () => {
    userModel.findOneAndUpdate.mockReturnValue(chain(userDoc({ isActive: true })));

    await service.setStatus(SELLER_ID, true, 'admin-1');

    const [filter, update] = userModel.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: SELLER_ID, role: 'VENDOR', isActive: false });
    expect(update).toEqual({ $set: { isActive: true } });
    expect(update.$inc).toBeUndefined();
  });

  it('is idempotent when the account is already in the requested state', async () => {
    userModel.findOneAndUpdate.mockReturnValue(chain(null));
    userModel.findOne.mockReturnValue(chain(userDoc({ isActive: false })));

    const result = await service.setStatus(SELLER_ID, false, 'admin-1');

    expect(result.seller.isActive).toBe(false);
    expect(userModel.findOne).toHaveBeenCalledWith({ _id: SELLER_ID, role: 'VENDOR' });
  });

  it('refuses a non-seller status change with USER_NOT_FOUND', async () => {
    userModel.findOneAndUpdate.mockReturnValue(chain(null));
    userModel.findOne.mockReturnValue(chain(null));

    await expect(
      service.setStatus(SELLER_ID, false, 'admin-1'),
    ).rejects.toMatchObject({ errorCode: 'USER_NOT_FOUND' });
  });

  it('sends recovery through the existing forgot-password flow for the seller email', async () => {
    userModel.findOne.mockReturnValue(chain(userDoc()));

    const result = await service.sendRecoveryEmail(SELLER_ID, 'admin-1');

    expect(authService.forgotPassword).toHaveBeenCalledTimes(1);
    expect(authService.forgotPassword).toHaveBeenCalledWith({
      email: 'seller@imraaah.com',
    });
    expect(result.message).toMatch(/deliverable/i);
  });

  it('refuses recovery for a non-seller without calling the email flow', async () => {
    userModel.findOne.mockReturnValue(chain(null));

    await expect(
      service.sendRecoveryEmail(SELLER_ID, 'admin-1'),
    ).rejects.toMatchObject({ errorCode: 'USER_NOT_FOUND' });
    expect(authService.forgotPassword).not.toHaveBeenCalled();
  });

  it('validates the query and status DTOs', async () => {
    const badQuery = plainToInstance(AdminSellerQueryDto, {
      status: 'paused',
      hasStore: 'maybe',
      sort: 'email',
      limit: 1000,
    });
    const queryErrors = await validate(badQuery);
    expect(queryErrors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['status', 'hasStore', 'sort', 'limit']),
    );

    const badStatus = plainToInstance(UpdateAdminSellerStatusDto, { isActive: 'yes' });
    expect((await validate(badStatus)).some((error) => error.property === 'isActive')).toBe(true);
  });
});
