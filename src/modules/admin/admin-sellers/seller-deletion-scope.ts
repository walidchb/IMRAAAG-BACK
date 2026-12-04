import { Types } from 'mongoose';

/**
 * Everything the deletion cascade needs to prove ownership.
 *
 * `storeIds`/`storeIdStrings` deliberately carry both BSON shapes: several paths in this
 * codebase compile to `Mixed` (notably `Order.storeId` and `DeliveryParcelStatus.storeId`), so
 * a filter that only passes an `ObjectId` can silently miss a row that was stored as a hex
 * string (and vice versa).
 */
export interface SellerScope {
  sellerId: Types.ObjectId;
  sellerIdString: string;
  sellerEmail: string;
  storeIds: Types.ObjectId[];
  storeIdStrings: string[];
}

export function normalizeEmail(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function createSellerScope(
  sellerId: string,
  sellerEmail: string,
  storeIds: string[],
): SellerScope {
  const sellerObjectId = new Types.ObjectId(sellerId);
  const uniqueStoreIds = Array.from(
    new Set(
      storeIds
        .map((id) => String(id ?? '').trim())
        .filter((id) => Types.ObjectId.isValid(id)),
    ),
  );

  return {
    sellerId: sellerObjectId,
    sellerIdString: String(sellerObjectId),
    sellerEmail: normalizeEmail(sellerEmail),
    storeIds: uniqueStoreIds.map((id) => new Types.ObjectId(id)),
    storeIdStrings: uniqueStoreIds,
  };
}

/** Both BSON shapes for a single id: `_id`, `storeId`, `userId`, etc. */
export function idForms(id: Types.ObjectId | string): {
  $in: Array<Types.ObjectId | string>;
} {
  const objectId = typeof id === 'string' ? new Types.ObjectId(id) : id;
  return { $in: [objectId, String(objectId)] };
}

function storeIdIn(scope: SellerScope): { $in: Array<Types.ObjectId | string> } {
  return { $in: [...scope.storeIds, ...scope.storeIdStrings] };
}

function storeBranches(scope: SellerScope): Record<string, unknown>[] {
  const branches: Record<string, unknown>[] = [];
  if (scope.storeIds.length > 0) {
    branches.push({ storeId: storeIdIn(scope) });
  }
  if (scope.sellerEmail) {
    branches.push({ storeId: null, vendorEmail: scope.sellerEmail });
    branches.push({ storeId: { $exists: false }, vendorEmail: scope.sellerEmail });
  }
  return branches;
}

/**
 * Store-owned rows that carry no legacy `vendorEmail` field (inventory, variants, promo codes,
 * categories, subscriptions, …). Matching both BSON shapes is still required.
 */
export function storeIdOnlyFilter(scope: SellerScope): Record<string, unknown> {
  return scope.storeIds.length > 0
    ? { storeId: storeIdIn(scope) }
    : { _id: { $in: [] } };
}

/**
 * Store-owned rows. The `vendorEmail` fallback applies **only** when `storeId` is absent/null,
 * never to a row that explicitly belongs to a different store.
 */
export function storeScopedFilter(scope: SellerScope): Record<string, unknown> {
  const branches = storeBranches(scope);
  return branches.length > 0 ? { $or: branches } : { _id: { $in: [] } };
}

/**
 * Products also carry a deprecated `vendorId` string. It is only a fallback for rows without a
 * store, so it can never pull in another seller's store-owned product.
 */
export function productScopedFilter(scope: SellerScope): Record<string, unknown> {
  const branches: Record<string, unknown>[] = [];
  if (scope.storeIds.length > 0) {
    branches.push({ storeId: storeIdIn(scope) });
  }

  const noStoreId = { $or: [{ storeId: null }, { storeId: { $exists: false } }] };
  const vendorIdMatches = {
    $or: [
      { vendorId: null },
      { vendorId: { $exists: false } },
      // `Product.vendorId` is declared as a string, so match the hex form only.
      { vendorId: scope.sellerIdString },
    ],
  };

  if (scope.sellerEmail) {
    // The legacy email fallback never overrides a vendorId that points at another seller.
    branches.push({
      $and: [
        noStoreId,
        { vendorEmail: scope.sellerEmail },
        vendorIdMatches,
      ],
    });
  }
  // A product without a store is only provably the seller's through the deprecated
  // `vendorId` string; never match every store-less product by a null/missing vendorId.
  branches.push({
    $and: [noStoreId, { vendorId: scope.sellerIdString }],
  });
  return { $or: branches };
}

/**
 * Delivery configs/attributions/fees store `vendorId` in addition to `storeId`. Since that
 * pointer is the seller themselves, the row is seller-owned regardless of whether the
 * deprecated `storeId` was backfilled.
 */
export function deliveryScopedFilter(scope: SellerScope): Record<string, unknown> {
  const branches: Record<string, unknown>[] = [];
  if (scope.storeIds.length > 0) {
    branches.push({ storeId: storeIdIn(scope) });
  }
  branches.push({ vendorId: { $in: [scope.sellerId, scope.sellerIdString] } });

  if (scope.sellerEmail) {
    branches.push({
      $and: [
        { $or: [{ storeId: null }, { storeId: { $exists: false } }] },
        { vendorEmail: scope.sellerEmail },
        {
          $or: [
            { vendorId: null },
            { vendorId: { $exists: false } },
            { vendorId: { $in: [scope.sellerId, scope.sellerIdString] } },
          ],
        },
      ],
    });
  }
  return { $or: branches };
}

/** Stores owned by the seller. A non-null `vendorId` for someone else is never matched. */
export function ownedStoreFilter(scope: SellerScope): Record<string, unknown> {
  const branches: Record<string, unknown>[] = [
    { vendorId: { $in: [scope.sellerId, scope.sellerIdString] } },
  ];
  if (scope.sellerEmail) {
    branches.push({ vendorId: null, vendorEmail: scope.sellerEmail });
    branches.push({ vendorId: { $exists: false }, vendorEmail: scope.sellerEmail });
  }
  return { $or: branches };
}

/** Own memberships in any store, plus every membership row in the seller's own stores. */
export function storeMemberOwnedFilter(scope: SellerScope): Record<string, unknown> {
  return {
    $or: [
      { storeId: storeIdIn(scope) },
      { userId: idForms(scope.sellerId) },
    ],
  };
}

/** Invitations addressed to, created by, or living inside the seller's stores. */
export function storeInvitationFilter(scope: SellerScope): Record<string, unknown> {
  const branches: Record<string, unknown>[] = [
    { storeId: storeIdIn(scope) },
    { invitedBy: idForms(scope.sellerId) },
  ];
  if (scope.sellerEmail) {
    branches.push({ email: scope.sellerEmail });
  }
  return { $or: branches };
}

/** Saved-product rows owned by the seller, or pointing at the seller's products. */
export function savedProductFilter(
  scope: SellerScope,
  productIds: Types.ObjectId[],
): Record<string, unknown> {
  const branches: Record<string, unknown>[] = [
    { userId: idForms(scope.sellerId) },
  ];
  if (productIds.length > 0) {
    branches.push({ productId: { $in: productIds } });
  }
  return { $or: branches };
}

/** Audit rows where the seller acted or one of their stores is the tenant. */
export function auditLogScopedFilter(scope: SellerScope): Record<string, unknown> {
  const branches: Record<string, unknown>[] = [
    { userId: idForms(scope.sellerId) },
    { storeId: storeIdIn(scope) },
  ];
  if (scope.sellerEmail) {
    branches.push({ actorEmail: scope.sellerEmail });
  }
  return { $or: branches };
}

export function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return Array.from(
    new Set(
      values
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter((value) => Boolean(value)),
    ),
  );
}

/** R2 namespaces that are provably owned by these stores. */
export function mediaPrefixesForStores(storeIdStrings: string[]): string[] {
  return storeIdStrings.flatMap((storeId) => [
    `store/${storeId}/`,
    `order-labels/${storeId}/`,
  ]);
}
