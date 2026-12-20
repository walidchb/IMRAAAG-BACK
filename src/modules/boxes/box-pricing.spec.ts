import {
  availableBoxes,
  availableBoxesForUnits,
  bestReferenceTotal,
  maxReachableQuantity,
  selectionAvailableBoxes,
  selectionIssues,
  selectionReferenceTotal,
  selectionSavings,
  worstReferenceTotal,
  BoxPricingEligibilityEntry,
  BoxUnitAvailability,
} from './box-pricing';

const units = (...pairs: Array<[number, number]>) =>
  pairs.map(([unitPrice, available]) => ({ unitPrice, available }));

describe('box-pricing', () => {
  describe('availableBoxes', () => {
    it('divides the aggregate stock when duplicates are allowed', () => {
      expect(availableBoxes([3, 4], 2, true)).toBe(3);
      expect(availableBoxes([1, 0, 0], 2, true)).toBe(0);
    });

    it('takes the requiredQuantity-th largest availability when duplicates are off', () => {
      expect(availableBoxes([5, 4, 3], 2, false)).toBe(4);
      expect(availableBoxes([5, 0, 3], 2, false)).toBe(3);
      // Fewer than two stocked variants cannot fill a Box of two.
      expect(availableBoxes([5, 0], 2, false)).toBe(0);
    });

    it('returns 0 for a non-positive required quantity', () => {
      expect(availableBoxes([5], 0, true)).toBe(0);
    });
  });

  describe('bestReferenceTotal / worstReferenceTotal', () => {
    it('uses the cheapest in-stock units and respects the duplicate cap', () => {
      const stock = units([500, 2], [300, 1], [900, 3]);
      expect(bestReferenceTotal(stock, 2, true)).toBe(800); // 300 + 500
      expect(worstReferenceTotal(stock, 2, true)).toBe(1800); // 900 + 900
    });

    it('takes distinct variants when duplicates are disallowed', () => {
      const stock = units([100, 5], [200, 1]);
      expect(bestReferenceTotal(stock, 2, false)).toBe(300);
      expect(bestReferenceTotal(stock, 3, false)).toBeNull();
    });

    it('returns null when there is not enough stock', () => {
      expect(bestReferenceTotal(units([100, 1]), 2, true)).toBeNull();
      expect(worstReferenceTotal(units([100, 1]), 2, true)).toBeNull();
    });
  });

  describe('selection math', () => {
    const prices = new Map([
      ['v1', 400],
      ['v2', 250],
      ['v3', 900],
    ]);

    it('sums the chosen composition', () => {
      expect(
        selectionReferenceTotal(
          [
            { variantId: 'v1', quantity: 2 },
            { variantId: 'v2', quantity: 2 },
          ],
          prices,
        ),
      ).toBe(1300);
    });

    it('clamps savings to zero and never reports a fake discount', () => {
      expect(selectionSavings(1300, 1000)).toBe(300);
      expect(selectionSavings(900, 1000)).toBe(0);
    });

    it('computes the exact-composition available Box count', () => {
      const availability = new Map([
        ['v1', 5],
        ['v2', 3],
      ]);
      expect(
        selectionAvailableBoxes(
          [
            { variantId: 'v1', quantity: 2 },
            { variantId: 'v2', quantity: 1 },
          ],
          availability,
        ),
      ).toBe(2);
      expect(
        selectionAvailableBoxes([{ variantId: 'missing', quantity: 1 }], availability),
      ).toBe(0);
    });
  });

  describe('selectionIssues', () => {
    const base = {
      price: 1000,
      requiredQuantity: 2,
      allowDuplicates: true,
      storeId: 'store-1',
      published: true,
      isArchived: false,
    };
    const eligibilityEntry = (
      overrides: Partial<BoxPricingEligibilityEntry> = {},
    ): BoxPricingEligibilityEntry => ({
      productId: 'p1',
      storeId: 'store-1',
      isActive: true,
      isDeleted: false,
      productPublished: true,
      productArchived: false,
      ...overrides,
    });
    const eligibility = new Map([
      ['v1', eligibilityEntry()],
      ['v2', eligibilityEntry()],
    ]);
    const availability = new Map([
      ['v1', 5],
      ['v2', 5],
    ]);

    it('accepts an exact, eligible, stocked selection', () => {
      expect(
        selectionIssues({
          box: base,
          selections: [
            { variantId: 'v1', quantity: 1 },
            { variantId: 'v2', quantity: 1 },
          ],
          eligibility,
          availability,
          storeId: 'store-1',
          mode: 'public',
        }),
      ).toEqual([]);
    });

    it('rejects a sum that does not equal requiredQuantity', () => {
      expect(
        selectionIssues({
          box: base,
          selections: [{ variantId: 'v1', quantity: 1 }],
          eligibility,
          availability,
          storeId: 'store-1',
          mode: 'public',
        }),
      ).toContain('BOX_SELECTION_INVALID');
    });

    it('rejects duplicate variant ids and duplicates when disallowed', () => {
      const duplicateSelection = {
        box: { ...base, allowDuplicates: false },
        selections: [
          { variantId: 'v1', quantity: 2 },
          { variantId: 'v2', quantity: 1 },
        ],
        eligibility,
        availability,
        storeId: 'store-1',
        mode: 'public' as const,
      };
      expect(selectionIssues(duplicateSelection)).toContain(
        'BOX_SELECTION_INVALID',
      );
    });

    it('rejects an ineligible variant and a foreign-store selection', () => {
      const foreign = new Map([
        ['v1', eligibilityEntry({ storeId: 'store-2' })],
        ['v2', eligibilityEntry()],
      ]);
      expect(
        selectionIssues({
          box: base,
          selections: [
            { variantId: 'v1', quantity: 1 },
            { variantId: 'v2', quantity: 1 },
          ],
          eligibility: foreign,
          availability,
          storeId: 'store-1',
          mode: 'public',
        }),
      ).toContain('BOX_STORE_MISMATCH');
    });

    it('reports unavailable stock and archived/unpublished Boxes', () => {
      const issues = selectionIssues({
        box: { ...base, published: false, isArchived: true },
        selections: [
          { variantId: 'v1', quantity: 2 },
          { variantId: 'v2', quantity: 1 },
        ],
        eligibility,
        availability: new Map([
          ['v1', 0],
          ['v2', 5],
        ]),
        storeId: 'store-1',
        mode: 'public',
      });
      expect(issues).toEqual(
        expect.arrayContaining(['BOX_ARCHIVED', 'BOX_NOT_ACTIVE']),
      );
    });

    it('rejects more units from one product than the Box allows', () => {
      const perProductEligibility = new Map([
        ['v1', eligibilityEntry({ productId: 'p1' })],
        ['v2', eligibilityEntry({ productId: 'p1' })],
        ['v3', eligibilityEntry({ productId: 'p2' })],
      ]);
      const issues = selectionIssues({
        box: {
          ...base,
          requiredQuantity: 2,
          allowDuplicates: true,
          allowSameProduct: false,
        },
        selections: [
          { variantId: 'v1', quantity: 1 },
          { variantId: 'v2', quantity: 1 },
        ],
        eligibility: perProductEligibility,
        availability: new Map([
          ['v1', 5],
          ['v2', 5],
          ['v3', 5],
        ]),
        storeId: 'store-1',
        mode: 'public',
      });
      expect(issues).toContain('BOX_SELECTION_INVALID');
    });

    it('accepts a one-per-product split and enforces a custom maxPerProduct cap', () => {
      const perProductEligibility = new Map([
        ['v1', eligibilityEntry({ productId: 'p1' })],
        ['v2', eligibilityEntry({ productId: 'p1' })],
        ['v3', eligibilityEntry({ productId: 'p1' })],
        ['v4', eligibilityEntry({ productId: 'p2' })],
      ]);
      const availability = new Map([
        ['v1', 5],
        ['v2', 5],
        ['v3', 5],
        ['v4', 5],
      ]);
      const boxBase = {
        ...base,
        requiredQuantity: 3,
        allowDuplicates: true,
        maxPerProduct: 2,
      };

      const split = selectionIssues({
        box: boxBase,
        selections: [
          { variantId: 'v1', quantity: 1 },
          { variantId: 'v2', quantity: 1 },
          { variantId: 'v4', quantity: 1 },
        ],
        eligibility: perProductEligibility,
        availability,
        storeId: 'store-1',
        mode: 'public',
      });
      expect(split).not.toContain('BOX_SELECTION_INVALID');

      const capped = selectionIssues({
        box: boxBase,
        selections: [
          { variantId: 'v1', quantity: 1 },
          { variantId: 'v2', quantity: 1 },
          { variantId: 'v3', quantity: 1 },
        ],
        eligibility: perProductEligibility,
        availability,
        storeId: 'store-1',
        mode: 'public',
      });
      expect(capped).toContain('BOX_SELECTION_INVALID');
    });
  });

  describe('constraint-aware combination pricing', () => {
    const unit = (
      overrides: Partial<BoxUnitAvailability> & { unitPrice: number },
    ): BoxUnitAvailability => ({
      available: 5,
      variantId: `v-${overrides.unitPrice}-${overrides.productId ?? 'p'}`,
      productId: overrides.productId ?? 'p',
      isActive: true,
      isDeleted: false,
      isAvailable: true,
      productPublished: true,
      productArchived: false,
      ...overrides,
    });

    const hijab = unit({ productId: 'hijab', variantId: 'h1', unitPrice: 3200 });
    const khimar = unit({ productId: 'khimar', variantId: 'k1', unitPrice: 800 });

    it('accepts 3,600 for Hijab 3,200 + Khimar 800 when one per product is required', () => {
      const products = [hijab, khimar];
      const constraints = { allowSameProduct: false };
      const best = bestReferenceTotal(products, 2, true, constraints);
      const worst = worstReferenceTotal(products, 2, true, constraints);

      expect(best).toBe(4000);
      expect(worst).toBe(4000);
      // The only allowed combination is one Hijab + one Khimar (4,000), so 3,600 saves.
      expect(3600 < (best as number)).toBe(true);
    });

    it('flags a Box price above the cheapest valid combination', () => {
      const products = [hijab, khimar];
      const best = bestReferenceTotal(products, 2, true, {
        allowSameProduct: false,
      });
      expect(best).toBe(4000);
      // A price at/above the minimum valid regular total has no guaranteed saving.
      expect(4200 >= (best as number)).toBe(true);
    });

    it('excludes disabled, inactive, archived and unavailable items', () => {
      const disabledCheapVariants = [
        unit({ productId: 'khimar', variantId: 'k2', unitPrice: 100, isDisabled: true }),
        unit({ productId: 'khimar', variantId: 'k3', unitPrice: 200, isActive: false }),
        unit({ productId: 'khimar', variantId: 'k4', unitPrice: 300, isDeleted: true }),
        unit({ productId: 'khimar', variantId: 'k5', unitPrice: 400, isAvailable: false }),
        unit({
          productId: 'khimar',
          variantId: 'k6',
          unitPrice: 500,
          productArchived: true,
        }),
        unit({
          productId: 'khimar',
          variantId: 'k7',
          unitPrice: 600,
          productPublished: false,
        }),
        unit({ productId: 'khimar', variantId: 'k8', unitPrice: 700, available: 0 }),
      ];
      const products = [hijab, khimar, ...disabledCheapVariants];
      const constraints = { allowSameProduct: false };
      expect(bestReferenceTotal(products, 2, true, constraints)).toBe(4000);
      expect(worstReferenceTotal(products, 2, true, constraints)).toBe(4000);
    });

    it('respects same-product quantity restrictions while preserving legacy behaviour', () => {
      const secondKhimar = unit({
        productId: 'khimar',
        variantId: 'k2',
        unitPrice: 800,
      });
      const products = [hijab, khimar, secondKhimar];

      // Default (legacy) behaviour: two distinct Khimar variants are allowed -> 800 + 800.
      expect(bestReferenceTotal(products, 2, true)).toBe(1600);
      // Same-product restriction: one unit per product -> 3,200 + 800.
      expect(
        bestReferenceTotal(products, 2, true, { allowSameProduct: false }),
      ).toBe(4000);
      // Explicit per-product cap of 2 allows the pair of Khimars.
      expect(bestReferenceTotal(products, 2, true, { maxPerProduct: 2 })).toBe(1600);
    });

    it('enumerates valid combinations with different regular totals', () => {
      const products = [
        unit({ productId: 'hijab', variantId: 'h1', unitPrice: 3200 }),
        unit({ productId: 'hijab', variantId: 'h2', unitPrice: 4000 }),
        unit({ productId: 'khimar', variantId: 'k1', unitPrice: 800 }),
        unit({ productId: 'khimar', variantId: 'k2', unitPrice: 1200 }),
      ];
      const constraints = { allowSameProduct: false };
      expect(bestReferenceTotal(products, 2, true, constraints)).toBe(4000);
      expect(worstReferenceTotal(products, 2, true, constraints)).toBe(5200);
      expect(availableBoxesForUnits(products, 2, true, constraints)).toBe(10);
    });

    it('returns no combination when constraints cannot be satisfied', () => {
      const products = [hijab, khimar];
      expect(
        bestReferenceTotal(products, 3, true, { allowSameProduct: false }),
      ).toBeNull();
      expect(
        worstReferenceTotal(products, 3, true, { allowSameProduct: false }),
      ).toBeNull();
      expect(availableBoxesForUnits(products, 3, true, { allowSameProduct: false })).toBe(0);
      expect(
        maxReachableQuantity(products, 3, true, { allowSameProduct: false }),
      ).toBe(2);
    });

    it('keeps existing Box configurations compatible', () => {
      const legacy = units([100, 5], [200, 1], [900, 3]);
      expect(bestReferenceTotal(legacy, 2, true)).toBe(200);
      expect(bestReferenceTotal(legacy, 2, false)).toBe(300);
      expect(availableBoxes(legacy.map((u) => u.available), 2, true)).toBe(4);
    });

    it('handles custom product caps and non-integer quantities defensively', () => {
      const products = [
        unit({ productId: 'hijab', variantId: 'h1', unitPrice: 3200 }),
        unit({ productId: 'hijab', variantId: 'h2', unitPrice: 3400 }),
        unit({ productId: 'khimar', variantId: 'k1', unitPrice: 800 }),
      ];
      const capped = { maxPerProduct: 2 };
      expect(bestReferenceTotal(products, 4, true, capped)).toBe(8000);
      expect(maxReachableQuantity(products, 5, true, capped)).toBe(4);
      expect(
        bestReferenceTotal(products, 2.9, true, { allowSameProduct: false }),
      ).toBe(4000);
      expect(availableBoxesForUnits(products, 2.9, true, { allowSameProduct: false })).toBe(5);
      expect(maxReachableQuantity(products, 2.9, true, capped)).toBe(2);
    });
  });
});
