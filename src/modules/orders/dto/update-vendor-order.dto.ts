import { Allow } from 'class-validator';
import { UpdateOrderDto } from './update-order.dto';

export class UpdateVendorOrderDto extends UpdateOrderDto {
  /** The storefront echoes the order verbatim. Ownership is resolved server-side, so
   *  this field is accepted for validation but stripped by the controller before update. */
  @Allow()
  storeId?: string;

  @Allow()
  id?: string;

  @Allow()
  orderNo?: string;

  @Allow()
  _id?: string;

  @Allow()
  deliveryParcelId?: string;

  @Allow()
  deliveryError?: string;

  @Allow()
  updatedAt?: string;

  /** The sales channel (ONLINE/POS/MANUAL) is server-assigned at creation. The dashboards
   *  echo the order verbatim, so it is accepted for validation but stripped before update �?"
   *  a caller can never relabel an order's channel. */
  @Allow()
  source?: string;

  /**
   * Server-stamped audit fields echoed back by the dashboard. Accepted so the verbatim echo
   * does not fail whitelist validation, then stripped by the controller: attribution is
   * always resolved from the session (`confirmedBy`, `dispatchedBy`, `cancelledBy`, history).
   */
  @Allow()
  dispatchedBy?: string;

  @Allow()
  cancelledAt?: string;

  @Allow()
  cancelledBy?: string;

  @Allow()
  isArchived?: boolean;

  @Allow()
  archivedAt?: string | null;

  @Allow()
  archivedBy?: string | null;

  @Allow()
  deliveryStatus?: string;

  /**
   * Promo-code evidence echoed back by the dashboard (it renders the stored order verbatim).
   * Server-owned and immutable: the update whitelist in `OrdersService` never reads these, so
   * accepting them here only keeps a promo order's edit from failing `forbidNonWhitelisted`.
   * `promo`/`discount` are deliberately NOT in `ORDERS_UPDATEABLE_FIELDS`.
   */
  @Allow()
  promo?: unknown;

  @Allow()
  discount?: number;
}
