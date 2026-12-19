require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const { validateStorefrontConfig } = require('../dist/modules/storefront/storefront-config.validator');

/**
 * Storefront homepage builder — read-only verifier.
 *
 * Gated:
 *  - the unique `{ storeId: 1 }` index exists on `storefrontconfigs`;
 *  - every config row's storeId resolves to an existing store;
 *  - mode/revision fields are sane and consistent with the stored snapshots;
 *  - every draft/published/previousPublished payload still passes the structural validator;
 *  - rows contain only expected fields.
 *
 * Requires `npm run build` first (the validator comes from the compiled backend).
 * Run: node scripts/verify-storefront-config.js
 */

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

const COLLECTION = 'storefrontconfigs';
const EXPECTED_FIELDS = new Set([
  '_id',
  'storeId',
  'mode',
  'draft',
  'published',
  'previousPublished',
  'draftRevision',
  'publishedRevision',
  'draftUpdatedAt',
  'draftUpdatedBy',
  'publishedAt',
  'publishedBy',
  'createdAt',
  'updatedAt',
  '__v',
]);

const violations = [];
function report(rule, detail) {
  violations.push({ rule, detail });
  console.log(`  FAIL  [${rule}] ${detail}`);
}
function ok(rule, msg) {
  console.log(`  ok    [${rule}] ${msg}`);
}

function validateSnapshot(row, field) {
  const value = row[field];
  if (value === null || value === undefined) return;
  try {
    validateStorefrontConfig(value);
  } catch (err) {
    const params = err?.errorParams || {};
    report(
      'schema',
      `row ${row._id} (store ${row.storeId}) ${field} is invalid: ${params.path || ''} ${params.reason || err?.message || 'invalid'}`.trim(),
    );
  }
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;
  const stores = db.collection('stores');

  console.log('[VERIFY STOREFRONT CONFIG] Connected. Read-only.\n');

  const existingCollections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((entry) => entry.name),
  );
  if (!existingCollections.has(COLLECTION)) {
    report('index-unique', `collection ${COLLECTION} does not exist (run migrate-storefront-config-indexes.js --apply)`);
    console.log('\n[VERIFY STOREFRONT CONFIG] 1 violation(s).');
    process.exitCode = 1;
    return;
  }

  const configs = db.collection(COLLECTION);
  const indexes = await configs.indexes();
  const uniqueStoreIndex = indexes.find((index) => {
    const key = index.key || {};
    return (
      key.storeId === 1 &&
      Object.keys(key).length === 1 &&
      index.unique === true
    );
  });
  if (uniqueStoreIndex) ok('index-unique', 'unique {storeId} index present');
  else report('index-unique', 'missing unique {storeId:1} index on storefrontconfigs');

  const rows = await configs.find({}).toArray();
  console.log(`  rows: ${rows.length}\n`);

  const storeIds = [...new Set(rows.map((row) => String(row.storeId ?? '')))];
  const validStoreObjects = storeIds
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
  const storeDocs = await stores
    .find({ _id: { $in: validStoreObjects } }, { projection: { _id: 1 } })
    .toArray();
  const existingStores = new Set(storeDocs.map((doc) => String(doc._id)));

  for (const row of rows) {
    const storeId = String(row.storeId ?? '');
    if (!mongoose.Types.ObjectId.isValid(storeId)) {
      report('store-id', `row ${row._id} has invalid storeId ${JSON.stringify(row.storeId)}`);
    } else if (!existingStores.has(storeId)) {
      report('store-id', `row ${row._id} references missing store ${storeId}`);
    }

    for (const field of Object.keys(row)) {
      if (!EXPECTED_FIELDS.has(field)) {
        report('fields', `row ${row._id} has unexpected field "${field}"`);
      }
    }

    if (row.mode !== 'default' && row.mode !== 'custom') {
      report('mode', `row ${row._id} has invalid mode ${JSON.stringify(row.mode)}`);
    }

    const draftRevision = row.draftRevision;
    const publishedRevision = row.publishedRevision;
    if (!Number.isInteger(draftRevision) || draftRevision < 0) {
      report('revision', `row ${row._id} draftRevision is invalid (${JSON.stringify(draftRevision)})`);
    }
    if (publishedRevision !== null && publishedRevision !== undefined) {
      if (!Number.isInteger(publishedRevision) || publishedRevision < 0) {
        report('revision', `row ${row._id} publishedRevision is invalid (${JSON.stringify(publishedRevision)})`);
      } else if (Number.isInteger(draftRevision) && publishedRevision > draftRevision) {
        report(
          'revision',
          `row ${row._id} publishedRevision ${publishedRevision} is greater than draftRevision ${draftRevision}`,
        );
      }
    }

    if (row.draft === null || row.draft === undefined) {
      if (Number.isInteger(draftRevision) && draftRevision > 0) {
        report('revision', `row ${row._id} has draftRevision ${draftRevision} but no draft payload`);
      }
    } else if (draftRevision === 0) {
      report('revision', `row ${row._id} has a draft payload but draftRevision is 0`);
    }

    if (row.published === null || row.published === undefined) {
      if (publishedRevision !== null && publishedRevision !== undefined) {
        report('revision', `row ${row._id} has publishedRevision but no published payload`);
      }
    } else if (publishedRevision === null || publishedRevision === undefined) {
      report('revision', `row ${row._id} has a published payload but no publishedRevision`);
    }

    validateSnapshot(row, 'draft');
    validateSnapshot(row, 'published');
    validateSnapshot(row, 'previousPublished');
  }

  ok('store-id', `${storeIds.length} store reference(s) checked`);
  ok('schema', 'all stored snapshots validated');

  console.log('');
  if (violations.length > 0) {
    console.log(`[VERIFY STOREFRONT CONFIG] ${violations.length} violation(s).`);
    process.exitCode = 1;
  } else {
    console.log('[VERIFY STOREFRONT CONFIG] OK');
  }
}

main()
  .catch((err) => {
    console.error('[VERIFY STOREFRONT CONFIG] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => undefined);
  });
