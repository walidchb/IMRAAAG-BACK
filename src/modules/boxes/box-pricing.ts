/**
 * Pure Box pricing/availability math.
 *
 * All of it is deterministic so the builder, the cart quote and order creation can share the
 * same rules and never disagree (plan §3.3.2 / §6). No I/O, no mongoose, no state.
 */

export interface BoxUnitAvailability {
  unitPrice: number;
  available: number;
  /** Optional identity/constraint metadata; legacy callers may omit it. */
  variantId?: string;
  productId?: string;
  isActive?: boolean;
  isDeleted?: boolean;
  isDisabled?: boolean;
  isAvailable?: boolean;
  productPublished?: boolean;
  productArchived?: boolean;
  productDisabled?: boolean;
}

export interface BoxSelectionInput {
  variantId: string;
  quantity: number;
}

export interface BoxPricingConstraints {
  /** Default `true` (existing Boxes). `false` limits each Box to one unit per product. */
  allowSameProduct?: boolean;
  /** Optional per-product cap; a positive integer tighter than `requiredQuantity`. */
  maxPerProduct?: number | null;
}

export interface BoxPricingBox extends BoxPricingConstraints {
  price: number;
  requiredQuantity: number;
  allowDuplicates: boolean;
}

export interface BoxPricingEligibilityEntry {
  productId: string;
  storeId: string;
  isActive: boolean;
  isDeleted: boolean;
  productPublished: boolean;
  productArchived: boolean;
}

export type BoxSelectionIssueCode =
  | 'BOX_NOT_FOUND'
  | 'BOX_NOT_ACTIVE'
  | 'BOX_ARCHIVED'
  | 'BOX_STORE_MISMATCH'
  | 'BOX_SELECTION_INVALID'
  | 'BOX_SELECTION_UNAVAILABLE';

function aggregateQuantities(
  selections: BoxSelectionInput[],
): Map<string, number> {
  const byVariant = new Map<string, number>();
  for (const selection of selections) {
    byVariant.set(
      selection.variantId,
      (byVariant.get(selection.variantId) ?? 0) + selection.quantity,
    );
  }
  return byVariant;
}

/**
 * How many complete Boxes a set of variant balances can supply (D5).
 *
 * - duplicates allowed: `floor(Σ available / requiredQuantity)`.
 * - duplicates disallowed: the `requiredQuantity`-th largest availability (0 when fewer
 *   than `requiredQuantity` variants have any stock). A variant contributes at most one
 *   unit per Box, so the cheapest way to fill a Box is to pick distinct variants.
 */
export function availableBoxes(
  availabilities: number[],
  requiredQuantity: number,
  allowDuplicates: boolean,
): number {
  const quantity = normalizedRequiredQuantity(requiredQuantity);
  if (quantity <= 0) return 0;
  const positive = availabilities.map((a) =>
    Number.isFinite(a) ? Math.max(0, Math.floor(a)) : 0,
  );

  if (allowDuplicates) {
    const total = positive.reduce((sum, a) => sum + a, 0);
    return Math.floor(total / quantity);
  }

  const sorted = positive.sort((a, b) => b - a);
  if (sorted.length < quantity) return 0;
  return Math.max(0, sorted[quantity - 1]);
}

/** Whole positive Box size; 0 when the input is invalid (defensive against bad callers/docs). */
function normalizedRequiredQuantity(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

function normalizedAvailable(unit: BoxUnitAvailability): number {
  return Number.isFinite(unit.available)
    ? Math.max(0, Math.floor(unit.available))
    : 0;
}

/**
 * Whether a unit may appear in a customer-purchasable composition.
 * Disabled/deleted/inactive/archived or out-of-stock units are excluded.
 */
function isPurchasableUnit(unit: BoxUnitAvailability): boolean {
  if (!Number.isFinite(unit.unitPrice) || unit.unitPrice < 0) return false;
  if (unit.isDisabled === true || unit.productDisabled === true) return false;
  if (unit.isActive === false || unit.isDeleted === true) return false;
  if (unit.isAvailable === false) return false;
  if (unit.productArchived === true || unit.productPublished === false) {
    return false;
  }
  return normalizedAvailable(unit) > 0;
}

function effectiveProductLimit(
  requiredQuantity: number,
  constraints?: BoxPricingConstraints,
): number {
  const quantity = Math.max(1, normalizedRequiredQuantity(requiredQuantity));
  if (constraints?.allowSameProduct === false) return 1;
  const max = constraints?.maxPerProduct;
  if (typeof max === 'number' && Number.isFinite(max) && max >= 1) {
    return Math.min(quantity, Math.floor(max));
  }
  return quantity;
}

interface BoxProductGroup {
  bestPrefix: number[];
  worstPrefix: number[];
}

function buildProductGroups(
  units: BoxUnitAvailability[],
  requiredQuantity: number,
  allowDuplicates: boolean,
  constraints?: BoxPricingConstraints,
): BoxProductGroup[] {
  const quantity = normalizedRequiredQuantity(requiredQuantity);
  if (quantity <= 0) return [];
  const productCap = effectiveProductLimit(quantity, constraints);
  const byProduct = new Map<string, number[]>();
  let index = 0;

  for (const unit of units ?? []) {
    const unitIndex = index;
    index += 1;
    if (!isPurchasableUnit(unit)) continue;
    const productKey =
      typeof unit.productId === 'string' && unit.productId.trim().length > 0
        ? unit.productId
        : `__product_${unitIndex}`;
    const available = normalizedAvailable(unit);
    const variantCap = allowDuplicates ? Math.min(available, quantity) : 1;
    const cap = Math.min(variantCap, productCap);
    const prices = byProduct.get(productKey) ?? [];
    for (let i = 0; i < cap; i += 1) prices.push(unit.unitPrice);
    byProduct.set(productKey, prices);
  }

  const groups: BoxProductGroup[] = [];
  for (const prices of byProduct.values()) {
    if (prices.length === 0) continue;
    const ascending = [...prices].sort((a, b) => a - b).slice(0, productCap);
    const descending = [...prices].sort((a, b) => b - a).slice(0, productCap);
    const bestPrefix = [0];
    const worstPrefix = [0];
    for (const price of ascending) {
      bestPrefix.push(bestPrefix[bestPrefix.length - 1] + price);
    }
    for (const price of descending) {
      worstPrefix.push(worstPrefix[worstPrefix.length - 1] + price);
    }
    groups.push({ bestPrefix, worstPrefix });
  }
  return groups;
}

function extremeReferenceTotal(
  units: BoxUnitAvailability[],
  requiredQuantity: number,
  allowDuplicates: boolean,
  direction: 'best' | 'worst',
  constraints?: BoxPricingConstraints,
): number | null {
  const quantity = normalizedRequiredQuantity(requiredQuantity);
  if (quantity <= 0) return null;
  const groups = buildProductGroups(
    units,
    quantity,
    allowDuplicates,
    constraints,
  );
  let dp: Array<number | null> = new Array(quantity + 1).fill(null);
  dp[0] = 0;

  for (const group of groups) {
    const prefix = direction === 'best' ? group.bestPrefix : group.worstPrefix;
    const next: Array<number | null> = new Array(quantity + 1).fill(null);
    for (let used = 0; used <= quantity; used += 1) {
      const current = dp[used];
      if (current === null) continue;
      const maxTake = Math.min(prefix.length - 1, quantity - used);
      for (let take = 0; take <= maxTake; take += 1) {
        const candidate = current + prefix[take];
        const target = used + take;
        const existing = next[target];
        if (
          existing === null ||
          (direction === 'best' ? candidate < existing : candidate > existing)
        ) {
          next[target] = candidate;
        }
      }
    }
    dp = next;
  }

  return dp[quantity];
}

/** Cheapest valid `requiredQuantity`-unit composition; `null` when the Box cannot be filled. */
export function bestReferenceTotal(
  units: BoxUnitAvailability[],
  requiredQuantity: number,
  allowDuplicates: boolean,
  constraints?: BoxPricingConstraints,
): number | null {
  return extremeReferenceTotal(
    units,
    requiredQuantity,
    allowDuplicates,
    'best',
    constraints,
  );
}

/** Most expensive valid `requiredQuantity`-unit composition; `null` when the Box cannot be filled. */
export function worstReferenceTotal(
  units: BoxUnitAvailability[],
  requiredQuantity: number,
  allowDuplicates: boolean,
  constraints?: BoxPricingConstraints,
): number | null {
  return extremeReferenceTotal(
    units,
    requiredQuantity,
    allowDuplicates,
    'worst',
    constraints,
  );
}

/**
 * Maximum number of purchasable units a configuration can contribute (used for publishability
 * without requiring stock). Returns a value capped at `requiredQuantity`.
 */
export function maxReachableQuantity(
  units: BoxUnitAvailability[],
  requiredQuantity: number,
  allowDuplicates: boolean,
  constraints?: BoxPricingConstraints,
): number {
  const quantity = normalizedRequiredQuantity(requiredQuantity);
  if (quantity <= 0) return 0;
  const groups = buildProductGroups(units, quantity, allowDuplicates, constraints);
  let total = 0;
  for (const group of groups) {
    total += group.bestPrefix.length - 1;
    if (total >= quantity) return quantity;
  }
  return total;
}

/**
 * Constraint-aware available complete Box count for full unit records. Existing unconstrained
 * Boxes keep the legacy formula; product-limited Boxes use a capacity feasibility check.
 */
export function availableBoxesForUnits(
  units: BoxUnitAvailability[],
  requiredQuantity: number,
  allowDuplicates: boolean,
  constraints?: BoxPricingConstraints,
): number {
  const quantity = normalizedRequiredQuantity(requiredQuantity);
  if (quantity <= 0) return 0;
  const purchasable = (units ?? []).filter(isPurchasableUnit);
  if (purchasable.length === 0) return 0;

  const productCap = effectiveProductLimit(quantity, constraints);
  if (productCap >= quantity) {
    return availableBoxes(
      purchasable.map((unit) => normalizedAvailable(unit)),
      quantity,
      allowDuplicates,
    );
  }

  const byProduct = new Map<string, number[]>();
  let index = 0;
  for (const unit of purchasable) {
    const unitIndex = index;
    index += 1;
    const key =
      typeof unit.productId === 'string' && unit.productId.trim().length > 0
        ? unit.productId
        : `__product_${unitIndex}`;
    const list = byProduct.get(key) ?? [];
    list.push(normalizedAvailable(unit));
    byProduct.set(key, list);
  }

  const totalAvailable = purchasable.reduce(
    (sum, unit) => sum + normalizedAvailable(unit),
    0,
  );
  const upper = Math.floor(totalAvailable / quantity);
  const feasible = (boxes: number): boolean => {
    if (boxes <= 0) return true;
    let capacity = 0;
    for (const availabilities of byProduct.values()) {
      let variantCapacity = 0;
      for (const available of availabilities) {
        if (allowDuplicates) {
          const perBox = Math.min(available, quantity);
          variantCapacity += Math.min(available, boxes * perBox);
        } else {
          variantCapacity += Math.min(available, boxes);
        }
      }
      capacity += Math.min(boxes * productCap, variantCapacity);
    }
    return capacity >= boxes * quantity;
  };

  let low = 0;
  let high = upper;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (feasible(mid)) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Product-level quantity rule for a Box (defaults preserve legacy behaviour). */
export function productSelectionLimit(
  requiredQuantity: number,
  constraints?: BoxPricingConstraints,
): number {
  return effectiveProductLimit(requiredQuantity, constraints);
}

export function productSelectionExceeded(
  selections: BoxSelectionInput[],
  productIdByVariant: Map<string, string>,
  requiredQuantity: number,
  constraints?: BoxPricingConstraints,
): boolean {
  const quantity = normalizedRequiredQuantity(requiredQuantity);
  if (quantity <= 0) return false;
  const limit = effectiveProductLimit(quantity, constraints);
  if (limit >= quantity) return false;
  const byProduct = new Map<string, number>();
  for (const selection of selections ?? []) {
    const productId = productIdByVariant.get(selection.variantId);
    if (!productId) continue;
    byProduct.set(
      productId,
      (byProduct.get(productId) ?? 0) + (Number(selection.quantity) || 0),
    );
  }
  for (const quantity of byProduct.values()) {
    if (quantity > limit) return true;
  }
  return false;
}

/** Regular total of one Box's chosen composition. */
export function selectionReferenceTotal(
  selections: BoxSelectionInput[],
  unitPriceByVariant: Map<string, number>,
): number {
  let total = 0;
  for (const selection of selections) {
    const price = unitPriceByVariant.get(selection.variantId) ?? 0;
    total += price * (Number(selection.quantity) || 0);
  }
  return total;
}

/** Positive saving only; never a negative "discount" (plan §3.6). */
export function selectionSavings(referenceTotal: number, boxPrice: number): number {
  return Math.max(0, referenceTotal - boxPrice);
}

/**
 * How many Boxes exactly this composition can supply.
 *
 * `min(floor(available / requestedUnits))` per selected variant; 0 if any variant is
 * missing from the availability map or short. This is the number the cart stepper must
 * respect — it is *not* the best-composition figure shown on a listing card.
 */
export function selectionAvailableBoxes(
  selections: BoxSelectionInput[],
  availability: Map<string, number>,
): number {
  const byVariant = aggregateQuantities(selections);
  if (byVariant.size === 0) return 0;

  let boxes = Number.POSITIVE_INFINITY;
  for (const [variantId, quantity] of byVariant) {
    if (!Number.isFinite(quantity) || quantity <= 0) return 0;
    const available = availability.get(variantId) ?? 0;
    boxes = Math.min(boxes, Math.floor(available / quantity));
  }
  return Number.isFinite(boxes) ? Math.max(0, boxes) : 0;
}

/**
 * The single selection validator shared by the public validate endpoint, the cart and order
 * creation (plan §3.3.2). Returns issue codes, never throws.
 *
 * `mode` decides whether a product's publication matters: the public builder and the cart
 * both require published, non-archived products; `public` additionally requires the Box
 * itself to be published (already enforced by the loader).
 */
export function selectionIssues(params: {
  box: BoxPricingBox & {
    storeId: string;
    published: boolean;
    isArchived: boolean;
  };
  selections: BoxSelectionInput[];
  eligibility: Map<string, BoxPricingEligibilityEntry>;
  availability: Map<string, number>;
  storeId: string;
  mode: 'public' | 'cart';
}): BoxSelectionIssueCode[] {
  const { box, selections, eligibility, availability, storeId, mode } = params;
  const issues = new Set<BoxSelectionIssueCode>();

  if (box.isArchived) issues.add('BOX_ARCHIVED');
  if (!box.published) issues.add('BOX_NOT_ACTIVE');
  if (String(box.storeId) !== String(storeId)) issues.add('BOX_STORE_MISMATCH');

  const validShape =
    Array.isArray(selections) &&
    selections.length > 0 &&
    selections.length <= 50 &&
    selections.every(
      (s) =>
        typeof s.variantId === 'string' &&
        s.variantId.trim().length > 0 &&
        Number.isInteger(s.quantity) &&
        s.quantity >= 1 &&
        s.quantity <= 50,
    );
  if (!validShape) issues.add('BOX_SELECTION_INVALID');

  const byVariant = aggregateQuantities(selections ?? []);
  if (byVariant.size !== (selections ?? []).length) {
    // A repeated variant id is a forged/ambiguous selection.
    issues.add('BOX_SELECTION_INVALID');
  }

  const selectedQuantity = [...byVariant.values()].reduce((sum, q) => sum + q, 0);
  if (selectedQuantity !== box.requiredQuantity) {
    issues.add('BOX_SELECTION_INVALID');
  }

  if (!box.allowDuplicates) {
    for (const quantity of byVariant.values()) {
      if (quantity > 1) issues.add('BOX_SELECTION_INVALID');
    }
  }

  const productIdByVariant = new Map<string, string>();
  for (const [variantId, entry] of eligibility) {
    if (entry?.productId) productIdByVariant.set(variantId, entry.productId);
  }
  if (
    productSelectionExceeded(selections ?? [], productIdByVariant, box.requiredQuantity, {
      allowSameProduct: box.allowSameProduct,
      maxPerProduct: box.maxPerProduct,
    })
  ) {
    issues.add('BOX_SELECTION_INVALID');
  }

  for (const [variantId, quantity] of byVariant) {
    const entry = eligibility.get(variantId);
    if (!entry || entry.isDeleted || !entry.isActive) {
      issues.add('BOX_SELECTION_INVALID');
      continue;
    }
    if (String(entry.storeId) !== String(storeId)) {
      issues.add('BOX_STORE_MISMATCH');
    }
    if (entry.productArchived) issues.add('BOX_SELECTION_INVALID');
    if (mode === 'public' && !entry.productPublished) {
      issues.add('BOX_SELECTION_INVALID');
    }
    const available = availability.get(variantId) ?? 0;
    if (available < quantity) issues.add('BOX_SELECTION_UNAVAILABLE');
  }

  return [...issues];
}
