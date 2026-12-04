import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type SellerDeletionJobDocument = SellerDeletionJob & Document;

export const SELLER_DELETION_JOB_STATUSES = [
  'in_progress',
  'storage_pending',
  'completed',
  'failed',
] as const;

export type SellerDeletionJobStatus = (typeof SELLER_DELETION_JOB_STATUSES)[number];

@Schema({ _id: false })
export class SellerDeletionJobStep {
  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, required: true })
  status: string;

  @Prop({ type: Number, default: 0 })
  deleted?: number;

  @Prop({ type: Date, default: null })
  at?: Date | null;

  @Prop({ type: String, default: null })
  error?: string | null;
}

export const SellerDeletionJobStepSchema =
  SchemaFactory.createForClass(SellerDeletionJobStep);

/**
 * Internal operational metadata for the irreversible seller purge.
 *
 * One job per seller is the concurrency lock (`unique { sellerId }`). The row is kept after
 * completion as a tombstone so a replay can answer idempotently and an operator can audit what
 * happened; it is not seller business data.
 */
@Schema({ timestamps: true, collection: 'sellerdeletionjobs' })
export class SellerDeletionJob {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  sellerId: Types.ObjectId;

  @Prop({ type: String, required: true })
  sellerEmail: string;

  @Prop({ type: String, enum: SELLER_DELETION_JOB_STATUSES, default: 'in_progress' })
  status: SellerDeletionJobStatus;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ type: String, default: null })
  startedByAdminId?: string | null;

  @Prop({ type: String, default: null })
  startedByAdminEmail?: string | null;

  /** Resolved once, then reused on every retry. Both id shapes are stored as strings. */
  @Prop({ type: [String], default: [] })
  storeIds: string[];

  @Prop({ type: Object, default: {} })
  scopeCounts: Record<string, number>;

  @Prop({ type: [SellerDeletionJobStepSchema], default: [] })
  steps: SellerDeletionJobStep[];

  @Prop({ type: Number, default: 0 })
  attempts: number;

  @Prop({ type: String, default: null })
  lastError?: string | null;

  @Prop({ type: String, default: null })
  reason?: string | null;
}

export const SellerDeletionJobSchema =
  SchemaFactory.createForClass(SellerDeletionJob);

SellerDeletionJobSchema.index({ status: 1, updatedAt: -1 });
