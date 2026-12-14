/*
 * Read-only MongoDB index-usage export (OPT-16 audit; no drops).
 *
 * Prints `$indexStats` for the hot collections: each index's key shape, `ops`
 * (uses since the last mongod/mongos restart), and `since`. It never drops,
 * creates, or edits an index. Dropping is a separate, measurement-gated step
 * (see IMRAAAH-OPTIMIZATION-IMPLEMENTATION-PLAN.md §6.5).
 *
 * Usage:
 *   node scripts/perf-index-stats.js
 *   PERF_INDEX_COLLECTIONS=products,orders node scripts/perf-index-stats.js
 *   PERF_OUT=index-stats.json node scripts/perf-index-stats.js
 *
 * Note: `ops` resets when the Atlas node restarts, so an index showing 0 is a
 * candidate, not a verdict. Pair with a code-path search and a recorded EXPLAIN.
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

const COLLECTIONS = (process.env.PERF_INDEX_COLLECTIONS || 'products,productvariants,orders,stores')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function keyOf(key) {
  return Object.entries(key || {})
    .map(([field, dir]) => `${field}:${dir}`)
    .join(', ');
}

(async () => {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;
  const payload = { capturedAt: new Date().toISOString(), collections: {} };

  for (const name of COLLECTIONS) {
    const rows = [];
    try {
      const stats = await db.collection(name).aggregate([{ $indexStats: {} }]).toArray();
      for (const s of stats) {
        rows.push({
          name: s.name,
          key: keyOf(s.key),
          ops: Number(s.accesses && s.accesses.ops) || 0,
          since: s.accesses && s.accesses.since ? s.accesses.since.toISOString() : null,
        });
      }
      rows.sort((a, b) => b.ops - a.ops);
      payload.collections[name] = rows;
    } catch (err) {
      payload.collections[name] = { error: String(err && err.message ? err.message : err) };
    }
  }

  for (const [name, rows] of Object.entries(payload.collections)) {
    console.log(`\n[${name}]`);
    if (Array.isArray(rows)) {
      console.log(['ops', 'index', 'key', 'since'].join('\t'));
      for (const r of rows) console.log([r.ops, r.name, r.key, r.since || '-'].join('\t'));
    } else {
      console.log(`  unavailable: ${rows.error}`);
    }
  }

  if (process.env.PERF_OUT) {
    fs.writeFileSync(process.env.PERF_OUT, JSON.stringify(payload, null, 2));
    console.log(`\n[INDEX STATS] wrote ${process.env.PERF_OUT}`);
  }

  await mongoose.disconnect();
  process.exit(0);
})().catch(async (err) => {
  console.error('[INDEX STATS] failed:', err && err.message ? err.message : err);
  try {
    await mongoose.disconnect();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
