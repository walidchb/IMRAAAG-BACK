import {
  deriveProductSocialUrl,
  deriveStoreCoverSocialUrl,
  deriveStoreFaviconUrl,
} from './image-derivatives';

describe('image-derivatives', () => {
  const base = 'https://cdn.example.com';

  it('derives a square PNG favicon from an R2 store logo', () => {
    expect(
      deriveStoreFaviconUrl(`${base}/store/s1/stores/logos/abc.webp`, base),
    ).toBe(`${base}/store/s1/stores/logos/abc-favicon.png`);
  });

  it('derives a social JPEG for products and covers', () => {
    expect(deriveProductSocialUrl(`${base}/store/s1/products/abc.webp`, base)).toBe(
      `${base}/store/s1/products/abc-social.jpg`,
    );
    expect(
      deriveStoreCoverSocialUrl(`${base}/store/s1/stores/covers/abc.webp`, base),
    ).toBe(`${base}/store/s1/stores/covers/abc-social.jpg`);
  });

  it('ignores the query string when rewriting', () => {
    expect(deriveProductSocialUrl(`${base}/store/s1/products/a.webp?v=2`, base)).toBe(
      `${base}/store/s1/products/a-social.jpg`,
    );
  });

  it('returns null for external, non-WebP or missing URLs', () => {
    expect(deriveStoreFaviconUrl('https://cdn.other.com/stores/logos/a.webp', base)).toBeNull();
    expect(deriveStoreFaviconUrl(`${base}/store/s1/stores/logos/a.png`, base)).toBeNull();
    expect(deriveStoreFaviconUrl(null, base)).toBeNull();
    expect(deriveStoreCoverSocialUrl('', base)).toBeNull();
  });

  it('returns the derived product URL only for product uploads', () => {
    expect(deriveProductSocialUrl(`${base}/store/s1/stores/covers/a.webp`, base)).toBeNull();
  });
});
