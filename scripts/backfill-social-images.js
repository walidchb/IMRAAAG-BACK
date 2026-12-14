require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const sharp = require('sharp');
const {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
} = require('@aws-sdk/client-s3');

/**
 * Backfills the social-preview JPEG derivatives for existing product images and store
 * covers. New uploads produce these automatically; this script is the one-time migration.
 *
 * Dry-run by default; `--apply` writes `<base>-social.jpg` next to each WebP. Idempotent:
 * existing derivatives are skipped (HEAD). Failures are logged and do not stop the run.
 *
 * Run: node scripts/backfill-social-images.js [--apply]
 */

const APPLY = process.argv.includes('--apply');
const MONGO_URI = process.env.MONGODB_URI;
const PUBLIC = (process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');
if (!MONGO_URI || !PUBLIC) {
  console.error('MONGODB_URI and R2_PUBLIC_URL are required');
  process.exit(1);
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT || '',
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
  forcePathStyle: true,
});
const BUCKET = process.env.R2_BUCKET || 'imraaah';
const BG = '#F9F7F2';

async function exists(key) {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function processImage(publicUrl, fit) {
  if (!publicUrl.startsWith(`${PUBLIC}/`)) return null;
  const key = publicUrl.slice(PUBLIC.length + 1);
  if (!key.endsWith('.webp')) return null;
  const socialKey = key.replace(/\.webp$/, '-social.jpg');

  if (await exists(socialKey)) {
    console.log(`  skip ${socialKey} (exists)`);
    return null;
  }
  if (!APPLY) {
    console.log(`  would write ${socialKey}`);
    return null;
  }

  try {
    const res = await fetch(publicUrl);
    if (!res.ok) throw new Error(`fetch ${res.status}`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const jpg = await sharp(buffer)
      .resize(1200, 630, { fit, background: BG })
      .flatten({ background: BG })
      .jpeg({ quality: 82 })
      .toBuffer();
    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: socialKey,
        Body: jpg,
        ContentType: 'image/jpeg',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    console.log(`  wrote ${socialKey}`);
    return socialKey;
  } catch (error) {
    console.log(`  FAIL ${socialKey}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;

  const products = await db
    .collection('products')
    .find(
      { image: /\/products\/.+\.webp$/ },
      { projection: { image: 1 } },
    )
    .toArray();
  console.log(`[BACKFILL SOCIAL IMAGES] ${products.length} product(s). apply=${APPLY}`);
  for (const product of products) {
    await processImage(String(product.image), 'contain');
  }

  const stores = await db
    .collection('stores')
    .find(
      { coverImage: /\/stores\/covers\/.+\.webp$/ },
      { projection: { coverImage: 1 } },
    )
    .toArray();
  console.log(`[BACKFILL SOCIAL IMAGES] ${stores.length} cover(s). apply=${APPLY}`);
  for (const store of stores) {
    await processImage(String(store.coverImage), 'cover');
  }

  console.log('\nDone.');
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
