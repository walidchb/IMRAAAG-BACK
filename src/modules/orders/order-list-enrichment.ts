/**
 * Pure, read-only builder for the orders-list `enrichment` projection.
 *
 * The vendor orders list needs a carrier, localised wilaya/commune names and an advisory
 * commune-mapping status per row. Computing that in the browser forced a full commune-registry
 * download and a client-side re-implementation of the dispatch rules. This helper reproduces the
 * *existing* UI logic exactly (do not "improve" it) so the list can render from the `/orders`
 * response alone:
 *
 *   effectiveCompany  = order.deliveryCompanyId
 *                     ?? enabled attribution for the wilaya
 *                     ?? enabled default
 *                     ?? null
 *   resolveCommune    = match by _id | post_code | name within the order's wilaya
 *   selectionValid    = has a name AND its wilaya equals the order's wilaya
 *
 * This is **advisory UI state only**. The authoritative dispatch gate
 * (`DELIVERY_COMMUNE_NOT_MAPPED`) lives in the carrier handlers and remains untouched.
 */

export interface OrderEnrichmentLocalizedName {
  en: string;
  fr: string;
  ar: string;
}

export interface OrderEnrichmentCompanySetting {
  status: 'enabled' | 'disabled';
  isDefault: boolean;
}

/** The store's routing configuration, projected without any credentials. */
export interface OrderEnrichmentRouting {
  companies: Record<string, OrderEnrichmentCompanySetting>;
  attributions: Record<string, string>;
}

export interface OrderEnrichmentCommune {
  _id: string;
  wilaya_code: string;
  post_code: string;
  name: string;
  ar_name?: string | null;
  dhd_uuid?: string | null;
  noestexpress_uuid?: string | null;
}

export interface OrderEnrichmentWilaya {
  code: string;
  name: string;
  ar_name?: string | null;
}

export interface OrderEnrichmentProductName {
  en: string;
  fr: string;
  ar: string;
}

export interface OrderEnrichmentSelection {
  name: string;
  wilayaId: string;
  hasStopDesk?: boolean;
}

export interface OrderCommuneMappingEnrichment {
  carrier: 'dhd' | 'noest' | null;
  required: boolean;
  carrierCommuneName: string | null;
  selected: OrderEnrichmentSelection | null;
  needsMapping: boolean;
}

export interface OrderEnrichment {
  deliveryCompanyId: string | null;
  deliveryCompanyName: string | null;
  wilayaName: OrderEnrichmentLocalizedName | null;
  communeName: OrderEnrichmentLocalizedName | null;
  communeMapping: OrderCommuneMappingEnrichment;
  productNames?: Record<string, OrderEnrichmentProductName>;
}

/** The subset of an order this builder reads. Kept structural so callers need not hydrate. */
export interface OrderEnrichmentOrderInput {
  deliveryCompanyId?: string | null;
  shippingMethod?: string | null;
  customer?: { wilaya?: string | null; commune?: string | null } | null;
  dhdCommune?: {
    name?: string | null;
    wilayaId?: string | number | null;
    postalCode?: string | null;
    hasStopDesk?: boolean | null;
  } | null;
  noestCommune?: {
    name?: string | null;
    wilayaId?: string | number | null;
    postalCode?: string | null;
  } | null;
  items?: Array<{ productId?: string | null }> | null;
}

export interface OrderEnrichmentContext {
  routing: OrderEnrichmentRouting | null;
  communesByWilaya: Map<string, OrderEnrichmentCommune[]>;
  wilayas: OrderEnrichmentWilaya[];
  companyNames: Record<string, string>;
  productNames: Record<string, OrderEnrichmentProductName>;
}

function localizedName(
  name: string,
  arName?: string | null,
): OrderEnrichmentLocalizedName {
  return { en: name, fr: name, ar: arName || name };
}

function effectiveCompanyId(
  order: OrderEnrichmentOrderInput,
  routing: OrderEnrichmentRouting | null,
): string | null {
  if (order.deliveryCompanyId) return order.deliveryCompanyId;
  if (!routing) return null;

  const attributed = routing.attributions?.[order.customer?.wilaya || ''];
  if (attributed && routing.companies[attributed]?.status === 'enabled') {
    return attributed;
  }
  for (const [id, company] of Object.entries(routing.companies)) {
    if (company.isDefault && company.status === 'enabled') return id;
  }
  return null;
}

function resolveCommune(
  order: OrderEnrichmentOrderInput,
  communesByWilaya: Map<string, OrderEnrichmentCommune[]>,
): OrderEnrichmentCommune | null {
  const wilaya = order.customer?.wilaya;
  const commune = order.customer?.commune;
  if (!wilaya || !commune) return null;
  const list = communesByWilaya.get(String(wilaya)) || [];
  return (
    list.find(
      (c) =>
        String(c._id) === String(commune) ||
        c.post_code === commune ||
        c.name === commune,
    ) ?? null
  );
}

function normalizeSelection(
  selection:
    | {
        name?: string | null;
        wilayaId?: string | number | null;
        hasStopDesk?: boolean | null;
      }
    | null
    | undefined,
): OrderEnrichmentSelection | null {
  const name = typeof selection?.name === 'string' ? selection.name.trim() : '';
  if (!name) return null;
  return {
    name,
    wilayaId:
      selection?.wilayaId === null || selection?.wilayaId === undefined
        ? ''
        : String(selection.wilayaId),
    hasStopDesk: selection?.hasStopDesk === true,
  };
}

function isSelectionValid(
  order: OrderEnrichmentOrderInput,
  selection: OrderEnrichmentSelection | null,
): boolean {
  if (!selection?.name) return false;
  const selectionWilaya = Number(selection.wilayaId);
  const orderWilaya = Number(order.customer?.wilaya);
  if (!Number.isFinite(selectionWilaya) || !Number.isFinite(orderWilaya)) {
    return false;
  }
  return selectionWilaya === orderWilaya;
}

function buildMapping(
  order: OrderEnrichmentOrderInput,
  companyId: string | null,
  commune: OrderEnrichmentCommune | null,
): OrderCommuneMappingEnrichment {
  const carrier = companyId === 'dhd' || companyId === 'noest' ? companyId : null;
  const carrierCommuneName = carrier
    ? (carrier === 'dhd' ? commune?.dhd_uuid : commune?.noestexpress_uuid)?.trim() || null
    : null;

  if (!carrier) {
    return {
      carrier: null,
      required: false,
      carrierCommuneName: null,
      selected: null,
      needsMapping: false,
    };
  }

  const selected =
    carrier === 'dhd'
      ? normalizeSelection(order.dhdCommune)
      : normalizeSelection(order.noestCommune);
  const valid = isSelectionValid(order, selected);

  // The existing badge only warns for an order that explicitly carries the carrier id
  // (`isDhdDispatchable`/`isNoestDispatchable` return true otherwise). An attributed/default
  // carrier is shown, but it is not yet an explicit dispatch assignment, so it never warns.
  const explicitCarrier =
    order.deliveryCompanyId === 'dhd' || order.deliveryCompanyId === 'noest'
      ? order.deliveryCompanyId
      : null;
  const required = explicitCarrier === carrier;

  let needsMapping: boolean;
  if (carrier === 'dhd') {
    // Mirrors `isDhdDispatchable`: a valid selection is enough, except a stop-desk delivery
    // whose selected commune does not support it.
    needsMapping = required
      ? valid
        ? order.shippingMethod === 'stopdesk' && selected?.hasStopDesk !== true
        : !carrierCommuneName
      : false;
  } else {
    // Noest has no stop-desk rule; a valid selection or a registry mapping is enough.
    needsMapping = required ? !(valid || !!carrierCommuneName) : false;
  }

  return {
    carrier,
    required,
    carrierCommuneName,
    selected,
    needsMapping,
  };
}

/**
 * Builds one `enrichment` object per order, in the same order as the input page.
 * Pure: every external read arrives through `context`.
 */
export function buildOrderEnrichments(
  orders: OrderEnrichmentOrderInput[],
  context: OrderEnrichmentContext,
): OrderEnrichment[] {
  const wilayaByCode = new Map<string, OrderEnrichmentWilaya>();
  for (const wilaya of context.wilayas) {
    wilayaByCode.set(String(wilaya.code), wilaya);
  }

  return orders.map((order) => {
    // A pickup/POS sale is never handed to a courier: no carrier, no mapping warning.
    const companyId =
      order.shippingMethod === 'pickup'
        ? null
        : effectiveCompanyId(order, context.routing);
    const commune = resolveCommune(order, context.communesByWilaya);
    const wilaya = order.customer?.wilaya
      ? wilayaByCode.get(String(order.customer.wilaya)) ?? null
      : null;

    const productNames: Record<string, OrderEnrichmentProductName> = {};
    for (const item of order.items || []) {
      const productId = item?.productId;
      if (!productId) continue;
      const name = context.productNames[String(productId)];
      if (name) productNames[String(productId)] = name;
    }

    return {
      deliveryCompanyId: companyId,
      deliveryCompanyName: companyId
        ? context.companyNames[companyId] ?? companyId
        : null,
      wilayaName: wilaya ? localizedName(wilaya.name, wilaya.ar_name) : null,
      communeName: commune ? localizedName(commune.name, commune.ar_name) : null,
      communeMapping: buildMapping(order, companyId, commune),
      ...(Object.keys(productNames).length > 0 ? { productNames } : {}),
    };
  });
}
