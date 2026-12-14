require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');

/**
 * Read-only verification of store favicon derivatives.
 *
 * Every store with a WebP logo should carry a square PNG `storeLogoIcon`; when it does, the
 * URL must answer 200 with `image/png`. Exits non-zero on a broken icon so a release can gate.
 *
 * Run: node scripts/verify-store-logo-icons.js
 */

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

let violations = 0;
function fail(message) {
  violations += 1;
  console.log(`  FAIL  ${message}`);
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const stores = mongoose.connection.db.collection('stores');
  const rows = await stores
    .find(
      { storeLogo: /\/stores\/logos\/.+\.webp$/ },
      { projection: { storeName: 1, storeLogo: 1, storeLogoIcon: 1 } },
    )
    .toArray();

  console.log(`[VERIFY STORE LOGO ICONS] ${rows.length} store(s) with a WebP logo. Read-only.\n`);

  let withIcon = 0;
  for (const store of rows) {
    if (!store.storeLogoIcon) {
      console.log(`  warn  ${store.storeName}: no storeLogoIcon (backfill pending)`);
      continue;
    }
    withIcon += 1;
    try {
      const res = await fetch(store.storeLogoIcon, { method: 'GET' });
      const type = res.headers.get('content-type') || '';
      if (!res.ok) fail(`${store.storeName}: icon answered ${res.status}`);
      else if (!type.startsWith('image/png')) fail(`${store.storeName}: icon content-type "${type}"`);
      else console.log(`  ok    ${store.storeName}: ${store.storeLogoIcon}`);
    } catch (error) {
      fail(`${store.storeName}: ${error instanceof Error ? error.message : error}`);
    }
  }

  console.log(`\nwithIcon=${withIcon} violations=${violations}`);
  await mongoose.disconnect();
  // Set the exit code instead of calling `process.exit()` right after closing the
  // connection: a forced exit during handle teardown asserts in libuv on Windows.
  process.exitCode = violations === 0 ? 0 : 1;
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exitCode = 1;
});
