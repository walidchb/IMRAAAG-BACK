import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, SchemaTypes, Types } from 'mongoose';
import type {
  StorefrontConfigPayload,
  StorefrontMode,
} from '../storefront.constants';

export type StorefrontConfigDocument = StorefrontConfig & Document;

/**
 * One storefront configuration row per store (`storefrontconfigs` collection).
 * Missing row = implicit `default` mode with no published configuration.
 *
 * The `draft`/`published`/`previousPublished` payloads are validated by the pure
 * `validateStorefrontConfig` grammar before they ever reach this document; they are stored as
 * `Mixed` because the payload is a versioned discriminated union rather than a flat schema.
 *
 * `storeId` uses `SchemaTypes.ObjectId` explicitly (not `Types.ObjectId` inside `@Prop`), and
 * a unit test asserts the compiled schema path is an ObjectId — under this Mongoose/Nest build
 * the object form can silently compile to a `Mixed` path, which would disable casting.
 */
@Schema({ timestamps: true })
export class StorefrontConfig {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Store', required: true })
  storeId: Types.ObjectId;

  @Prop({ type: String, enum: ['default', 'custom'], default: 'default' })
  mode: StorefrontMode;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  draft: StorefrontConfigPayload | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  published: StorefrontConfigPayload | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  previousPublished: StorefrontConfigPayload | null;

  @Prop({ type: Number, default: 0, min: 0 })
  draftRevision: number;

  @Prop({ type: Number, default: null, min: 0 })
  publishedRevision: number | null;

  @Prop({ type: Date, default: null })
  draftUpdatedAt: Date | null;

  @Prop({ type: String, default: null })
  draftUpdatedBy: string | null;

  @Prop({ type: Date, default: null })
  publishedAt: Date | null;

  @Prop({ type: String, default: null })
  publishedBy: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export const StorefrontConfigSchema = SchemaFactory.createForClass(StorefrontConfig);

StorefrontConfigSchema.index({ storeId: 1 }, { unique: true, name: 'storefront_config_store_unique' });
