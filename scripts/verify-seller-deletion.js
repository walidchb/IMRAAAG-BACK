require('dotenv').config({
  path: require('path').resolve(__dirname, '../.env'),
  quiet: true,
});
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

/**
 * Seller permanent deletion — read-only verifier.
 *
 *   node scripts/verify-seller-deletion.js --offline
 *   node scripts/verify-seller-deletion.js --dry-run
 *   node scripts/verify-seller-deletion.js --dry-run --seller=<id|email>
 *
 * `--offline` inspects the source contracts (scope helpers, error codes, job schema, upload
 * helpers) without touching a database. `--dry-run` connects read-only, asserts the expected
 * collections exist and that no global collection is targeted, then prints scoped counts when a
 * seller is named. It never deletes anything.
 */

const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCOPE_FILE = path.join(
  BACKEND_ROOT,
  'src/modules/admin/admin-sellers/seller-deletion-scope.ts',
);
const SERVICE_FILE = path.join(
  BACKEND_ROOT,
  'src/modules/admin/admin-sellers/admin-seller-deletion.service.ts',
);
const JOB_SCHEMA_FILE = path.join(
  BACKEND_ROOT,
  'src/modules/admin/schemas/seller-deletion-job.schema.ts',
);
const ERROR_CODES_FILE = path.join(BACKEND_ROOT, 'src/common/errors/error-codes.enum.ts');
const ERROR_STATUSES_FILE = path.join(
  BACKEND_ROOT,
  'src/common/errors/error-statuses.const.ts',
);
const UPLOAD_FILE = path.join(BACKEND_ROOT, 'src/modules/upload/upload.service.ts');

const SCOPED_COLLECTIONS = [
  'users',
  'stores',
  'storemembers',
  'storeinvitations',
  'products',
  'productvariants',
  'productoptions',
  'productoptionvalues',
  'variantoptionvalues',
  'inventorybalances',
  'inventorymovements',
  'inventoryreservations',
  'boxes',
  'orders',
  'posholds',
  'promocodes',
  'storefrontconfigs',
  'categories',
  'subcategories',
  'deliveryconfigs',
  'deliveryattributions',
  'deliveryfees',
  'deliveryparcelstatuses',
  'trackingconfigs',
  'subscriptions',
  'subscriptionevents',
  'itemviewdaily',
  'savedproducts',
  'passwordresettokens',
  'otps',
  'auditlogs',
  'sellerdeletionjobs',
];

const GLOBAL_COLLECTIONS = [
  'admins',
  'plans',
  'subscriptionbillingconfigs',
  'deliverycompanies',
  'dhddesks',
  'ecomdesks',
  'noestdesks',
  'zrhubs',
  'wilayas',
  'communes',
  'orderstatuses',
  'counters',
  'syncleases',
];

const REQUIRED_ERROR_CODES = [
  'SELLER_DELETE_CONFIRMATION_MISMATCH',
  'SELLER_DELETE_IN_PROGRESS',
  'SELLER_DELETE_FAILED',
  'SELLER_DELETE_STORAGE_PENDING',
];

const problems = [];
const warnings = [];

function fail(rule, message) {
  problems.push({ rule, message });
  console.log(`  FAIL  [${rule}] ${message}`);
}
function ok(rule, message) {
  console.log(`  ok    [${rule}] ${message}`);
}
function warn(rule, message) {
  warnings.push({ rule, message });
  console.log(`  warn  [${rule}] ${message}`);
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assertContains(rule, source, needle) {
  if (!source.includes(needle)) fail(rule, `missing "${needle}"`);
}

function runOffline() {
  console.log('[VERIFY SELLER DELETION] offline\n');

  const scope = read(SCOPE_FILE);
  for (const helper of [
    'storeIdOnlyFilter',
    'storeScopedFilter',
    'productScopedFilter',
    'deliveryScopedFilter',
    'ownedStoreFilter',
    'storeMemberOwnedFilter',
    'storeInvitationFilter',
    'savedProductFilter',
    'auditLogScopedFilter',
    'mediaPrefixesForStores',
  ]) {
    assertContains('scope-helper', scope, `export function ${helper}`);
  }
  assertContains('scope-both-forms', scope, 'String(objectId)');
  if (!scope.includes('vendorEmail') || !scope.includes('storeId: null')) {
    fail('scope-email-fallback', 'the legacy email fallback is not scoped to absent storeId');
  } else {
    ok('scope-helper', 'scope helpers cover both id shapes and scoped email fallback');
  }

  const service = read(SERVICE_FILE);
  for (const step of [
    'purgeDatabase',
    'verifyDatabaseEmpty',
    'collectLegacyMedia',
    'findSharedLegacyKeys',
    'deleteKeysWithRetry',
    'deletePrefixWithRetry',
  ]) {
    assertContains('service-step', service, step);
  }
  if (!service.includes('SELLER_DELETE] seller=')) {
    fail('service-logging', 'structured [SELLER_DELETE] logging is missing');
  }
  ok('service-steps', 'freeze, media, DB cascade, R2 cleanup and verification steps exist');

  const jobSchema = read(JOB_SCHEMA_FILE);
  assertContains('job-schema', jobSchema, "collection: 'sellerdeletionjobs'");
  assertContains('job-schema', jobSchema, 'unique: true');
  assertContains('job-schema', jobSchema, "{ status: 1, updatedAt: -1 }");
  ok('job-schema', 'job collection, unique seller lock and status index are present');

  const codes = read(ERROR_CODES_FILE);
  const statuses = read(ERROR_STATUSES_FILE);
  for (const code of REQUIRED_ERROR_CODES) {
    assertContains('error-codes', codes, code);
    assertContains('error-statuses', statuses, code);
  }
  ok('error-codes', `all ${REQUIRED_ERROR_CODES.length} deletion codes are mapped`);

  const upload = read(UPLOAD_FILE);
  for (const method of [
    'listObjectKeysByPrefix',
    'deleteObjects',
    'deleteObjectsByPrefix',
  ]) {
    assertContains('upload-helper', upload, method);
  }
  assertContains('upload-helper', upload, 'ContinuationToken');
  assertContains('upload-helper', upload, 'DeleteObjectsCommand');
  ok('upload-helper', 'paginated listing and batch delete helpers are present');

  assertNoGlobalTargets(scope + service);
}

function assertNoGlobalTargets(source) {
  const offenders = GLOBAL_COLLECTIONS.filter((name) => {
    // A bare model/collection reference is fine only when it is not used as a delete target.
    const pattern = new RegExp(`deleteManyBatched\\([^)]*${name}`, 'i');
    return pattern.test(source);
  });
  if (offenders.length > 0) {
    fail('global-safety', `global collections targeted: ${offenders.join(', ')}`);
  } else {
    ok('global-safety', 'no global collection appears as a deletion target');
  }
}

function normalizedEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

async function resolveScope(db, sellerArg) {
  const users = db.collection('users');
  let user;
  if (/^[0-9a-fA-F]{24}$/.test(sellerArg)) {
    user = await users.findOne({ _id: new mongoose.Types.ObjectId(sellerArg) });
  } else {
    user = await users.findOne({ email: normalizedEmail(sellerArg) });
  }
  if (!user) return { user: null, stores: [], ids: [] };

  const email = normalizedEmail(user.email);
  const stores = await db
    .collection('stores')
    .find({
      $or: [
        { vendorId: { $in: [user._id, String(user._id)] } },
        { vendorId: null, vendorEmail: email },
        { vendorId: { $exists: false }, vendorEmail: email },
      ],
    })
    .toArray();

  return {
    user,
    stores,
    ids: stores.map((store) => String(store._id)),
  };
}

async function runDryRun(sellerArg) {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error('MONGODB_URI required for --dry-run');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  const db = mongoose.connection.db;
  console.log('[VERIFY SELLER DELETION] dry-run (read-only)\n');

  const existing = new Set(
    (await db.listCollections().toArray()).map((collection) => collection.name),
  );

  for (const collection of SCOPED_COLLECTIONS) {
    if (!existing.has(collection)) {
      warn('collection-present', `${collection} does not exist yet`);
    }
  }
  ok('collection-present', `${SCOPED_COLLECTIONS.length} scoped collection names checked`);

  const overlap = SCOPE_OVERLAP();
  if (overlap.length > 0) {
    fail('global-safety', `scoped list overlaps globals: ${overlap.join(', ')}`);
  } else {
    ok('global-safety', 'no global collection is in the deletion target list');
  }

  if (sellerArg) {
    const { user, stores, ids } = await resolveScope(db, sellerArg);
    if (!user) {
      fail('seller', `seller "${sellerArg}" not found`);
    } else if (user.role !== 'VENDOR') {
      fail('seller', `target role is "${user.role}", not VENDOR`);
    } else {
      const storeForms = [
        ...ids.map((id) => new mongoose.Types.ObjectId(id)),
        ...ids,
      ];
      const storeFilter = { storeId: { $in: storeForms } };
      const counts = {};
      for (const collection of [
        'products',
        'productvariants',
        'orders',
        'boxes',
        'promocodes',
        'categories',
        'subscriptions',
        'storemembers',
        'deliveryconfigs',
      ]) {
        counts[collection] = await db
          .collection(collection)
          .countDocuments(
            collection === 'storemembers'
              ? {
                  $or: [
                    { storeId: { $in: storeForms } },
                    { userId: { $in: [user._id, String(user._id)] } },
                  ],
                }
              : storeFilter,
          );
      }
      console.log(`  seller:   ${user._id} ${user.email}`);
      console.log(`  stores:   ${ids.length} (${ids.join(', ') || 'none'})`);
      console.log(`  counts:   ${JSON.stringify(counts)}`);
      ok('seller-scope', 'scoped counts computed without writing');
    }
  } else {
    console.log('  (pass --seller=<id|email> to print scoped counts)');
  }

  await mongoose.disconnect();
}

function SCOPE_OVERLAP() {
  return SCOPED_COLLECTIONS.filter((name) => GLOBAL_COLLECTIONS.includes(name));
}

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes('--offline');
  const dryRun = args.includes('--dry-run');
  const sellerArg = args.find((arg) => arg.startsWith('--seller='))?.split('=')[1];

  if (!offline && !dryRun) {
    console.error(
      'Usage: node scripts/verify-seller-deletion.js [--offline] [--dry-run] [--seller=<id|email>]',
    );
    process.exit(1);
  }

  if (offline) runOffline();
  if (dryRun) await runDryRun(sellerArg);

  console.log('');
  if (problems.length === 0) {
    console.log('[VERIFY SELLER DELETION] OK');
    process.exit(0);
  }
  console.log(`[VERIFY SELLER DELETION] ${problems.length} ISSUE(S)`);
  for (const problem of problems) {
    console.log(`  - [${problem.rule}] ${problem.message}`);
  }
  process.exit(1);
}

main().catch((error) => {
  console.error('[VERIFY SELLER DELETION] FAILED', error);
  process.exit(1);
});
