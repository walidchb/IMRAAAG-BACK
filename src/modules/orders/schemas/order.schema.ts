import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import type { StatusConfig } from '../../../common/constants/order-statuses.const';
import { OrderSource, ORDER_SOURCE_VALUES } from '../../../common/constants/order-sources.const';

export type OrderDocument = Order & Document;

@Schema()
export class Order {
  @Prop({ required: true, unique: true })
  orderNo: string;

  /** @deprecated Migration shim — use `storeId`. Retained until store-id migration completes. */
  @Prop({ required: true })
  vendorEmail: string;

  /** Canonical owner reference. Populated by backfill + dual-write during migration. */
  @Prop({ type: Types.ObjectId, ref: 'Store' })
  storeId?: Types.ObjectId;

  /** @deprecated Use `storeId` instead */
  @Prop({ type: Types.ObjectId, ref: 'Store' })
  storeId_vendorEmail?: Types.ObjectId;

  @Prop({ type: Date })
  date: Date;

  @Prop({ type: Date })
  createdAt: Date;

  @Prop()
  createdBy: string;

  /**
   * Sales channel. Server-set from the request context, never from the client: storefront
   * orders are `ONLINE`, dashboard-entered orders are `MANUAL`, and in-store sales are `POS`.
   * Defaults to `ONLINE` so every pre-POS document keeps its original meaning.
   */
  @Prop({ type: String, enum: ORDER_SOURCE_VALUES, default: OrderSource.ONLINE })
  source: string;

  /**
   * Client-generated idempotency key for cart checkout. Server-set from the (validated) DTO; a
   * replay of the same key returns the original order instead of creating a second COD order.
   * Absent on direct/POS/vendor orders, and the partial unique index excludes those documents.
   */
  @Prop({ type: String })
  clientRequestId?: string;

  @Prop({ type: Date })
  confirmedAt: Date;

  @Prop()
  confirmedBy: string;

  @Prop({ type: Date })
  dispatchedAt: Date;

  /**
   * Who dispatched the order — the acting team member's display label (`Name (email)`),
   * server-stamped from the session. Mirrors `confirmedBy` so the dashboard can show the
   * dispatcher without replaying the history array.
   */
  @Prop()
  dispatchedBy: string;

  @Prop({ type: Date })
  cancelledAt: Date;

  /** Who cancelled the order — server-stamped from the session, like `confirmedBy`. */
  @Prop()
  cancelledBy: string;

  @Prop()
  statusConfirmation: string;

  @Prop([
    {
      productId: { type: String },
      productName: { type: String, required: true },
      quantity: { type: Number, required: true },
      price: { type: Number, required: true },
      /**
       * Forward-only (D12, analytics Phase 2): the seller's pre-discount unit price at
       * order time — `variant.compareAtPrice` falling back to `product.originalPrice`.
       * Always written (even as `null` = no discount recorded) on new lines so its *presence*
       * marks coverage; never backfilled. The number the customer paid stays in `price`.
       * No `default` on purpose — a legacy line is identifiable by an absent field.
       */
      originalPrice: { type: Number },
      variantDetails: { type: String },
      weight: { type: Number },
      lineId: { type: String },
      variantId: { type: String },
      sku: { type: String },
      /** Present on a physical line that belongs to a Box; links it to `bundles[].contents[].lineId`. */
      bundleGroupId: { type: String },
      /** Reference unit price at purchase — kept only as history; the charge is the Box price. */
      bundleReferencePrice: { type: Number },
      variantSnapshot: {
        type: {
          options: {
            type: [
              {
                _id: false,
                optionKey: { type: String },
                optionName: { type: String },
                value: { type: String },
                valueName: { type: String },
              },
            ],
          },
          label: { type: String },
        },
        default: undefined,
      },
      image: { type: String },
    },
  ])
  items: Array<{
    productId: string;
    productName: string;
    quantity: number;
    price: number;
    /** Forward-only discount snapshot (D12) — `null` = no discount, absent = pre-cutover legacy line. */
    originalPrice?: number | null;
    variantDetails?: string;
    weight?: number;
    lineId?: string;
    variantId?: string;
    sku?: string;
    bundleGroupId?: string;
    bundleReferencePrice?: number;
    /** Structured replacement for matching on the `variantDetails` label. */
    variantSnapshot?: {
      options: Array<{
        optionKey: string;
        optionName: string;
        value: string;
        valueName: string;
      }>;
      label: string;
    };
    image?: string;
  }>;

  /**
   * Immutable Box snapshots — the commercial line the customer bought.
   *
   * `items[]` stays flat (one variant per entry, tagged with `bundleGroupId`) so the
   * reservation unique key, returns and ledger addressing are untouched (D1/C1/C2).
   * Later Box/product/variant edits, archives or deletes cannot change these snapshots.
   */
  @Prop([
    {
      bundleId: { type: String, required: true },
      bundleGroupId: { type: String, required: true },
      slug: { type: String },
      nameEn: { type: String, required: true },
      nameAr: { type: String, required: true },
      nameFr: { type: String, required: true },
      image: { type: String },
      price: { type: Number, required: true },
      requiredQuantity: { type: Number, required: true },
      quantity: { type: Number, required: true },
      lineTotal: { type: Number, required: true },
      referenceTotal: { type: Number, required: true },
      savings: { type: Number, required: true },
      contents: [
        {
          _id: false,
          lineId: { type: String, required: true },
          productId: { type: String },
          variantId: { type: String },
          productName: { type: String, required: true },
          variantLabel: { type: String },
          sku: { type: String },
          image: { type: String },
          quantityPerBox: { type: Number, required: true },
          referenceUnitPrice: { type: Number, required: true },
        },
      ],
    },
  ])
  bundles?: Array<{
    bundleId: string;
    bundleGroupId: string;
    slug?: string;
    nameEn: string;
    nameAr: string;
    nameFr: string;
    image?: string;
    price: number;
    requiredQuantity: number;
    quantity: number;
    lineTotal: number;
    referenceTotal: number;
    savings: number;
    contents: Array<{
      lineId: string;
      productId?: string;
      variantId?: string;
      productName: string;
      variantLabel?: string;
      sku?: string;
      image?: string;
      quantityPerBox: number;
      referenceUnitPrice: number;
    }>;
  }>;

  /**
   * Customer details. `name`/`phone`/`wilaya`/`commune` are enforced by the `pre('validate')`
   * hook below rather than by leaf-level `required` flags: a nested `required` function cannot
   * read the sibling `shippingMethod`, so it could not exempt `pickup` (POS) sales. The hook
   * reproduces the old behaviour exactly for every other shipping method.
   */
  @Prop({
    type: {
      name: { type: String },
      phone: { type: String },
      email: { type: String },
      wilaya: { type: String },
      commune: { type: String },
      address: { type: String },
      note: { type: String },
    },
  })
  customer: {
    name: string;
    phone: string;
    email: string;
    wilaya: string;
    commune: string;
    address: string;
    note?: string;
  };

  @Prop({ required: true })
  total: number;

  /**
   * POS sale-level pricing snapshot. Present only when the seller explicitly entered a
   * custom final price; absent on every other order and on all historical documents.
   *
   * `total` above is the amount actually charged (`= customFinalPrice` when this is present).
   * The difference is server-computed so it can never be supplied by a client.
   */
  @Prop({
    type: {
      subtotal: { type: Number, required: true },
      customFinalPrice: { type: Number, required: true },
      priceAdjustment: { type: Number, required: true },
    },
    _id: false,
    default: undefined,
  })
  pricing?: { subtotal: number; customFinalPrice: number; priceAdjustment: number } | null;

  /**
   * Immutable promo-code evidence (PROMO-CODES-IMPLEMENTATION-PLAN.md §4.2). Present only on
   * online orders that used a code. Editing or deleting the code never changes this snapshot.
   *
   * `usageState` is the idempotency latch for releasing a use: a successful creation sets
   * `consumed`, and cancel/delete flips it to `released` exactly once.
   */
  @Prop({
    type: {
      promoCodeId: { type: 'ObjectId', ref: 'PromoCode', required: true },
      code: { type: String, required: true },
      discountType: { type: String, required: true },
      discountValue: { type: Number, required: true },
      maxDiscountAmount: { type: Number, default: null },
      appliesTo: { type: String, required: true },
      productIds: { type: [String], default: [] },
      eligibleSubtotal: { type: Number, required: true },
      discountAmount: { type: Number, required: true },
      usageState: { type: String, enum: ['consumed', 'released'], required: true },
      appliedAt: { type: Date, required: true },
      releasedAt: { type: Date, default: null },
    },
    _id: false,
    default: undefined,
  })
  promo?: {
    promoCodeId: Types.ObjectId;
    code: string;
    discountType: 'percentage' | 'fixed';
    discountValue: number;
    maxDiscountAmount: number | null;
    appliesTo: 'all' | 'products';
    productIds: string[];
    eligibleSubtotal: number;
    discountAmount: number;
    usageState: 'consumed' | 'released';
    appliedAt: Date;
    releasedAt: Date | null;
  } | null;

  /** Order-level promo-code discount included in `total`; absent/0 = no code. */
  @Prop({ type: Number, default: 0 })
  discount?: number;

  @Prop({ type: Object, required: true })
  status: StatusConfig;

  @Prop({ default: 'COD' })
  paymentMethod: string;

  @Prop({ type: String, enum: ['stopdesk', 'home', 'pickup'], required: true })
  shippingMethod: string;

  @Prop()
  bureau: string;

  @Prop()
  shippingFee: number;

  @Prop()
  deliveryCompanyId: string;

  @Prop()
  deliveryParcelId: string;

  /**
   * The normalized carrier delivery status, denormalised from the parcel-status record so the
   * **orders list** can render a status chip without a join (roadmap §11.5).
   *
   * Optional and additive: it is absent on every order that has not been synced, and the UI
   * falls back to the `deliveryparcelstatuses` collection when it is missing or stale. It is
   * never required and never client-supplied.
   */
  @Prop()
  deliveryStatus?: string;

  @Prop()
  deliveryError: string;

  @Prop()
  stopDeskCode: string;

  /**
   * The DHD Delivery commune selection, required when dispatching via DHD (`deliveryCompanyId === 'dhd'`).
   *
   * The ECOTRACK/DHD API exposes no commune UUID, identifying communes by `{ nom, wilaya_id }`.
   * Preserved separately from `customer.wilaya` and `customer.commune` so the customer's canonical
   * platform address remains untouched.
   */
  @Prop({
    type: {
      name: { type: String, trim: true },
      wilayaId: { type: String, trim: true },
      postalCode: { type: String, trim: true, default: null },
      hasStopDesk: { type: Boolean, default: false },
      selectedAt: { type: Date, default: null },
      selectedBy: { type: String, default: null },
    },
    _id: false,
    default: null,
  })
  dhdCommune?: {
    name: string;
    wilayaId: string;
    postalCode?: string | null;
    hasStopDesk?: boolean;
    selectedAt?: Date | null;
    selectedBy?: string | null;
  } | null;

  /**
   * The Noest Express commune selection, used when dispatching via Noest
   * (`deliveryCompanyId === 'noest'`).
   *
   * Noest identifies communes by `{ nom, wilaya_id }` and publishes no commune UUID, so only the
   * name and the numeric wilaya are sent. No `hasStopDesk` field: Noest exposes no per-commune
   * stop-desk capability. Preserved separately from `customer.wilaya`/`customer.commune` so the
   * customer's canonical platform address remains untouched.
   */
  @Prop({
    type: {
      name: { type: String, trim: true },
      wilayaId: { type: String, trim: true },
      postalCode: { type: String, trim: true, default: null },
      selectedAt: { type: Date, default: null },
      selectedBy: { type: String, default: null },
    },
    _id: false,
    default: null,
  })
  noestCommune?: {
    name: string;
    wilayaId: string;
    postalCode?: string | null;
    selectedAt?: Date | null;
    selectedBy?: string | null;
  } | null;

  @Prop({ type: Date })
  updatedAt: Date;

  @Prop({ type: Boolean, default: false })
  isDeleted: boolean;

  @Prop({ type: Date })
  deletedAt: Date;

  @Prop({ type: Boolean, default: false })
  isArchived: boolean;

  @Prop({ type: Date, default: null })
  archivedAt: Date | null;

  @Prop({ type: String, default: null })
  archivedBy: string | null;

  @Prop({
    type: {
      reservedAt: { type: Date },
      releasedAt: { type: Date },
      fulfilledAt: { type: Date },
      receivedAt: { type: Date },
    },
    default: () => ({}),
  })
  inventoryState: {
    reservedAt?: Date | null;
    releasedAt?: Date | null;
    fulfilledAt?: Date | null;
    receivedAt?: Date | null;
  };

  @Prop([
    {
      status: { type: Object },
      date: { type: Date },
      user: { type: String },
    },
  ])
  history: Array<{ status: StatusConfig; date: Date; user: string }>;
}

export const OrderSchema = SchemaFactory.createForClass(Order);

/**
 * Enforces the customer contact fields for every shipped order while leaving a `pickup`
 * (in-store/POS) sale free to be anonymous.
 *
 * This replaces the leaf-level `required: true` flags that used to sit on the nested paths:
 * those could not see `shippingMethod` (a nested `required` function binds to the value's own
 * subdocument, not the root document), so they could not carve out an exception. The rule is
 * otherwise identical — a present `customer` on a non-pickup order still needs name, phone,
 * wilaya and commune — and it fires only when `customer` is present, so the historical
 * "no customer at all" documents that already validated keep doing so.
 */
OrderSchema.pre('validate', function () {
  const self = this as any;
  const customer = self.customer;
  if (customer && self.shippingMethod !== 'pickup') {
    if (!customer.name) self.invalidate('customer.name', 'Customer name is required');
    if (!customer.phone) self.invalidate('customer.phone', 'Customer phone is required');
    if (!customer.wilaya) self.invalidate('customer.wilaya', 'Customer wilaya is required');
    if (!customer.commune) self.invalidate('customer.commune', 'Customer commune is required');
  }
});

OrderSchema.index({ orderNo: 1 });
OrderSchema.index({ vendorEmail: 1 });
OrderSchema.index({ storeId: 1 });
OrderSchema.index({ source: 1 });
OrderSchema.index({ 'status.slug': 1 });
OrderSchema.index({ createdAt: -1 });
OrderSchema.index({ isDeleted: 1 });
OrderSchema.index({ 'customer.phone': 1 });
// Box delete guard: "does any active order reference this Box?" and order-detail lookups.
OrderSchema.index({ 'bundles.bundleId': 1 });
// Vendor order-list hot read: session storeId + soft-delete flag, ordered newest first
// (the `find()` default sort, `orders.service.ts`). One compound instead of three separate
// single-field indexes means the scan never falls back to fetching the whole store's orders
// to sort/filter in memory (Phase 8, LO-5). `_id` ties `createdAt` for stable pagination.
OrderSchema.index({ storeId: 1, isDeleted: 1, createdAt: -1, _id: -1 });
// Archive-aware hot reads: the active list excludes archived rows, the archived view
// lists only archived rows ordered by their archive date.
OrderSchema.index({ storeId: 1, isDeleted: 1, isArchived: 1, createdAt: -1, _id: -1 });
OrderSchema.index({ storeId: 1, isDeleted: 1, isArchived: 1, archivedAt: -1, _id: -1 });
// Team analytics cohort: a store's orders scanned by confirmation date.
OrderSchema.index({ storeId: 1, confirmedAt: -1 });
// Cart idempotency: one order per (store, client key). Partial so the many legacy/direct/POS
// documents without a key never collide on the missing field. `storeId` is a Mixed path under
// this build, so the service queries it with an explicit `Types.ObjectId`.
OrderSchema.index(
  { storeId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } },
);
// Promo usage reconciliation / history lookups.
OrderSchema.index({ storeId: 1, 'promo.promoCodeId': 1 });
