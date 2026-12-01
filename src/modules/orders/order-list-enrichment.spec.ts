import {
  buildOrderEnrichments,
  OrderEnrichmentCommune,
  OrderEnrichmentRouting,
  OrderEnrichmentWilaya,
} from './order-list-enrichment';

const WILAYAS: OrderEnrichmentWilaya[] = [
  { code: '5', name: 'Batna', ar_name: 'باتنة' },
  { code: '16', name: 'Alger', ar_name: 'الجزائر' },
];

const COMMUNES: OrderEnrichmentCommune[] = [
  {
    _id: 'c-batna',
    wilaya_code: '5',
    post_code: '05000',
    name: 'Batna',
    ar_name: 'باتنة',
    dhd_uuid: 'Batna',
    noestexpress_uuid: 'Batna',
  },
  {
    _id: 'c-unmapped',
    wilaya_code: '5',
    post_code: '05001',
    name: 'Unmapped',
    ar_name: 'غير معيّن',
    dhd_uuid: null,
    noestexpress_uuid: null,
  },
];

const ROUTING: OrderEnrichmentRouting = {
  companies: {
    dhd: { status: 'enabled', isDefault: false },
    noest: { status: 'enabled', isDefault: true },
    'zr-express': { status: 'disabled', isDefault: false },
  },
  attributions: { '16': 'dhd' },
};

function context(overrides: Partial<Parameters<typeof buildOrderEnrichments>[1]> = {}) {
  return {
    routing: ROUTING,
    communesByWilaya: new Map<string, OrderEnrichmentCommune[]>([
      ['5', COMMUNES],
      ['16', []],
    ]),
    wilayas: WILAYAS,
    companyNames: { dhd: 'DHD', noest: 'Noest' },
    productNames: {
      'p-1': { en: 'Shoe', fr: 'Chaussure', ar: 'حذاء' },
    },
    ...overrides,
  };
}

function order(overrides: Record<string, any> = {}) {
  return {
    deliveryCompanyId: 'dhd',
    shippingMethod: 'home',
    customer: { wilaya: '5', commune: 'c-batna' },
    items: [{ productId: 'p-1' }],
    ...overrides,
  };
}

describe('buildOrderEnrichments', () => {
  it('maps a DHD order whose commune has a registry mapping (no warning)', () => {
    const [result] = buildOrderEnrichments([order()], context());
    expect(result.deliveryCompanyId).toBe('dhd');
    expect(result.deliveryCompanyName).toBe('DHD');
    expect(result.wilayaName).toEqual({ en: 'Batna', fr: 'Batna', ar: 'باتنة' });
    expect(result.communeName).toEqual({ en: 'Batna', fr: 'Batna', ar: 'باتنة' });
    expect(result.communeMapping).toMatchObject({
      carrier: 'dhd',
      required: true,
      carrierCommuneName: 'Batna',
      needsMapping: false,
    });
    expect(result.productNames).toEqual({ 'p-1': { en: 'Shoe', fr: 'Chaussure', ar: 'حذاء' } });
  });

  it('warns for a DHD order whose commune has no registry mapping', () => {
    const [result] = buildOrderEnrichments(
      [order({ customer: { wilaya: '5', commune: 'c-unmapped' } })],
      context(),
    );
    expect(result.communeMapping.carrierCommuneName).toBeNull();
    expect(result.communeMapping.needsMapping).toBe(true);
  });

  it('accepts a valid DHD selection even without a registry mapping', () => {
    const [result] = buildOrderEnrichments(
      [
        order({
          customer: { wilaya: '5', commune: 'c-unmapped' },
          dhdCommune: { name: 'Custom', wilayaId: '5', hasStopDesk: true },
        }),
      ],
      context(),
    );
    expect(result.communeMapping.selected).toEqual({
      name: 'Custom',
      wilayaId: '5',
      hasStopDesk: true,
    });
    expect(result.communeMapping.needsMapping).toBe(false);
  });

  it('warns when a stop-desk DHD selection does not support stop desk', () => {
    const [result] = buildOrderEnrichments(
      [
        order({
          shippingMethod: 'stopdesk',
          customer: { wilaya: '5', commune: 'c-unmapped' },
          dhdCommune: { name: 'Custom', wilayaId: '5', hasStopDesk: false },
        }),
      ],
      context(),
    );
    expect(result.communeMapping.needsMapping).toBe(true);
  });

  it('treats a selection for another wilaya as invalid and falls back to the registry', () => {
    const [result] = buildOrderEnrichments(
      [
        order({
          customer: { wilaya: '5', commune: 'c-unmapped' },
          dhdCommune: { name: 'Stale', wilayaId: '16', hasStopDesk: true },
        }),
      ],
      context(),
    );
    // Selection is exposed for display, but it is not valid, so the empty registry warns.
    expect(result.communeMapping.selected?.name).toBe('Stale');
    expect(result.communeMapping.needsMapping).toBe(true);
  });

  it('maps Noest with a registry name and warns only when there is no mapping or selection', () => {
    const [mapped, selected, unmapped] = buildOrderEnrichments(
      [
        order({ deliveryCompanyId: 'noest', customer: { wilaya: '5', commune: 'c-batna' } }),
        order({
          deliveryCompanyId: 'noest',
          customer: { wilaya: '5', commune: 'c-unmapped' },
          noestCommune: { name: 'Custom', wilayaId: '5' },
        }),
        order({ deliveryCompanyId: 'noest', customer: { wilaya: '5', commune: 'c-unmapped' } }),
      ],
      context(),
    );
    expect(mapped.communeMapping.needsMapping).toBe(false);
    expect(mapped.communeMapping.carrierCommuneName).toBe('Batna');
    expect(selected.communeMapping.needsMapping).toBe(false);
    expect(unmapped.communeMapping.needsMapping).toBe(true);
  });

  it('does not mark non-DHD/Noest carriers as requiring a mapping', () => {
    const [result] = buildOrderEnrichments(
      [order({ deliveryCompanyId: 'zr-express' })],
      context(),
    );
    expect(result.communeMapping).toMatchObject({
      carrier: null,
      required: false,
      needsMapping: false,
    });
  });

  it('resolves a commune by post code or legacy name as well as _id', () => {
    const [byPostCode, byName] = buildOrderEnrichments(
      [
        order({ customer: { wilaya: '5', commune: '05000' } }),
        order({ customer: { wilaya: '5', commune: 'Batna' } }),
      ],
      context(),
    );
    expect(byPostCode.communeName?.en).toBe('Batna');
    expect(byName.communeName?.en).toBe('Batna');
  });

  describe('effective delivery company', () => {
    it('uses an explicit order carrier first', () => {
      const [result] = buildOrderEnrichments(
        [order({ deliveryCompanyId: 'noest', customer: { wilaya: '16', commune: '' } })],
        context(),
      );
      expect(result.deliveryCompanyId).toBe('noest');
    });

    it('falls back to an enabled attribution on the customer wilaya', () => {
      const [result] = buildOrderEnrichments(
        [order({ deliveryCompanyId: null, customer: { wilaya: '16', commune: '' } })],
        context(),
      );
      expect(result.deliveryCompanyId).toBe('dhd');
    });

    it('ignores a disabled attribution and falls back to the enabled default', () => {
      const [result] = buildOrderEnrichments(
        [order({ deliveryCompanyId: null, customer: { wilaya: '16', commune: '' } })],
        context({
          routing: {
            companies: {
              dhd: { status: 'disabled', isDefault: false },
              noest: { status: 'enabled', isDefault: true },
            },
            attributions: { '16': 'dhd' },
          },
        }),
      );
      expect(result.deliveryCompanyId).toBe('noest');
    });

    it('is null when there is no carrier, attribution or default', () => {
      const [result] = buildOrderEnrichments(
        [order({ deliveryCompanyId: null, customer: { wilaya: '5', commune: 'c-batna' } })],
        context({ routing: { companies: {}, attributions: {} } }),
      );
      expect(result.deliveryCompanyId).toBeNull();
      expect(result.communeMapping.required).toBe(false);
    });
  });

  it('handles a pickup order with no customer', () => {
    const [result] = buildOrderEnrichments(
      [{ deliveryCompanyId: null, shippingMethod: 'pickup', customer: null, items: [] }],
      context(),
    );
    expect(result.wilayaName).toBeNull();
    expect(result.communeName).toBeNull();
    expect(result.communeMapping.needsMapping).toBe(false);
    expect(result.productNames).toBeUndefined();
  });

  it('degrades to the explicit carrier when no routing snapshot is available (admin)', () => {
    const [result] = buildOrderEnrichments(
      [order({ deliveryCompanyId: 'dhd', customer: { wilaya: '5', commune: 'c-batna' } })],
      context({ routing: null }),
    );
    expect(result.deliveryCompanyId).toBe('dhd');
    expect(result.communeMapping.needsMapping).toBe(false);
  });
});
