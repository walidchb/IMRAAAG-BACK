require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');

/**
 * Storefront homepage builder — index migration.
 *
 * `storefrontconfigs` has exactly one unique index: `{ storeId: 1 }`. No data backfill is
 * needed (absence of a row means `default` mode). Dry-run by default; `--apply` creates the
 * collection and the index without touching any record.
 *
 * Run: node scripts/migrate-storefront-config-indexes.js [--apply]
 */

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

const APPLY = process.argv.includes('--apply');
const COLLECTION = 'storefrontconfigs';
const TARGET_KEY = { storeId: 1 };
const TARGET_OPTIONS = { unique: true, name: 'storefront_config_store_unique' };

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;
  const collection = db.collection(COLLECTION);

  console.log(`[MIGRATE STOREFRONT CONFIG INDEXES] ${APPLY ? 'APPLY' : 'DRY RUN'}\n`);

  const existingCollections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((entry) => entry.name),
  );
  const collectionExists = existingCollections.has(COLLECTION);

  if (!collectionExists) {
    console.log(`  ${COLLECTION} does not exist yet.`);
    if (APPLY) {
      await db.createCollection(COLLECTION);
      console.log(`  created collection ${COLLECTION}`);
    } else {
      console.log('  would create the collection when the index is created');
    }
  }

  const indexes = collectionExists ? await collection.indexes() : [];
  const target = indexes.find(
    (index) => JSON.stringify(index.key) === JSON.stringify(TARGET_KEY),
  );

  if (target) {
    console.log(
      `  target index exists: ${target.name} ${JSON.stringify(target.key)}${target.unique ? ' (unique)' : ' (NOT unique)'}`,
    );
    if (!target.unique) {
      console.error('  the target index exists but is not unique — refusing to continue.');
      await mongoose.disconnect();
      process.exit(1);
    }
  } else {
    console.log(`  target index is missing: ${JSON.stringify(TARGET_KEY)}`);
    if (APPLY) {
      await collection.createIndex(TARGET_KEY, TARGET_OPTIONS);
      console.log(`  created ${TARGET_OPTIONS.name} (unique)`);
    } else {
      console.log(`  would create ${TARGET_OPTIONS.name} (unique)`);
    }
  }

  await mongoose.disconnect();
  console.log('\n[MIGRATE STOREFRONT CONFIG INDEXES] Done.');
}

main().catch(async (error) => {
  console.error('[MIGRATE STOREFRONT CONFIG INDEXES] FAILED');
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
