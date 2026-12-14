/**
 * Pure URL derivation for the SEO image derivatives produced by `UploadService`.
 *
 * The display images stay WebP (small and fast); social crawlers and search engines need
 * JPEG/PNG, so uploads also write `-social.jpg` / `-favicon.png` siblings. These helpers map
 * an existing stored URL to its derivative without a database lookup, so metadata can fall
 * back safely when a derivative does not exist (an external URL, a legacy asset, a failed
 * derivative write).
 *
 * Kept dependency-free so it is unit-testable and reusable by scripts.
 */

function stripQuery(url: string): string {
  return url.split('#')[0].split('?')[0];
}

function sameOrigin(url: string, publicUrl: string | null | undefined): boolean {
  const origin = (publicUrl || process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');
  if (origin) return url.startsWith(`${origin}/`);
  // No configured origin: relative keys are ours; an absolute URL cannot be proven ours.
  return !/^https?:\/\//i.test(url);
}

/**
 * Rewrites `url` to the derivative when it lives under `marker` with a `.webp` extension.
 * Returns `null` when the URL is not one of our WebP uploads (external, PNG, missing).
 */
function derive(
  url: string | null | undefined,
  marker: string,
  suffix: string,
  extension: 'jpg' | 'png',
  publicUrl?: string | null,
): string | null {
  if (typeof url !== 'string' || !url) return null;
  const clean = stripQuery(url);
  if (!clean.endsWith('.webp')) return null;
  if (!clean.includes(marker)) return null;
  if (!sameOrigin(clean, publicUrl)) return null;
  return `${clean.slice(0, -'.webp'.length)}-${suffix}.${extension}`;
}

/** Square PNG favicon derived from a store logo (`<base>-favicon.png`). */
export function deriveStoreFaviconUrl(
  storeLogo: string | null | undefined,
  publicUrl?: string | null,
): string | null {
  return derive(storeLogo, '/stores/logos/', 'favicon', 'png', publicUrl);
}

/** 1200×630 JPEG preview derived from a product image (`<base>-social.jpg`). */
export function deriveProductSocialUrl(
  image: string | null | undefined,
  publicUrl?: string | null,
): string | null {
  return derive(image, '/products/', 'social', 'jpg', publicUrl);
}

/** 1200×630 JPEG preview derived from a store cover (`<base>-social.jpg`). */
export function deriveStoreCoverSocialUrl(
  cover: string | null | undefined,
  publicUrl?: string | null,
): string | null {
  return derive(cover, '/stores/covers/', 'social', 'jpg', publicUrl);
}
