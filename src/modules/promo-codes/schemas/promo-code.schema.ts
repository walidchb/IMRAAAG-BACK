import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type PromoCodeDocument = PromoCode & Document;

/**
 * Order-level discount code (PROMO-CODES-IMPLEMENTATION-PLAN.md §4.1).
 *
 * Distinct from product/variant promo periods: a promo code discounts the whole order's
 * eligible subtotal after line prices are resolved, and never touches product fields.
 *
 * `storeId` uses the string `'ObjectId'` type form deliberately: the `Types.ObjectId`
 * object form can compile to a Mixed path under this Mongoose/Nest build, which would stop
 * casting. Queries still pass a real `Types.ObjectId` so the behaviour is identical either way.
 */
@Schema({ timestamps: true })
export class PromoCode {
  @Prop({ type: 'ObjectId', ref: 'Store', required: true, index: true })
  storeId: Types.ObjectId;

  /** Display form. Stored uppercased/trimmed; identical to `codeNormalized`. */
  @Prop({ required: true, trim: true, uppercase: true })
  code: string;

  /** Canonical matching key (case/whitespace normalized). */
  @Prop({ required: true, trim: true })
  codeNormalized: string;

  @Prop({ type: String, default: null, maxlength: 500 })
  description?: string | null;

  @Prop({ type: String, required: true, enum: ['percentage', 'fixed'] })
  discountType: 'percentage' | 'fixed';

  /** Percentage `1..100`; fixed integer DZD `>= 1`. */
  @Prop({ type: Number, required: true, min: 1 })
  discountValue: number;

  /** Percentage only: cap on the computed discount. */
  @Prop({ type: Number, default: null, min: 1 })
  maxDiscountAmount?: number | null;

  @Prop({ type: String, required: true, enum: ['all', 'products'] })
  appliesTo: 'all' | 'products';

  @Prop({ type: [{ type: 'ObjectId', ref: 'Product' }], default: [] })
  productIds: Types.ObjectId[];

  @Prop({ type: Date, required: true })
  startsAt: Date;

  @Prop({ type: Date, required: true })
  endsAt: Date;

  @Prop({ type: Boolean, default: true })
  isEnabled: boolean;

  /** `null` = unlimited. Consumed only by a successfully created order. */
  @Prop({ type: Number, default: null, min: 1 })
  maxUses?: number | null;

  @Prop({ type: Number, default: 0, min: 0 })
  usedCount: number;

  @Prop({ type: String, default: null })
  createdBy?: string | null;

  @Prop({ type: String, default: null })
  updatedBy?: string | null;

  @Prop({ type: Boolean, default: false })
  isDeleted: boolean;

  @Prop({ type: Date, default: null })
  deletedAt?: Date | null;

  @Prop({ type: String, default: null })
  deletedBy?: string | null;
}

export const PromoCodeSchema = SchemaFactory.createForClass(PromoCode);

// One live code per store, case-insensitively normalized. Partial so a soft-deleted row never
// blocks recreating the same code.
PromoCodeSchema.index(
  { storeId: 1, codeNormalized: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);
PromoCodeSchema.index({ storeId: 1, isDeleted: 1, createdAt: -1, _id: -1 });
PromoCodeSchema.index({ storeId: 1, codeNormalized: 1, isDeleted: 1 });
