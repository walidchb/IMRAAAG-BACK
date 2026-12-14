/*
 * Read-only order-list payload proxy (OPT-06 measurement without a live session).
 *
 * The API's authenticated /orders request is not measurable without a valid vendor
 * token. This script measures the same underlying documents directly from MongoDB
 * and reports the serialized JSON size of:
 *   - the full raw document (what findAll returns today), and
 *   - the same document minus the fields the safe exclusion projection removes
 *     (inventoryState, storeId_vendorEmail, clientRequestId, deletedAt).
 *
 * It never writes. It picks the store with the most non-deleted orders and the
 * most recent `PERF_ORDERS_LIMIT` rows (default 20), matching a list page.
 *
 * Usage:
 *   node scripts/perf-orders-payload.js
 *   PERF_ORDERS_LIMIT=50 node scripts/perf-orders-payload.js
 *   PERF_STORE_ID=<id> node scripts/perf-orders-payload.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

const LIMIT = Math.max(1, Number.parseInt(process.env.PERF_ORDERS_LIMIT || '20', 10) || 20);
const EXCLUDED = ['inventoryState', 'storeId_vendorEmail', 'clientRequestId', 'deletedAt'];

function bytes(value) {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

function project(doc) {
  const copy = { ...doc };
  for (const key of EXCLUDED) delete copy[key];
  return copy;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

(async () => {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;
  const orders = db.collection('orders');

  let storeId = process.env.PERF_STORE_ID || null;
  if (!storeId) {
    const top = await orders
      .aggregate([
        { $match: { isDeleted: { $ne: true } } },
        { $group: { _id: '$storeId', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 1 },
      ])
      .toArray();
    storeId = top[0] && top[0]._id ? top[0]._id : null;
  }

  if (!storeId) {
    console.log('[ORDERS PAYLOAD] no non-deleted orders found');
    await mongoose.disconnect();
    process.exit(0);
  }

  const docs = await orders
    .find({ storeId, isDeleted: { $ne: true } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(LIMIT)
    .toArray();

  if (!docs.length) {
    console.log(`[ORDERS PAYLOAD] store ${storeId} has no rows in the window`);
    await mongoose.disconnect();
    process.exit(0);
  }

  const rows = docs.map((doc) => {
    const full = bytes(doc);
    const projected = bytes(project(doc));
    return { full, projected, saved: full - projected };
  });

  const fullTotal = rows.reduce((n, r) => n + r.full, 0);
  const projectedTotal = rows.reduce((n, r) => n + r.projected, 0);
  const savedTotal = fullTotal - projectedTotal;
  const pct = fullTotal ? (savedTotal / fullTotal) * 100 : 0;

  console.log(`[ORDERS PAYLOAD] store=${storeId} rows=${docs.length} ${new Date().toISOString()}`);
  console.log(`  full JSON:      total=${fullTotal} B  median=${median(rows.map((r) => r.full)).toFixed(0)} B`);
  console.log(`  projected JSON: total=${projectedTotal} B  median=${median(rows.map((r) => r.projected)).toFixed(0)} B`);
  console.log(`  saved:          ${savedTotal} B (${pct.toFixed(1)}%) for excluded [${EXCLUDED.join(', ')}]`);
  const present = EXCLUDED.filter((k) => docs.some((d) => d[k] !== undefined));
  console.log(`  excluded fields present: ${present.length ? present.join(', ') : '(none in this sample)'}`);

  await mongoose.disconnect();
  process.exit(0);
})().catch(async (err) => {
  console.error('[ORDERS PAYLOAD] failed:', err && err.message ? err.message : err);
  try {
    await mongoose.disconnect();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
