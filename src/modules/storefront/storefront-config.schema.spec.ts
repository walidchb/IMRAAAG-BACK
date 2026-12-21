import { StorefrontConfigSchema } from './schemas/storefront-config.schema';

/**
 * Guards against the Mongoose 9 + @nestjs/mongoose quirk where `@Prop({ type: Types.ObjectId })`
 * can compile to a `Mixed` path, which silently disables ObjectId casting on queries.
 */
describe('StorefrontConfig schema', () => {
  it('compiles storeId to a real ObjectId path', () => {
    const path: any = StorefrontConfigSchema.path('storeId');
    expect(path).toBeDefined();
    expect(path.instance).toBe('ObjectId');
  });

  it('declares a unique storeId index', () => {
    const indexes: any[] = StorefrontConfigSchema.indexes();
    const uniqueStoreIndex = indexes.find(
      ([key, options]) =>
        key.storeId === 1 && Object.keys(key).length === 1 && options?.unique === true,
    );
    expect(uniqueStoreIndex).toBeDefined();
  });

  it('defaults mode to default and revisions to 0/null', () => {
    const modePath: any = StorefrontConfigSchema.path('mode');
    const draftRevisionPath: any = StorefrontConfigSchema.path('draftRevision');
    const publishedRevisionPath: any = StorefrontConfigSchema.path('publishedRevision');
    expect(modePath.options.default).toBe('default');
    expect(draftRevisionPath.options.default).toBe(0);
    expect(publishedRevisionPath.options.default).toBeNull();
  });
});
