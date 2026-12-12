require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');

/**
 * Repair the forward-only D12 line snapshot (`items[].originalPrice`) that an order item edit
 * used to strip (fixed in `OrdersService.update`).
 *
 * Background: the seller-dashboard analytics gross/discount split (`salesBreakdown`) fails
 * closed when any sales-eligible line in the window lacks `originalPrice`. An item edit
 * (`PATCH /orders/:id`) replaced `items` wholesale with DTO lines that never carried the field,
 * so a single edited order nulled `grossSales`/`discount` for the entire window.
 *
 * This script is read-only by default. `--apply` writes `originalPrice = price` (i.e. records a
 * zero discount) on every missing, non-Box-component line of a non-deleted, non-cancelled
 * order. It never touches a line that already has the field (including a recorded `null`), so it
 * is idempotent and cannot overwrite a real snapshot. Historical discounts that were already
 * stripped are unrecoverable; `price` is the only trustworthy "was" that remains.
 *
 * Run:
 *   node scripts/repair-order-item-original-price.js            (dry-run: report only)
 *   node scripts/repair-order-item-original-price.js --apply    (write the repair)
 */

const MONGO_URI = process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('MONGODB_URI required');
  process.exit(1);
}

const APPLY = process.argv.includes('--apply');

function statusSlug(status) {
  return status && typeof status === 'object' ? status.slug : status;
}

async function main() {
  await mongoose.connect(MONGO_URI);
  const orders = mongoose.connection.db.collection('orders');

  // Candidate orders: live orders that are not cancelled and carry at least one line without
  // the snapshot. `items.originalPrice: { $exists: false }` matches the array element directly.
  const candidates = await orders
    .find({
      isDeleted: { $ne: true },
      status: { $nin: ['cancelled'] },
      'items.originalPrice': { $exists: false },
    })
    .toArray();

  let ordersChanged = 0;
  let linesChanged = 0;

  for (const order of candidates) {
    if (statusSlug(order.status) === 'cancelled') continue;
    const items = Array.isArray(order.items) ? order.items : [];
    const bundles = Array.isArray(order.bundles) ? order.bundles : [];
    const bundleGroupIds = new Set(bundles.map((b) => String(b.bundleGroupId ?? '')));

    let changedInOrder = 0;
    const nextItems = items.map((item) => {
      // Box component lines are billed through `bundles[]`, not this line, so the analytics
      // split ignores them — leave them as they are.
      if (item.bundleGroupId) return item;
      if (Object.prototype.hasOwnProperty.call(item, 'originalPrice')) return item;
      changedInOrder += 1;
      return {
        ...item,
        originalPrice: typeof item.price === 'number' ? item.price : null,
      };
    });

    if (changedInOrder === 0) continue;
    ordersChanged += 1;
    linesChanged += changedInOrder;
    console.log(
      `${APPLY ? 'REPAIR' : 'would repair'} ${order.orderNo} (${order.source ?? '?'}): ${changedInOrder} line(s)`,
    );

    if (APPLY) {
      await orders.updateOne(
        { _id: order._id },
        { $set: { items: nextItems, updatedAt: order.updatedAt } },
      );
    }
  }

  console.log(
    `\n${APPLY ? 'Repaired' : 'Would repair'} ${linesChanged} line(s) across ${ordersChanged} order(s).`,
  );
  if (!APPLY && ordersChanged > 0) {
    console.log('Re-run with --apply to write the repair.');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
