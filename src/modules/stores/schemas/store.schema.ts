import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import * as mongoose from 'mongoose';

export interface StorePhoneContact {
  phone: string;
  label: string;
  whatsapp: boolean;
}

const StorePhoneContactSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, trim: true },
    label: { type: String, default: '', trim: true },
    whatsapp: { type: Boolean, default: false },
  },
  { _id: false },
);
import {
  StoreAdminStatus,
  StoreOwnerStatus,
  StoreStatus,
} from './store-status.enum';

export type StoreDocument = Store & Document;

@Schema({ timestamps: true })
export class Store {
  @Prop({ type: Types.ObjectId, ref: 'User' })
  vendorId: Types.ObjectId;

  @Prop({ required: true, lowercase: true, trim: true })
  vendorEmail: string;

  @Prop({ required: true, trim: true, unique: true })
  storeName: string;

  /** @deprecated Use `storeId` instead */
  @Prop({ type: Types.ObjectId, ref: 'Store' })
  storeId?: Types.ObjectId;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  storeSlug: string;

  /**
   * Stable, host-safe public subdomain under the platform root (e.g. "zainab").
   * Deliberately separate from `storeSlug`: storeSlug is regenerated when the
   * store name changes, while the public storefront address must remain stable.
   * Nullable for legacy documents and stores that have not completed migration.
   */
  @Prop({ lowercase: true, trim: true, maxlength: 30 })
  subdomain?: string;

  // Optional: only `storeName`, `storeSlug` (derived from the name) and the contact
  // identity (`vendorEmail`) are mandatory. Every other attribute - description, logo,
  // cover, location, socials - is optional.
  @Prop()
  description: string;

  @Prop()
  storeLogo: string;

  /**
   * Square PNG icon derived from `storeLogo` at upload time. Search engines only support
   * raster favicons (PNG/ICO/JPEG/GIF/BMP/PPM/TIFF), so the display logo stays WebP while
   * this field points at the `-favicon.png` derivative used for the tab icon. Optional:
   * absent for legacy logos until the backfill runs, and the storefront falls back to the
   * marketplace icon.
   */
  @Prop()
  storeLogoIcon?: string;

  @Prop()
  coverImage: string;

  /**
   * Optional custom image for the synthetic Boxes category card on the public storefront.
   * Null/absent means the original gradient + Package icon design remains.
   */
  @Prop({ type: String, default: null })
  boxesCategoryImage?: string | null;

  @Prop()
  contactEmail: string;

  @Prop()
  contactPhone: string;

  @Prop({ type: [String], default: [] })
  contactPhones: string[];

  /**
   * Structured phone entries: phone + optional free-text service label + WhatsApp flag.
   * `contactPhone` / `contactPhones` remain the legacy string mirrors (first entry / the rest).
   */
  @Prop({ type: [StorePhoneContactSchema], default: [] })
  phoneContacts: StorePhoneContact[];

  @Prop()
  wilaya: string;

  @Prop()
  commune: string;

  /** Full physical street address, as entered by the vendor in a single free-text line. */
  @Prop()
  streetAddress?: string;

  /** Optional Google Maps link to the physical store location. Never generated server-side. */
  @Prop()
  googleMapsUrl?: string;

  @Prop({ type: [String], default: [] })
  categories: string[];

  @Prop()
  tagline: string;

  @Prop({ type: Object, default: {} })
  socialMedia: Record<string, string>;

  /**
   * Legacy, denormalised mirror of `ownerStatus` + `adminStatus`.
   *
   * Kept for older API clients and existing queries. It is never accepted from a request
   * and is not the availability source of truth; see `store-availability.ts`.
   */
  @Prop({ type: String, default: StoreStatus.ACTIVE, enum: Object.values(StoreStatus) })
  status: StoreStatus;

  /** Seller's own decision: may the store operate at all? */
  @Prop({
    type: String,
    default: StoreOwnerStatus.ENABLED,
    enum: Object.values(StoreOwnerStatus),
  })
  ownerStatus: StoreOwnerStatus;

  @Prop({ type: Date, default: null })
  ownerStatusChangedAt?: Date | null;

  /** Platform decision: may this store operate on IMRAAAH? */
  @Prop({
    type: String,
    default: StoreAdminStatus.ACTIVE,
    enum: Object.values(StoreAdminStatus),
  })
  adminStatus: StoreAdminStatus;

  /** Human explanation shown to the seller when an admin suspends the store. */
  @Prop({ type: String, default: null, maxlength: 500 })
  adminStatusReason?: string | null;

  @Prop({ type: Date, default: null })
  adminStatusChangedAt?: Date | null;

  @Prop({ type: Types.ObjectId, ref: 'Admin', default: null })
  adminStatusChangedBy?: Types.ObjectId | null;

  /** Denormalised actor label so the admin/seller UI needs no extra join. */
  @Prop({ type: String, default: null })
  adminStatusChangedByEmail?: string | null;

  /**
   * Per-store rollout switch for variant inventory.
   *
   * `false` for every existing store, so nothing changes until a vendor opts in. This is not
   * the per-product variant mode or a per-product stock source: with inventory enabled the
   * whole store's stock is managed through the inventory module. (The old `hasVariants`
   * field that used to select a stock source per product is gone - every product is a
   * variant product now.)
   */
  @Prop({ default: false })
  inventoryEnabled: boolean;

  /** @deprecated Use `wilaya` and `commune` root-level fields instead */
  @Prop({
    type: {
      street: String,
      city: String,
      state: String,
      country: String,
      postalCode: String
    }
  })
  address: {
    street?: string;
    city?: string;
    state?: string;
    country?: string;
    postalCode?: string;
  };

  @Prop({ default: 0 })
  totalProducts: number;

  @Prop({ default: 0 })
  totalOrders: number;

  /**
   * Barcode/SKU plan (Phase 1): monotonic source for collision-free EAN-13 barcode bodies.
   *
   * Advanced with an atomic `$inc` each time a barcode is generated for this store, so two
   * concurrent generations can never share a body. Defaults to 0, which is why every existing
   * store needs no migration - the first generated barcode simply gets body `0000000001`.
   * Nothing reads this field until Phase 3.
   */
  @Prop({ default: 0 })
  barcodeSeq: number;
}

export const StoreSchema = SchemaFactory.createForClass(Store);

// Indexes
StoreSchema.index({ storeName: 'text', description: 'text' });
StoreSchema.index({ storeName: 1 });
StoreSchema.index({ storeSlug: 1 });
StoreSchema.index({ vendorEmail: 1 });
StoreSchema.index({ vendorId: 1 });
StoreSchema.index({ status: 1 });
StoreSchema.index({ ownerStatus: 1, adminStatus: 1 });
StoreSchema.index({ adminStatus: 1, createdAt: -1 });

// A partial unique index (not `unique: true` on the @Prop) so the many legacy documents
// without a subdomain remain valid while actual strings stay unique platform-wide.
StoreSchema.index(
  { subdomain: 1 },
  {
    unique: true,
    partialFilterExpression: { subdomain: { $type: 'string' } },
    name: 'store_subdomain_unique',
  },
);
