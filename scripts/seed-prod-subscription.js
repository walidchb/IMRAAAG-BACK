require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');

/**
 * Plans & Subscriptions — production bootstrap for a single unlimited plan and one store
 * subscription. Deliberately does NOT copy the four development plans.
 *
 * Idempotent: an existing plan with the same `code` is left in place (only ensured active +
 * signup default); a store that already has a subscription is left untouched.
 *
 * Usage:
 *   node scripts/seed-prod-subscription.js --store <storeId|vendorEmail> [--code=legacy-unlimited] [--apply]
 *
 * Dry-run by default. `--apply` writes.
 */

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

function argValue(flag, fallback) {
  const prefix = `${flag}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  return fallback;
}

const APPLY = process.argv.includes('--apply');
const STORE_ARG = argValue('--store', '');
const CODE = argValue('--code', 'legacy-unlimited');
const NAME = argValue('--name', 'Unlimited');

if (!STORE_ARG) {
  console.error('Provide --store <storeId|vendorEmail>.');
  process.exit(1);
}

async function resolveStore(db) {
  const isId = /^[0-9a-fA-F]{24}$/.test(STORE_ARG);
  const query = isId
    ? { _id: new mongoose.Types.ObjectId(STORE_ARG) }
    : { vendorEmail: STORE_ARG.toLowerCase() };
  const stores = await db.collection('stores').find(query).toArray();
  if (stores.length === 0) throw new Error(`store not found for "${STORE_ARG}"`);
  if (stores.length > 1) throw new Error(`store lookup for "${STORE_ARG}" is ambiguous (${stores.length})`);
  return stores[0];
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;

  console.log(`[SEED PROD SUBSCRIPTION] ${APPLY ? 'APPLY' : 'DRY RUN'}`);

  const store = await resolveStore(db);
  console.log(`store: ${store.storeName} (${store._id}) status=${store.status} owner=${store.ownerStatus} admin=${store.adminStatus}`);

  const now = new Date();
  const existing = await db.collection('plans').findOne({ code: CODE });
  const planDoc = {
    code: CODE,
    name: NAME,
    nameKey: NAME.trim().toLowerCase(),
    description: 'Unlimited plan (production bootstrap).',
    descriptionEn: 'Unlimited plan (production bootstrap).',
    descriptionFr: 'Forfait illimité (bootstrap production).',
    descriptionAr: 'باقة غير محدودة (تهيئة الإنتاج).',
    price: 0,
    currency: 'DZD',
    durationDays: 3650,
    billingMode: 'legacy',
    billingOptions: [],
    isActive: true,
    isDefaultForSignup: true,
    version: 1,
    limits: { maxOrders: null, maxProducts: null, maxTeamMembers: null },
    features: { pos: true, designer: true },
    trial: { enabled: false, days: null },
    createdByAdminId: null,
    createdByAdminEmail: null,
    lastEditedByAdminId: null,
    lastEditedByAdminEmail: null,
  };

  let planId;
  if (existing) {
    console.log(`plan "${CODE}" already exists (${existing.name}) — ensuring active + signup default`);
    planId = existing._id;
    if (APPLY) {
      await db.collection('plans').updateMany(
        { _id: { $ne: existing._id }, isDefaultForSignup: true },
        { $set: { isDefaultForSignup: false } },
      );
      await db.collection('plans').updateOne(
        { _id: existing._id },
        { $set: { isActive: true, isDefaultForSignup: true, updatedAt: now } },
      );
    }
  } else {
    console.log(`would insert plan "${CODE}" (${NAME}), price 0, 3650 days, unlimited, pos=true, signup default`);
    if (APPLY) {
      await db.collection('plans').updateMany(
        { isDefaultForSignup: true },
        { $set: { isDefaultForSignup: false } },
      );
      const inserted = await db.collection('plans').insertOne({ ...planDoc, createdAt: now, updatedAt: now });
      planId = inserted.insertedId;
      console.log(`inserted plan ${planId}`);
    }
  }

  const sub = await db.collection('subscriptions').findOne({ storeId: store._id });
  if (sub) {
    console.log(`subscription for ${store.storeName} already exists (${sub._id}) — leaving untouched`);
  } else {
    console.log(`would assign "${CODE}" to ${store.storeName} (perpetual, active, legacy_backfill)`);
    if (APPLY) {
      const plan = await db.collection('plans').findOne({ code: CODE });
      planId = plan._id;
      const snapshot = {
        planVersion: plan.version,
        name: plan.name,
        description: plan.description,
        descriptionEn: plan.descriptionEn,
        descriptionFr: plan.descriptionFr,
        descriptionAr: plan.descriptionAr,
        price: plan.price,
        currency: plan.currency,
        durationDays: plan.durationDays,
        limits: plan.limits,
        features: plan.features,
        trial: plan.trial,
      };
      const inserted = await db.collection('subscriptions').insertOne({
        storeId: store._id,
        planId,
        planSnapshot: snapshot,
        status: 'active',
        isTrial: false,
        startDate: now,
        endDate: null,
        trialStartedAt: null,
        trialEndsAt: null,
        trialUsedAt: null,
        cancelledAt: null,
        cancelledByAdminId: null,
        cancelledByAdminEmail: null,
        cancelReason: null,
        usage: { ordersUsed: 0, capVersion: 0 },
        source: 'legacy_backfill',
        createdByAdminId: null,
        createdByAdminEmail: null,
        lastUpdatedByAdminId: null,
        lastUpdatedByAdminEmail: null,
        createdAt: now,
        updatedAt: now,
      });
      await db.collection('subscriptionevents').insertOne({
        storeId: store._id,
        subscriptionId: inserted.insertedId,
        action: 'assigned',
        from: null,
        to: {
          status: 'active',
          startDate: now,
          endDate: null,
          planVersion: snapshot.planVersion,
          snapshotName: snapshot.name,
        },
        reason: null,
        actorType: 'system',
        adminId: null,
        adminEmail: null,
        details: { source: 'legacy_backfill' },
        createdAt: now,
        updatedAt: now,
      });
      console.log(`assigned subscription ${inserted.insertedId}`);
    }
  }

  if (APPLY) {
    const plans = await db.collection('plans').countDocuments({});
    const subs = await db.collection('subscriptions').countDocuments({});
    console.log(`\nplans=${plans}, subscriptions=${subs}`);
  } else {
    console.log('\nDry run complete. Re-run with --apply to write.');
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('[SEED PROD SUBSCRIPTION] failed:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
