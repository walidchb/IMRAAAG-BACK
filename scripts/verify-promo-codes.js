require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');

/**
 * Promo Codes V1 (PROMO-CODES-IMPLEMENTATION-PLAN.md §14). Read-only — never writes.
 *
 * Gated:
 *  - the unique per-store normalized index + the list/lookup indexes + the order-promo index;
 *  - every code is normalized/format-valid and unique within its store;
 *  - `usedCount` equals the store's orders with `promo.promoCodeId` + `promo.usageState:'consumed'`
 *    (this catches the claim-before-save window and future bugs);
 *  - no negative `usedCount`, no `usedCount > maxUses`;
 *  - no cross-store product ids in a code's `productIds`;
 *  - promo documents contain only expected fields (no secrets/PII).
 *
 * Run: node scripts/verify-promo-codes.js
 */

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

const COLLECTION_CODES = 'promocodes';
const COLLECTION_ORDERS = 'orders';
const COLLECTION_PRODUCTS = 'products';
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
const EXPECTED_FIELDS = new Set([
  '_id',
  'storeId',
  'code',
  'codeNormalized',
  'description',
  'discountType',
  'discountValue',
  'maxDiscountAmount',
  'appliesTo',
  'productIds',
  'startsAt',
  'endsAt',
  'isEnabled',
  'maxUses',
  'usedCount',
  'createdBy',
  'updatedBy',
  'isDeleted',
  'deletedAt',
  'deletedBy',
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

function hasIndex(indexes, predicate) {
  return indexes.some((index) => predicate(index.key || {}));
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;
  const codes = db.collection(COLLECTION_CODES);
  const orders = db.collection(COLLECTION_ORDERS);
  const products = db.collection(COLLECTION_PRODUCTS);

  console.log('[VERIFY PROMO CODES] Connected. Read-only.\n');

  const rows = await codes.find({}).toArray();
  console.log(`  promo codes: ${rows.length}\n`);

  // 1. Indexes.
  const codeIndexes = await codes.indexes();
  const uniqueKey = codeIndexes.find((index) => {
    const key = index.key || {};
    return (
      key.storeId === 1 &&
      key.codeNormalized === 1 &&
      index.unique === true &&
      index.partialFilterExpression &&
      index.partialFilterExpression.isDeleted === false
    );
  });
  if (uniqueKey) ok('index-unique', 'unique {storeId, codeNormalized} partial index present');
  else report('index-unique', 'missing unique {storeId, codeNormalized} partial (isDeleted:false) index');

  if (
    hasIndex(codeIndexes, (key) => key.storeId === 1 && key.isDeleted === 1 && key.createdAt === -1)
  ) {
    ok('index-list', 'store list index present');
  } else {
    report('index-list', 'missing {storeId, isDeleted, createdAt, _id} list index');
  }

  if (
    hasIndex(
      codeIndexes,
      (key) => key.storeId === 1 && key.codeNormalized === 1 && key.isDeleted === 1,
    )
  ) {
    ok('index-lookup', 'store + normalized lookup index present');
  } else {
    report('index-lookup', 'missing {storeId, codeNormalized, isDeleted} lookup index');
  }

  const orderIndexes = await orders.indexes();
  if (
    hasIndex(orderIndexes, (key) => key.storeId === 1 && key['promo.promoCodeId'] === 1)
  ) {
    ok('index-order-promo', 'order {storeId, promo.promoCodeId} index present');
  } else {
    report('index-order-promo', 'missing order {storeId, promo.promoCodeId} index');
  }

  // 2. Per-store uniqueness + format + field allow-list.
  const seen = new Map();
  for (const row of rows) {
    const storeKey = String(row.storeId);
    const codeKey = row.codeNormalized;
    const key = `${storeKey}::${codeKey}`;
    if (!row.isDeleted) {
      if (seen.has(key)) {
        report('unique', `store ${storeKey} has duplicate live code "${row.code}"`);
      } else {
        seen.set(key, row._id);
      }
    }
    if (!CODE_PATTERN.test(String(row.code ?? ''))) {
      report('format', `code ${row._id} "${row.code}" breaks ^[A-Z0-9][A-Z0-9_-]{2,31}$`);
    }
    if (row.code !== row.codeNormalized) {
      report('normalized', `code ${row._id} "${row.code}" differs from codeNormalized "${row.codeNormalized}"`);
    }
    for (const field of Object.keys(row)) {
      if (!EXPECTED_FIELDS.has(field)) {
        report('fields', `code ${row._id} has unexpected field "${field}"`);
      }
    }
  }
  ok('unique/format/fields', `${rows.length} promo code rows scanned`);

  // 3. usedCount reconciliation against consumed orders (per store+code id).
  const consumed = await orders
    .aggregate([
      { $match: { 'promo.usageState': 'consumed', 'promo.promoCodeId': { $exists: true } } },
      {
        $group: {
          _id: { storeId: '$storeId', promoCodeId: '$promo.promoCodeId' },
          count: { $sum: 1 },
        },
      },
    ])
    .toArray();
  const consumedByCode = new Map();
  for (const entry of consumed) {
    consumedByCode.set(String(entry._id.promoCodeId), entry.count);
  }

  for (const row of rows) {
    const used = Number(row.usedCount ?? 0);
    const expected = consumedByCode.get(String(row._id)) ?? 0;
    if (used !== expected) {
      report(
        'used-count',
        `code ${row._id} "${row.code}" usedCount=${used} but ${expected} consumed order(s) reference it`,
      );
    }
    if (used < 0) report('used-negative', `code ${row._id} has negative usedCount ${used}`);
    if (row.maxUses != null && used > Number(row.maxUses)) {
      report('used-over-max', `code ${row._id} usedCount ${used} exceeds maxUses ${row.maxUses}`);
    }
  }
  ok('used-count', 'usedCount reconciled with consumed orders');

  // 4. No cross-store product ids in a code's scope.
  const allProductIds = [...new Set(rows.flatMap((row) => (row.productIds || []).map(String)))];
  if (allProductIds.length > 0) {
    const productDocs = await products
      .find({ _id: { $in: allProductIds.map((id) => new mongoose.Types.ObjectId(id)) } }, {
        projection: { _id: 1, storeId: 1 },
      })
      .toArray();
    const productStore = new Map(productDocs.map((product) => [String(product._id), String(product.storeId)]));
    for (const row of rows) {
      for (const productId of row.productIds || []) {
        const owner = productStore.get(String(productId));
        if (owner && owner !== String(row.storeId)) {
          report(
            'cross-store-product',
            `code ${row._id} (store ${row.storeId}) references product ${productId} owned by ${owner}`,
          );
        }
      }
    }
    ok('cross-store-product', `${allProductIds.length} scoped product ids checked`);
  } else {
    ok('cross-store-product', 'no product-scoped codes');
  }

  console.log('');
  if (violations.length > 0) {
    console.log(`[VERIFY PROMO CODES] ${violations.length} violation(s).`);
    process.exitCode = 1;
  } else {
    console.log('[VERIFY PROMO CODES] OK');
  }
}

main()
  .catch((err) => {
    console.error('[VERIFY PROMO CODES] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => undefined);
  });
