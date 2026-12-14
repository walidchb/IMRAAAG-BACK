require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const sharp = require('sharp');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

/**
 * Backfills `storeLogoIcon` for stores whose logo predates the favicon derivative.
 *
 * Dry-run by default. `--apply` downloads the existing WebP logo, writes a 512×512
 * `-favicon.png` sibling to the same R2 folder, and stores its URL. Idempotent: stores that
 * already carry an icon are skipped, and failures are logged without stopping the run.
 *
 * Run: node scripts/backfill-store-logo-icons.js [--apply]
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

async function main() {
  await mongoose.connect(MONGO_URI);
  const stores = mongoose.connection.db.collection('stores');
  const filter = {
    storeLogo: /\/stores\/logos\/.+\.webp$/,
    $or: [
      { storeLogoIcon: { $exists: false } },
      { storeLogoIcon: null },
      { storeLogoIcon: '' },
    ],
  };
  const rows = await stores.find(filter, { projection: { storeLogo: 1 } }).toArray();
  console.log(`[BACKFILL STORE LOGO ICONS] ${rows.length} store(s) need an icon. apply=${APPLY}`);

  let written = 0;
  let failed = 0;
  for (const store of rows) {
    const logo = String(store.storeLogo);
    if (!logo.startsWith(`${PUBLIC}/`)) {
      console.log(`  skip ${store._id}: logo is not on the R2 public origin`);
      continue;
    }
    const key = logo.slice(PUBLIC.length + 1);
    const iconKey = key.replace(/\.webp$/, '-favicon.png');
    const iconUrl = `${PUBLIC}/${iconKey}`;

    if (!APPLY) {
      console.log(`  would write ${iconKey}`);
      continue;
    }

    try {
      const res = await fetch(logo);
      if (!res.ok) throw new Error(`logo fetch ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      const png = await sharp(buffer)
        .resize(512, 512, { fit: 'contain', background: BG })
        .png()
        .toBuffer();
      await s3.send(
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: iconKey,
          Body: png,
          ContentType: 'image/png',
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
      await stores.updateOne({ _id: store._id }, { $set: { storeLogoIcon: iconUrl } });
      written += 1;
      console.log(`  wrote ${iconKey}`);
    } catch (error) {
      failed += 1;
      console.log(`  FAIL ${store._id}: ${error instanceof Error ? error.message : error}`);
    }
  }

  console.log(`\nDone. written=${written} failed=${failed}`);
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
