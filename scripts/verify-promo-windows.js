require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const { inventoryCollectionNames } = require('./lib/inventory-collections');

/**
 * Product & Variant Promo Periods — live verification. Read-only — never writes.
 *
 * Scans products and product variants that carry a promo window and asserts the frozen
 * invariants:
 *   - both boundaries present, valid Dates, and `endsAt > startsAt` (half-open window)
 *   - a variant window requires its own `priceOverride`
 *   - the existing price invariants still hold (`price <= originalPrice`; the effective
 *     variant pair is not inverted)
 * and prints how many windows are currently scheduled / active / expired at `now`.
 *
 * Requires `npm run build` first only for `inventoryCollectionNames()` (the compiled schemas).
 *
 * Run: node scripts/verify-promo-windows.js [--store=<id>]
 */

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

const args = process.argv.slice(2);
const storeArg = args.find((a) => a.startsWith('--store='));
const storeFilterId = storeArg ? storeArg.slice('--store='.length) : null;

const violations = [];
function report(rule, detail) {
  violations.push({ rule, detail });
  console.log(`  FAIL  [${rule}] ${detail}`);
}
function ok(rule, msg) {
  console.log(`  ok    [${rule}] ${msg}`);
}

const COLLECTIONS = inventoryCollectionNames();

/** Mirrors `common/pricing/promo.ts` (kept local so the verifier runs against any build). */
function hasWindow(doc) {
  return doc.promoStartsAt != null && doc.promoEndsAt != null;
}

function validDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function stateAt(doc, now) {
  if (!hasWindow(doc)) return 'none';
  if (now < doc.promoStartsAt) return 'scheduled';
  if (now >= doc.promoEndsAt) return 'expired';
  return 'active';
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;

  const products = db.collection('products');
  const variants = db.collection(COLLECTIONS.variants);

  const windowFilter = {
    $or: [{ promoStartsAt: { $ne: null } }, { promoEndsAt: { $ne: null } }],
  };
  const storeFilter = storeFilterId
    ? mongoose.Types.ObjectId.isValid(storeFilterId)
      ? { $in: [new mongoose.Types.ObjectId(storeFilterId), storeFilterId] }
      : storeFilterId
    : null;
  const scope = storeFilter ? { ...windowFilter, storeId: storeFilter } : windowFilter;

  console.log('[VERIFY PROMO WINDOWS] Connected. Read-only.\n');

  const now = new Date();
  const productRows = await products.find(scope).toArray();
  const variantRows = await variants.find(scope).toArray();

  console.log(`  products with a window:      ${productRows.length}`);
  console.log(`  variants with a window:      ${variantRows.length}\n`);

  const productCounts = { none: 0, scheduled: 0, active: 0, expired: 0 };
  const variantCounts = { none: 0, scheduled: 0, active: 0, expired: 0 };

  // ---- Products ---------------------------------------------------------------
  for (const p of productRows) {
    const label = `product ${p._id} (store ${p.storeId})`;
    const hasStart = p.promoStartsAt != null;
    const hasEnd = p.promoEndsAt != null;
    if (hasStart !== hasEnd) {
      report('both_required', `${label} has only one of promoStartsAt/promoEndsAt`);
      continue;
    }
    if (!validDate(p.promoStartsAt) || !validDate(p.promoEndsAt)) {
      report('valid_instant', `${label} has a non-Date window`);
      continue;
    }
    if (p.promoEndsAt.getTime() <= p.promoStartsAt.getTime()) {
      report('end_after_start', `${label} endsAt <= startsAt`);
    }
    if (typeof p.price === 'number' && typeof p.originalPrice === 'number' && p.price > p.originalPrice) {
      report('price_lte_original', `${label} price ${p.price} > originalPrice ${p.originalPrice}`);
    }
    const state = stateAt(p, now);
    productCounts[state] = (productCounts[state] ?? 0) + 1;
  }
  if (productRows.length > 0 && violations.length === 0) {
    ok('products', `${productRows.length} product window(s) valid`);
  }

  // ---- Variants (needs the owning product for the effective pair) -------------
  const productIds = [
    ...new Set(
      variantRows
        .map((v) => v.productId)
        .filter((id) => id != null),
    ),
  ];
  const owningProducts = productIds.length
    ? await products
        .find({ _id: { $in: productIds } }, { projection: { price: 1, originalPrice: 1 } })
        .toArray()
    : [];
  const productById = new Map(owningProducts.map((p) => [String(p._id), p]));

  for (const v of variantRows) {
    const label = `variant ${v._id} (store ${v.storeId}, product ${v.productId})`;
    const hasStart = v.promoStartsAt != null;
    const hasEnd = v.promoEndsAt != null;
    if (hasStart !== hasEnd) {
      report('both_required', `${label} has only one of promoStartsAt/promoEndsAt`);
      continue;
    }
    if (!validDate(v.promoStartsAt) || !validDate(v.promoEndsAt)) {
      report('valid_instant', `${label} has a non-Date window`);
      continue;
    }
    if (v.promoEndsAt.getTime() <= v.promoStartsAt.getTime()) {
      report('end_after_start', `${label} endsAt <= startsAt`);
    }
    if (v.priceOverride == null) {
      report('missing_promo_price', `${label} has a window but no priceOverride`);
    }
    const product = productById.get(String(v.productId));
    if (product) {
      const effectivePrice =
        typeof v.priceOverride === 'number' ? v.priceOverride : product.price;
      const effectiveInitial =
        typeof v.compareAtPrice === 'number' ? v.compareAtPrice : product.originalPrice;
      if (
        typeof effectivePrice === 'number' &&
        typeof effectiveInitial === 'number' &&
        effectivePrice > effectiveInitial
      ) {
        report(
          'variant_effective_pair',
          `${label} effective price ${effectivePrice} > initial ${effectiveInitial}`,
        );
      }
    }
    const state = stateAt(v, now);
    variantCounts[state] = (variantCounts[state] ?? 0) + 1;
  }
  if (variantRows.length > 0 && violations.length === 0) {
    ok('variants', `${variantRows.length} variant window(s) valid`);
  }

  console.log('\n  product windows by state:', JSON.stringify(productCounts));
  console.log('  variant windows by state:', JSON.stringify(variantCounts));

  await mongoose.disconnect();

  if (violations.length > 0) {
    console.log(`\n[VERIFY PROMO WINDOWS] FAILED — ${violations.length} violation(s).`);
    process.exit(1);
  }
  console.log('\n[VERIFY PROMO WINDOWS] OK — no violations.');
  process.exit(0);
}

main().catch((err) => {
  console.error('[VERIFY PROMO WINDOWS] ERROR', err);
  process.exit(1);
});
