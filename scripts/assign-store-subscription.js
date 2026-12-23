require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');

/**
 * Assign a plan subscription to one store, mirroring `SubscriptionsService.assignPlan`.
 *
 * Supports monthly plans at a chosen duration with an optional included trial (the plan's
 * configured trial days run first, then the paid period starts). Idempotent-ish: a store that
 * already has a subscription is left untouched unless `--replace` is passed.
 *
 * Usage:
 *   node scripts/assign-store-subscription.js --store <storeId|vendorEmail> --plan <code|name|id>
 *        [--months=1] [--trial] [--replace] [--apply]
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
const REPLACE = process.argv.includes('--replace');
const INCLUDE_TRIAL = process.argv.includes('--trial');
const STORE_ARG = argValue('--store', '');
const PLAN_ARG = argValue('--plan', '');
const MONTHS = parseInt(argValue('--months', '1'), 10) || 1;
const REASON = argValue('--reason', 'manual assignment');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const addDays = (date, days) => new Date(date.getTime() + days * MS_PER_DAY);

/** UTC calendar-month add, clamping the day (Jan 31 + 1 month = Feb 28/29). */
function addMonthsUtc(start, months) {
  const result = new Date(start.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const daysInTarget = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, daysInTarget));
  return result;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveStore(db) {
  if (!STORE_ARG) throw new Error('Provide --store <storeId|vendorEmail>.');
  const isId = /^[0-9a-fA-F]{24}$/.test(STORE_ARG);
  const query = isId
    ? { _id: new mongoose.Types.ObjectId(STORE_ARG) }
    : { vendorEmail: STORE_ARG.toLowerCase() };
  const stores = await db.collection('stores').find(query).toArray();
  if (stores.length === 0) throw new Error(`store not found for "${STORE_ARG}"`);
  if (stores.length > 1) throw new Error(`store lookup for "${STORE_ARG}" is ambiguous (${stores.length})`);
  return stores[0];
}

async function resolvePlan(db) {
  if (!PLAN_ARG) throw new Error('Provide --plan <code|name|id>.');
  let plan;
  if (/^[0-9a-fA-F]{24}$/.test(PLAN_ARG)) {
    plan = await db.collection('plans').findOne({ _id: new mongoose.Types.ObjectId(PLAN_ARG) });
  } else {
    const nameRegex = new RegExp(`^${escapeRegex(PLAN_ARG.trim())}$`, 'i');
    plan = await db.collection('plans').findOne({
      $or: [{ code: PLAN_ARG }, { nameKey: PLAN_ARG.trim().toLowerCase() }, { name: nameRegex }],
    });
  }
  if (!plan) throw new Error(`plan not found for "${PLAN_ARG}"`);
  if (!plan.isActive) throw new Error(`plan "${plan.name}" is inactive; activate it first`);
  return plan;
}

function computeBilling(monthlyBasePrice, option) {
  const durationMonths = Number(option.durationMonths);
  const discountPercent = Number(option.discountPercent) || 0;
  const listPrice = monthlyBasePrice * durationMonths;
  const finalPrice = Math.round((listPrice * (100 - discountPercent)) / 100);
  return { durationMonths, discountPercent, listPrice, finalPrice, savings: listPrice - finalPrice };
}

function computeOrdersAllowance(monthlyOrders, durationMonths) {
  if (monthlyOrders === null || monthlyOrders === undefined) return null;
  return monthlyOrders * durationMonths;
}

function buildSnapshot(plan, option) {
  const limits = plan.limits || { maxOrders: null, maxProducts: null, maxTeamMembers: null };
  const rawFeatures = plan.features || {};
  const features = {
    pos: Boolean(rawFeatures.pos),
    designer: Boolean(rawFeatures.designer),
  };
  const trial = plan.trial || { enabled: false, days: null };
  const snapshot = {
    planVersion: plan.version,
    name: plan.name,
    description: plan.description,
    descriptionEn: plan.descriptionEn,
    descriptionFr: plan.descriptionFr,
    descriptionAr: plan.descriptionAr,
    price: plan.price,
    currency: 'DZD',
    durationDays: plan.durationDays,
    limits: {
      maxOrders: limits.maxOrders ?? null,
      maxProducts: limits.maxProducts ?? null,
      maxTeamMembers: limits.maxTeamMembers ?? null,
    },
    features: { pos: features.pos, designer: features.designer },
    trial: { enabled: Boolean(trial.enabled), days: trial.days ?? null },
  };

  if (plan.billingMode === 'monthly' && option) {
    const computation = computeBilling(plan.price, option);
    snapshot.durationDays = computation.durationMonths * 30;
    snapshot.billing = {
      optionId: option._id ? String(option._id) : null,
      optionLabel: null,
      durationMonths: computation.durationMonths,
      durationDays: computation.durationMonths * 30,
      monthlyBasePrice: plan.price,
      listPrice: computation.listPrice,
      discountPercent: computation.discountPercent,
      priceOverride: null,
      finalPrice: computation.finalPrice,
      savings: computation.savings,
      priceSource: 'calculated',
      currency: 'DZD',
    };
    snapshot.entitlements = {
      monthlyOrders: limits.maxOrders ?? null,
      ordersAllowance: computeOrdersAllowance(limits.maxOrders ?? null, computation.durationMonths),
      maxProducts: limits.maxProducts ?? null,
      maxTeamMembers: limits.maxTeamMembers ?? null,
      features: { pos: features.pos, designer: features.designer },
      durationMonths: computation.durationMonths,
    };
  }

  return snapshot;
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db;

  console.log(`[ASSIGN STORE SUBSCRIPTION] ${APPLY ? 'APPLY' : 'DRY RUN'}`);

  const store = await resolveStore(db);
  console.log(`store: ${store.storeName} (${store._id}) email=${store.vendorEmail} status=${store.status}`);

  const plan = await resolvePlan(db);
  console.log(`plan: ${plan.name} (${plan._id}) billingMode=${plan.billingMode} price=${plan.price} trial=${JSON.stringify(plan.trial)}`);

  if (MONTHS < 1) throw new Error('--months must be >= 1');
  if (plan.billingMode !== 'monthly') throw new Error(`plan "${plan.name}" is not a monthly plan`);

  const options = Array.isArray(plan.billingOptions) ? plan.billingOptions : [];
  const option =
    options.find((o) => Number(o.durationMonths) === MONTHS) || {
      durationMonths: MONTHS,
      discountPercent: 0,
    };

  const trialEnabled = Boolean(plan.trial && plan.trial.enabled);
  const trialDays = trialEnabled ? Number(plan.trial.days) : null;
  if (INCLUDE_TRIAL && !(Number.isInteger(trialDays) && trialDays >= 1)) {
    throw new Error(`plan "${plan.name}" has no usable trial, but --trial was requested`);
  }

  const snapshot = buildSnapshot(plan, option);
  const now = new Date();
  const includedTrialDays = INCLUDE_TRIAL ? trialDays : null;
  const trialEndsAt = includedTrialDays !== null ? addDays(now, includedTrialDays) : null;
  const paidStart = trialEndsAt ?? now;
  const endDate = addMonthsUtc(paidStart, MONTHS);
  const effectiveStatus = trialEndsAt && now < trialEndsAt ? 'trialing' : 'active';

  console.log(`billing: ${MONTHS} month(s), list=${snapshot.billing.listPrice}, final=${snapshot.billing.finalPrice} DZD`);
  console.log(`trial: ${includedTrialDays !== null ? `${includedTrialDays} days (until ${trialEndsAt.toISOString()})` : 'none'}`);
  console.log(`period: start=${now.toISOString()} end=${endDate.toISOString()} effectiveStatus=${effectiveStatus}`);

  const existing = await db.collection('subscriptions').findOne({ storeId: store._id });
  if (existing && !REPLACE) {
    console.log(`\nstore already has a subscription (${existing._id}); pass --replace to overwrite. Nothing written.`);
    await mongoose.disconnect();
    return;
  }

  if (!APPLY) {
    console.log(`\nwould ${existing ? 'replace' : 'insert'} the subscription + assigned event. Re-run with --apply to write.`);
    await mongoose.disconnect();
    return;
  }

  const doc = {
    storeId: store._id,
    planId: plan._id,
    planSnapshot: snapshot,
    status: 'active',
    isTrial: false,
    startDate: now,
    endDate,
    trialStartedAt: trialEndsAt ? now : null,
    trialEndsAt,
    trialUsedAt: trialEndsAt ? now : null,
    cancelledAt: null,
    cancelledByAdminId: null,
    cancelledByAdminEmail: null,
    cancelReason: null,
    usage: { ordersUsed: 0, capVersion: 0 },
    source: 'admin_assigned',
    createdByAdminId: null,
    createdByAdminEmail: null,
    lastUpdatedByAdminId: null,
    lastUpdatedByAdminEmail: null,
    updatedAt: now,
  };

  let subscriptionId;
  if (existing) {
    subscriptionId = existing._id;
    await db.collection('subscriptions').updateOne({ _id: existing._id }, { $set: doc });
    console.log(`replaced subscription ${subscriptionId}`);
  } else {
    const inserted = await db.collection('subscriptions').insertOne({ ...doc, createdAt: now });
    subscriptionId = inserted.insertedId;
    console.log(`inserted subscription ${subscriptionId}`);
  }

  await db.collection('subscriptionevents').insertOne({
    storeId: store._id,
    subscriptionId,
    action: 'assigned',
    from: null,
    to: {
      status: 'active',
      startDate: now,
      endDate,
      trialStartedAt: trialEndsAt ? now : null,
      trialEndsAt,
      planVersion: snapshot.planVersion,
      snapshotName: snapshot.name,
    },
    reason: REASON,
    actorType: 'admin',
    adminId: null,
    adminEmail: null,
    details: {
      source: 'admin_assigned',
      effectiveStatus,
      trialDays: includedTrialDays,
      trialEndsAt,
      durationMonths: snapshot.billing.durationMonths,
      durationDays: snapshot.billing.durationDays,
      finalPrice: snapshot.billing.finalPrice,
      ordersAllowance: snapshot.entitlements.ordersAllowance,
    },
    createdAt: now,
    updatedAt: now,
  });
  console.log('assigned event written.');

  const check = await db.collection('subscriptions').findOne({ storeId: store._id });
  console.log(`done. store=${store.storeName} plan=${check.planSnapshot.name} status=${check.status} end=${check.endDate.toISOString()} trialEnds=${check.trialEndsAt ? check.trialEndsAt.toISOString() : 'null'}`);

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('[ASSIGN STORE SUBSCRIPTION] failed:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
