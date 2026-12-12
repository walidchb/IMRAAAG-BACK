/**
 * Repair: backfill `vendorEmail` on legacy `trackingconfigs` rows that have none.
 *
 * `trackingconfigs.vendorEmail` is still declared `required` and carries a unique,
 * NON-sparse `vendorEmail_1` index. A row missing `vendorEmail` occupies that index's
 * single "null" slot, so the next fresh config insert collides with it (E11000 -> 500).
 * The application now always writes `vendorEmail` on insert; this script fixes rows that
 * were created before that fix.
 *
 * For each row missing `vendorEmail`, the owning store is resolved from `storeId` and the
 * store's own `vendorEmail` is written back. Rows whose store cannot be resolved, or whose
 * store has no email, are reported and left untouched.
 *
 * Idempotent: it only touches rows that still have no `vendorEmail`.
 *
 * Run:
 *   node scripts/backfill-tracking-config-vendor-email.js --dry-run
 *   node scripts/backfill-tracking-config-vendor-email.js
 *
 * BEFORE RUNNING: take a MongoDB backup.
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const { ObjectId } = require('mongodb');

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI environment variable is required');
  process.exit(1);
}

const isDryRun = process.argv.includes('--dry-run');

const MISSING = {
  $or: [
    { vendorEmail: { $exists: false } },
    { vendorEmail: null },
    { vendorEmail: '' },
  ],
};

function storeIdCandidates(storeId) {
  const values = [];
  if (storeId instanceof ObjectId) {
    values.push(storeId);
  } else if (typeof storeId === 'string' && /^[0-9a-fA-F]{24}$/.test(storeId)) {
    values.push(new ObjectId(storeId));
  } else if (storeId != null) {
    values.push(storeId);
  }
  return values;
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;
  const configs = db.collection('trackingconfigs');
  const stores = db.collection('stores');

  console.log(`[TRACKINGCONFIG VENDOREMAIL BACKFILL] Connected. Dry run: ${isDryRun ? 'YES' : 'NO'}`);

  const total = await configs.countDocuments({});
  const rows = await configs.find(MISSING).toArray();
  console.log(`[TRACKINGCONFIG VENDOREMAIL BACKFILL] trackingconfigs=${total}, missing vendorEmail=${rows.length}`);

  if (rows.length === 0) {
    console.log('[TRACKINGCONFIG VENDOREMAIL BACKFILL] Nothing to do.');
    await mongoose.disconnect();
    return;
  }

  const plan = [];
  const unresolved = [];

  for (const row of rows) {
    const candidates = storeIdCandidates(row.storeId);
    const store = candidates.length
      ? await stores.findOne({ _id: { $in: candidates } })
      : null;
    const email = typeof store?.vendorEmail === 'string' ? store.vendorEmail.trim().toLowerCase() : '';

    if (!store) {
      unresolved.push({ id: String(row._id), reason: 'store not found', storeId: String(row.storeId) });
      continue;
    }
    if (!email) {
      unresolved.push({ id: String(row._id), reason: 'store has no vendorEmail', storeId: String(row.storeId) });
      continue;
    }

    plan.push({ id: row._id, storeId: String(row.storeId), storeName: store.storeName, vendorEmail: email });
  }

  for (const item of plan) {
    console.log(`  PLAN ${item.id} store=${item.storeName} (${item.storeId}) -> vendorEmail=${item.vendorEmail}`);
  }
  for (const item of unresolved) {
    console.warn(`  SKIP ${item.id} storeId=${item.storeId}: ${item.reason}`);
  }

  if (isDryRun) {
    console.log('[TRACKINGCONFIG VENDOREMAIL BACKFILL] DRY RUN COMPLETE (nothing written)');
    await mongoose.disconnect();
    return;
  }

  let updated = 0;
  const failed = [];
  for (const item of plan) {
    try {
      const res = await configs.updateOne({ _id: item.id }, { $set: { vendorEmail: item.vendorEmail } });
      updated += res.modifiedCount;
    } catch (err) {
      failed.push({ id: String(item.id), error: err.message });
    }
  }

  console.log(`[TRACKINGCONFIG VENDOREMAIL BACKFILL] updated=${updated}`);
  for (const f of failed) {
    console.error(`  FAILED ${f.id}: ${f.error}`);
  }

  const remaining = await configs.countDocuments(MISSING);
  if (remaining > 0) {
    console.error(`[TRACKINGCONFIG VENDOREMAIL BACKFILL] ${remaining} row(s) still missing vendorEmail`);
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log('[TRACKINGCONFIG VENDOREMAIL BACKFILL] COMPLETE.');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
