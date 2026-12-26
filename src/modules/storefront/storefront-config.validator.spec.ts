import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import {
  createDefaultStorefrontConfig,
  STOREFRONT_FEATURE_ICONS,
  STOREFRONT_LIMITS,
  STOREFRONT_SCHEMA_VERSION,
} from './storefront.constants';
import { validateStorefrontConfig } from './storefront-config.validator';

const SECTION_IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555',
  '66666666-6666-4666-8666-666666666666',
  '77777777-7777-4777-8777-777777777777',
];
const SLIDE_IDS = [
  'a1111111-1111-4111-8111-111111111111',
  'a2222222-2222-4222-8222-222222222222',
  'a3333333-3333-4333-8333-333333333333',
];
const PRODUCT_ID_1 = 'abcdefabcdefabcdefabcdef';
const PRODUCT_ID_2 = 'abcdefabcdefabcdefabcdea';
const PRODUCT_ID_3 = 'abcdefabcdefabcdefabcdeb';
const CATEGORY_ID_1 = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const CATEGORY_ID_2 = 'bbbbbbbbbbbbbbbbbbbbbbbc';
const CATEGORY_ID_3 = 'bbbbbbbbbbbbbbbbbbbbbbbd';

function fullConfig(overrides: Record<string, unknown> = {}): any {
  return {
    schemaVersion: 1,
    theme: {
      colors: {
        primary: '#724444',
        secondary: '#C5A059',
        background: '#F9F7F2',
        text: '#333333',
        buttonBg: '#724444',
        buttonText: '#F9F7F2',
      },
      font: 'plex',
      buttonShape: 'rounded',
      productImageRatio: '4/5',
      productCard: {
        showImage: true,
        showStoreName: true,
        showName: true,
        showDescription: true,
        showPrice: true,
      },
    },
    navbar: { variant: 'categories' },
    announcement: {
      enabled: true,
      text: 'Livraison gratuite dès 5000 DZD',
      backgroundColor: '#724444',
      textColor: '#F9F7F2',
      textAlign: 'center',
    },
    footer: {
      backgroundColor: '#724444',
      textColor: '#F9F7F2',
      showLogo: true,
    },
    sections: [
      {
        id: SECTION_IDS[0],
        type: 'hero',
        enabled: true,
        layout: 'fullWidth',
        height: 'tall',
        textAlign: 'start',
        textPosition: 'middle',
        textColor: '#FFFFFF',
        slides: [
          {
            id: SLIDE_IDS[0],
            desktopImage: 'https://cdn.example.com/store/x/stores/storefront/a.webp',
            mobileImage: 'https://cdn.example.com/store/x/stores/storefront/b.webp',
            heading: 'Nouvelle collection',
            description: 'Des pièces chaudes.',
            buttonText: 'Découvrir',
          },
        ],
      },
      {
        id: SECTION_IDS[1],
        type: 'imageWithText',
        enabled: true,
        image: 'https://cdn.example.com/store/x/stores/storefront/c.webp',
        imagePosition: 'start',
        heading: 'Notre atelier',
        description: 'Chaque pièce est confectionnée à la main.',
        buttonText: 'Voir les produits',
        textColor: '#333333',
        backgroundColor: '#F9F7F2',
        textAlign: 'start',
      },
      {
        id: SECTION_IDS[2],
        type: 'categories',
        enabled: true,
        title: 'Nos catégories',
        categoryIds: [CATEGORY_ID_1, CATEGORY_ID_2],
        displayStyle: 'cards',
        columns: 4,
        showImages: true,
      },
      {
        id: SECTION_IDS[3],
        type: 'productCollection',
        enabled: true,
        title: 'Nouveautés',
        source: { kind: 'latest' },
        limit: 8,
      },
      {
        id: SECTION_IDS[4],
        type: 'productCollection',
        enabled: true,
        title: 'Sélection',
        source: { kind: 'manual', productIds: [PRODUCT_ID_1, PRODUCT_ID_2] },
        limit: 8,
      },
      {
        id: SECTION_IDS[5],
        type: 'productCollection',
        enabled: true,
        title: 'Accessoires',
        source: { kind: 'category', categoryId: CATEGORY_ID_3 },
        limit: 4,
      },
      {
        id: SECTION_IDS[6],
        type: 'promoBanner',
        enabled: true,
        productId: PRODUCT_ID_3,
        image: null,
        mobileImage: null,
        imageHeight: 'auto',
        heading: 'Offre du moment',
        description: 'Découvrez notre produit vedette.',
        layout: 'split',
        textColor: '#333333',
        backgroundColor: '#FFFFFF',
        textAlign: 'start',
      },
    ],
    ...overrides,
  };
}

function expectInvalid(input: unknown, expected?: { path?: string; reason?: string }) {
  let thrown: unknown;
  try {
    validateStorefrontConfig(input);
  } catch (err) {
    thrown = err;
  }
  expect(thrown).toBeInstanceOf(AppException);
  const exception = thrown as AppException;
  expect(exception.errorCode).toBe(AppErrorCode.STOREFRONT_CONFIG_INVALID);
  if (expected?.path !== undefined) {
    expect(exception.errorParams.path).toBe(expected.path);
  }
  if (expected?.reason !== undefined) {
    expect(exception.errorParams.reason).toBe(expected.reason);
  }
}

describe('validateStorefrontConfig', () => {
  it('accepts a valid config with all section types and normalizes it', () => {
    const result = validateStorefrontConfig(fullConfig());
    expect(result.schemaVersion).toBe(STOREFRONT_SCHEMA_VERSION);
    expect(result.sections.map((s) => s.type)).toEqual([
      'hero',
      'imageWithText',
      'categories',
      'productCollection',
      'productCollection',
      'productCollection',
      'promoBanner',
    ]);
    expect(result.sections[0].id).toBe(SECTION_IDS[0]);
  });

  it('normalizes legacy categories cards mode and fills new grid defaults', () => {
    const result: any = validateStorefrontConfig(fullConfig());
    expect(result.sections[2].displayStyle).toBe('slider');
    expect(result.sections[2].columns).toBe(4);
    expect(result.sections[2].rows).toBe(1);
    expect(result.sections[2].imageShape).toBe('rounded');
    expect(result.sections[2].showImages).toBe(true);
    expect(result.sections[2].showBoxes).toBe(false);
  });

  it('accepts the showBoxes flag and rejects non-boolean values', () => {
    const withBoxes = fullConfig();
    withBoxes.sections[2].showBoxes = true;
    const result: any = validateStorefrontConfig(withBoxes);
    expect(result.sections[2].showBoxes).toBe(true);

    const badBoxes = fullConfig();
    (badBoxes.sections[2] as any).showBoxes = 'yes';
    expectInvalid(badBoxes, { path: 'sections[2].showBoxes', reason: 'invalid_type' });
  });

  it('accepts explicit slider and image grid settings', () => {
    const slider = fullConfig();
    slider.sections[2].displayStyle = 'slider';
    slider.sections[2].imageShape = 'circle';
    slider.sections[2].rows = 3;
    const sliderResult: any = validateStorefrontConfig(slider);
    expect(sliderResult.sections[2]).toEqual(
      expect.objectContaining({
        displayStyle: 'slider',
        imageShape: 'circle',
        rows: 3,
        columns: 4,
      }),
    );

    const grid = fullConfig();
    grid.sections[2].displayStyle = 'imageGrid';
    grid.sections[2].columns = 3;
    grid.sections[2].rows = 1;
    grid.sections[2].imageShape = 'circle';
    const gridResult: any = validateStorefrontConfig(grid);
    expect(gridResult.sections[2]).toEqual(
      expect.objectContaining({
        displayStyle: 'imageGrid',
        columns: 3,
        rows: 1,
        imageShape: 'circle',
      }),
    );
  });

  it('accepts the materialized default template', () => {
    expect(() => validateStorefrontConfig(createDefaultStorefrontConfig())).not.toThrow();
  });

  it('defaults navbar branding for legacy payloads and preserves explicit values', () => {
    const legacy: any = validateStorefrontConfig(fullConfig());
    expect(legacy.navbar).toEqual({
      variant: 'categories',
      brandDisplay: 'logoAndName',
      logoShape: 'circle',
    });

    const branded = fullConfig();
    branded.navbar = {
      variant: 'search',
      brandDisplay: 'logoOnly',
      logoShape: 'square',
    };
    const result: any = validateStorefrontConfig(branded);
    expect(result.navbar).toEqual({
      variant: 'search',
      brandDisplay: 'logoOnly',
      logoShape: 'square',
    });

    const nameOnly = fullConfig();
    nameOnly.navbar = { variant: 'search', brandDisplay: 'nameOnly' };
    const nameOnlyResult: any = validateStorefrontConfig(nameOnly);
    expect(nameOnlyResult.navbar.brandDisplay).toBe('nameOnly');
    expect(nameOnlyResult.navbar.logoShape).toBe('circle');
  });

  it('rejects invalid navbar branding values and unknown navbar keys', () => {
    const badDisplay = fullConfig();
    badDisplay.navbar.brandDisplay = 'logoAndTagline';
    expectInvalid(badDisplay, { path: 'navbar.brandDisplay', reason: 'invalid_value' });

    const badShape = fullConfig();
    badShape.navbar.logoShape = 'rounded';
    expectInvalid(badShape, { path: 'navbar.logoShape', reason: 'invalid_value' });

    const unknown = fullConfig();
    unknown.navbar.extra = true;
    expectInvalid(unknown, { path: 'navbar.extra', reason: 'unknown_property' });
  });

  it('trims text, uppercases colors and dedupes id lists keeping order', () => {
    const config = fullConfig();
    config.theme.colors.primary = ' #aabbcc ';
    config.sections[0].slides[0].heading = '  Hello  ';
    config.sections[2].categoryIds = [CATEGORY_ID_2, CATEGORY_ID_1, CATEGORY_ID_2];
    config.sections[4].source.productIds = [PRODUCT_ID_2, PRODUCT_ID_1, PRODUCT_ID_2];
    config.sections[3].limit = undefined;

    const result: any = validateStorefrontConfig(config);
    expect(result.theme.colors.primary).toBe('#AABBCC');
    expect(result.sections[0].slides[0].heading).toEqual({ en: 'Hello', ar: 'Hello', fr: 'Hello' });
    expect(result.sections[2].categoryIds).toEqual([CATEGORY_ID_2, CATEGORY_ID_1]);
    expect(result.sections[4].source.productIds).toEqual([PRODUCT_ID_2, PRODUCT_ID_1]);
    expect(result.sections[3].limit).toBe(8);
  });

  it('rejects non-object roots and unsupported schema versions', () => {
    expectInvalid(null, { reason: 'invalid_type' });
    expectInvalid([], { reason: 'invalid_type' });
    expectInvalid(fullConfig({ schemaVersion: 2 }), {
      path: 'schemaVersion',
      reason: 'unsupported_schema_version',
    });
    expectInvalid(fullConfig({ schemaVersion: undefined }), {
      path: 'schemaVersion',
      reason: 'unsupported_schema_version',
    });
  });

  it('rejects unknown root, theme, section and slide properties', () => {
    expectInvalid(fullConfig({ extra: true }), { path: 'extra', reason: 'unknown_property' });

    const themeExtra = fullConfig();
    themeExtra.theme.extra = true;
    expectInvalid(themeExtra, { path: 'theme.extra', reason: 'unknown_property' });

    const heroCtaLink = fullConfig();
    heroCtaLink.sections[0].ctaLink = '/shop';
    expectInvalid(heroCtaLink, { path: 'sections[0].ctaLink', reason: 'unknown_property' });

    const slideExtra = fullConfig();
    slideExtra.sections[0].slides[0].link = 'https://evil.test';
    expectInvalid(slideExtra, {
      path: 'sections[0].slides[0].link',
      reason: 'unknown_property',
    });

    const promoLink = fullConfig();
    promoLink.sections[6].link = '/product/x';
    expectInvalid(promoLink, { path: 'sections[6].link', reason: 'unknown_property' });
  });

  it('rejects invalid colors and enums', () => {
    const badColor = fullConfig();
    badColor.theme.colors.primary = '#12345';
    expectInvalid(badColor, { path: 'theme.colors.primary', reason: 'invalid_color' });

    const badColor2 = fullConfig();
    badColor2.footer.textColor = 'red';
    expectInvalid(badColor2, { path: 'footer.textColor', reason: 'invalid_color' });

    const badFont = fullConfig();
    badFont.theme.font = 'comic-sans';
    expectInvalid(badFont, { path: 'theme.font', reason: 'invalid_value' });

    const badRatio = fullConfig();
    badRatio.theme.productImageRatio = '16/9';
    expectInvalid(badRatio, { path: 'theme.productImageRatio', reason: 'invalid_value' });

    const badLayout = fullConfig();
    badLayout.sections[0].layout = 'masonry';
    expectInvalid(badLayout, { path: 'sections[0].layout', reason: 'invalid_value' });

    const badColumns = fullConfig();
    badColumns.sections[2].columns = 5;
    expectInvalid(badColumns, { path: 'sections[2].columns', reason: 'invalid_value' });

    const badRows = fullConfig();
    badRows.sections[2].rows = 4;
    expectInvalid(badRows, { path: 'sections[2].rows', reason: 'invalid_value' });

    const badRowsType = fullConfig();
    badRowsType.sections[2].rows = '2';
    expectInvalid(badRowsType, { path: 'sections[2].rows', reason: 'invalid_value' });

    const badShape = fullConfig();
    badShape.sections[2].imageShape = 'square';
    expectInvalid(badShape, { path: 'sections[2].imageShape', reason: 'invalid_value' });

    const badDisplayStyle = fullConfig();
    badDisplayStyle.sections[2].displayStyle = 'masonry';
    expectInvalid(badDisplayStyle, { path: 'sections[2].displayStyle', reason: 'invalid_value' });

    const badSourceKind = fullConfig();
    badSourceKind.sections[3].source = { kind: 'discounted' };
    expectInvalid(badSourceKind, { path: 'sections[3].source.kind', reason: 'invalid_value' });
  });

  it('rejects unsafe image URL schemes and non-http(s) URLs', () => {
    for (const url of ['javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.test/a.png']) {
      const config = fullConfig();
      config.sections[1].image = url;
      expectInvalid(config, { path: 'sections[1].image', reason: 'invalid_image_url' });
    }
    const config = fullConfig();
    config.sections[0].slides[0].desktopImage = '/relative/image.webp';
    expect(() => validateStorefrontConfig(config)).not.toThrow();
  });

  it('accepts promo banner full width with optional mobile image and empty text', () => {
    const config = fullConfig();
    config.sections[6].layout = 'fullWidth';
    config.sections[6].mobileImage =
      'https://cdn.example.com/store/x/stores/storefront/promo-mobile.webp';
    config.sections[6].heading = { en: '', ar: '', fr: '' };
    config.sections[6].description = { en: '', ar: '', fr: '' };

    const result: any = validateStorefrontConfig(config);
    expect(result.sections[6].layout).toBe('fullWidth');
    expect(result.sections[6].mobileImage).toBe(
      'https://cdn.example.com/store/x/stores/storefront/promo-mobile.webp',
    );
    expect(result.sections[6].heading).toEqual({ en: '', ar: '', fr: '' });
    expect(result.sections[6].description).toEqual({ en: '', ar: '', fr: '' });
  });

  it('defaults a missing promo mobile image to null and rejects unsafe mobile image URLs', () => {
    const missing = fullConfig();
    delete missing.sections[6].mobileImage;
    const result: any = validateStorefrontConfig(missing);
    expect(result.sections[6].mobileImage).toBeNull();

    for (const url of ['javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.test/a.png']) {
      const bad = fullConfig();
      bad.sections[6].mobileImage = url;
      expectInvalid(bad, { path: 'sections[6].mobileImage', reason: 'invalid_image_url' });
    }

    const badLayout = fullConfig();
    badLayout.sections[6].layout = 'masonry';
    expectInvalid(badLayout, { path: 'sections[6].layout', reason: 'invalid_value' });
  });

  it('accepts a promo banner targeting a box and rejects target conflicts', () => {
    const boxTarget = fullConfig();
    boxTarget.sections[6].productId = '';
    boxTarget.sections[6].boxId = 'dddddddddddddddddddddddd';
    const result: any = validateStorefrontConfig(boxTarget);
    expect(result.sections[6].productId).toBe('');
    expect(result.sections[6].boxId).toBe('dddddddddddddddddddddddd');

    const neither = fullConfig();
    neither.sections[6].productId = '';
    neither.sections[6].boxId = null;
    expectInvalid(neither, { path: 'sections[6].productId', reason: 'invalid_id' });

    const both = fullConfig();
    both.sections[6].boxId = 'dddddddddddddddddddddddd';
    expectInvalid(both, { path: 'sections[6].boxId', reason: 'invalid_value' });

    const badBoxId = fullConfig();
    badBoxId.sections[6].productId = '';
    badBoxId.sections[6].boxId = 'not-an-id';
    expectInvalid(badBoxId, { path: 'sections[6].boxId', reason: 'invalid_id' });
  });

  it('defaults promo image height to auto, accepts full and rejects invalid values', () => {
    const missing = fullConfig();
    delete missing.sections[6].imageHeight;
    const result: any = validateStorefrontConfig(missing);
    expect(result.sections[6].imageHeight).toBe('auto');

    const full = fullConfig();
    full.sections[6].imageHeight = 'full';
    expect((validateStorefrontConfig(full) as any).sections[6].imageHeight).toBe('full');

    const bad = fullConfig();
    bad.sections[6].imageHeight = 'cover';
    expectInvalid(bad, { path: 'sections[6].imageHeight', reason: 'invalid_value' });
  });

  it('requires heading and desktopImage on slides, and 1-3 slides', () => {
    const noSlides = fullConfig();
    noSlides.sections[0].slides = [];
    expectInvalid(noSlides, { path: 'sections[0].slides', reason: 'min_items' });

    const tooMany = fullConfig();
    const slide = tooMany.sections[0].slides[0];
    tooMany.sections[0].slides = [
      { ...slide, id: SLIDE_IDS[0] },
      { ...slide, id: SLIDE_IDS[1] },
      { ...slide, id: SLIDE_IDS[2] },
      { ...slide, id: SECTION_IDS[1] },
    ];
    expectInvalid(tooMany, { path: 'sections[0].slides', reason: 'max_items' });

    const noDesktop = fullConfig();
    delete noDesktop.sections[0].slides[0].desktopImage;
    expectInvalid(noDesktop, {
      path: 'sections[0].slides[0].desktopImage',
      reason: 'required',
    });

    const noHeading = fullConfig();
    noHeading.sections[0].slides[0].heading = '   ';
    expectInvalid(noHeading, { path: 'sections[0].slides[0].heading', reason: 'required' });
  });

  it('rejects duplicate section ids and duplicate slide ids', () => {
    const duplicateSection = fullConfig();
    duplicateSection.sections[1].id = duplicateSection.sections[0].id;
    expectInvalid(duplicateSection, { path: 'sections[1].id', reason: 'duplicate_id' });

    const duplicateSlide = fullConfig();
    duplicateSlide.sections[0].slides = [
      { ...duplicateSlide.sections[0].slides[0], id: SLIDE_IDS[0] },
      { ...duplicateSlide.sections[0].slides[0], id: SLIDE_IDS[0] },
    ];
    expectInvalid(duplicateSlide, { path: 'sections[0].slides[1].id', reason: 'duplicate_id' });
  });

  it('rejects non-v4 / non-UUID section ids', () => {
    for (const id of ['not-a-uuid', '11111111-1111-1111-8111-111111111111', '', 42]) {
      const config = fullConfig();
      config.sections[0].id = id;
      expectInvalid(config, { path: 'sections[0].id', reason: 'invalid_uuid' });
    }
  });

  it('rejects too many sections and too many referenced ids', () => {
    const base = fullConfig();
    const sections = Array.from({ length: STOREFRONT_LIMITS.maxSections + 1 }, (_, i) => {
      const cfg = fullConfig();
      const hex = (i + 16).toString(16).padStart(8, '0');
      return { ...cfg.sections[3], id: `${hex}-0000-4000-8000-000000000000` };
    });
    expectInvalid({ ...base, sections }, { path: 'sections', reason: 'max_items' });

    const tooManyCategories = fullConfig();
    tooManyCategories.sections[2].categoryIds = Array.from(
      { length: STOREFRONT_LIMITS.maxCategoryIds + 1 },
      (_, i) => i.toString(16).padStart(24, '0'),
    );
    expectInvalid(tooManyCategories, {
      path: 'sections[2].categoryIds',
      reason: 'max_items',
    });

    const tooManyProducts = fullConfig();
    tooManyProducts.sections[4].source.productIds = Array.from(
      { length: STOREFRONT_LIMITS.maxManualProducts + 1 },
      (_, i) => i.toString(16).padStart(24, '0'),
    );
    expectInvalid(tooManyProducts, {
      path: 'sections[4].source.productIds',
      reason: 'max_items',
    });

    const noManualProducts = fullConfig();
    noManualProducts.sections[4].source.productIds = [];
    expectInvalid(noManualProducts, {
      path: 'sections[4].source.productIds',
      reason: 'min_items',
    });
  });

  it('rejects out-of-range product collection limits and invalid ids', () => {
    for (const limit of [0, 13, 1.5, '8']) {
      const config = fullConfig();
      config.sections[3].limit = limit;
      expectInvalid(config, { path: 'sections[3].limit', reason: 'invalid_value' });
    }
    const badProductId = fullConfig();
    badProductId.sections[6].productId = 'not-an-id';
    expectInvalid(badProductId, { path: 'sections[6].productId', reason: 'invalid_id' });

    const missingCategoryId = fullConfig();
    missingCategoryId.sections[5].source.categoryId = '';
    expectInvalid(missingCategoryId, {
      path: 'sections[5].source.categoryId',
      reason: 'invalid_id',
    });
  });

  it('requires announcement text when enabled, allows empty text when disabled', () => {
    const enabledEmpty = fullConfig();
    enabledEmpty.announcement.enabled = true;
    enabledEmpty.announcement.text = '   ';
    expectInvalid(enabledEmpty, { path: 'announcement.text', reason: 'required' });

    const disabledEmpty = fullConfig();
    disabledEmpty.announcement.enabled = false;
    disabledEmpty.announcement.text = '';
    expect(() => validateStorefrontConfig(disabledEmpty)).not.toThrow();
  });

  it('enforces text length limits', () => {
    const longHeading = fullConfig();
    longHeading.sections[0].slides[0].heading = 'x'.repeat(STOREFRONT_LIMITS.maxHeading + 1);
    expectInvalid(longHeading, { path: 'sections[0].slides[0].heading', reason: 'too_long' });

    const longAnnouncement = fullConfig();
    longAnnouncement.announcement.text = 'x'.repeat(STOREFRONT_LIMITS.maxAnnouncementText + 1);
    expectInvalid(longAnnouncement, { path: 'announcement.text', reason: 'too_long' });
  });

  it('normalizes legacy strings into every locale', () => {
    const config = fullConfig();
    const result: any = validateStorefrontConfig(config);
    expect(result.announcement.text).toEqual({
      en: config.announcement.text,
      ar: config.announcement.text,
      fr: config.announcement.text,
    });
    expect(result.sections[0].buttonText).toEqual({
      en: 'Découvrir',
      ar: 'Découvrir',
      fr: 'Découvrir',
    });
    expect(result.sections[4].title).toEqual({
      en: 'Sélection',
      ar: 'Sélection',
      fr: 'Sélection',
    });
  });

  it('migrates legacy per-slide hero button text to the section and accepts section-level text', () => {
    const legacy: any = validateStorefrontConfig(fullConfig());
    expect(legacy.sections[0].buttonText).toEqual(
      expect.objectContaining({ fr: expect.any(String) }),
    );
    expect(legacy.sections[0].slides[0].buttonText).toBeUndefined();

    const config = fullConfig();
    delete config.sections[0].slides[0].buttonText;
    config.sections[0].buttonText = { en: 'Shop now', ar: '', fr: '' };
    const result: any = validateStorefrontConfig(config);
    expect(result.sections[0].buttonText).toEqual({ en: 'Shop now', ar: '', fr: '' });
    expect(result.sections[0].slides[0].buttonText).toBeUndefined();
  });

  it('accepts and trims per-locale text objects', () => {
    const config = fullConfig();
    config.sections[0].slides[0].heading = { en: '  New  ', ar: '  جديد  ', fr: '  Nouveau  ' };
    config.sections[2].title = { en: '', ar: 'الأقسام', fr: '' };
    const result: any = validateStorefrontConfig(config);
    expect(result.sections[0].slides[0].heading).toEqual({
      en: 'New',
      ar: 'جديد',
      fr: 'Nouveau',
    });
    expect(result.sections[2].title).toEqual({ en: '', ar: 'الأقسام', fr: '' });
  });

  it('requires at least one non-empty locale when a localized text is required', () => {
    const emptyHeading = fullConfig();
    emptyHeading.sections[0].slides[0].heading = { en: ' ', ar: '', fr: '' };
    expectInvalid(emptyHeading, { path: 'sections[0].slides[0].heading', reason: 'required' });

    const emptyAnnouncement = fullConfig();
    emptyAnnouncement.announcement.enabled = true;
    emptyAnnouncement.announcement.text = { en: '', ar: '', fr: '' };
    expectInvalid(emptyAnnouncement, { path: 'announcement.text', reason: 'required' });
  });

  it('rejects unknown locale keys and non-string locale values', () => {
    const unknownKey = fullConfig();
    unknownKey.announcement.text = { en: 'ok', ar: '', fr: '', de: 'nein' };
    expectInvalid(unknownKey, {
      path: 'announcement.text.de',
      reason: 'unknown_property',
    });

    const badType = fullConfig();
    badType.sections[1].heading = { en: 'ok', ar: 42, fr: '' };
    expectInvalid(badType, {
      path: 'sections[1].heading.ar',
      reason: 'invalid_type',
    });
  });

  it('reports the offending locale path for a too-long localized value', () => {
    const longLocale = fullConfig();
    longLocale.announcement.text = {
      en: 'ok',
      ar: 'x'.repeat(STOREFRONT_LIMITS.maxAnnouncementText + 1),
      fr: '',
    };
    expectInvalid(longLocale, { path: 'announcement.text.ar', reason: 'too_long' });
  });

  it('rejects payloads above the byte-size cap before field validation', () => {
    const config = fullConfig();
    (config as any).huge = 'x'.repeat(STOREFRONT_LIMITS.maxConfigBytes + 10);
    expectInvalid(config, { path: '', reason: 'config_too_large' });
  });

  it('defaults missing section spacing to auto with zeroed custom values', () => {
    const result: any = validateStorefrontConfig(fullConfig());
    for (const section of result.sections) {
      expect(section.spacing).toEqual({ mode: 'auto', top: 0, bottom: 0, left: 0, right: 0 });
    }
  });

  it('accepts custom section spacing and keeps auto values', () => {
    const config = fullConfig();
    config.sections[0].spacing = { mode: 'custom', top: 24, bottom: 40, left: 16, right: 32 };
    config.sections[1].spacing = { mode: 'auto', top: 10, bottom: 20, left: 30, right: 40 };
    const result: any = validateStorefrontConfig(config);
    expect(result.sections[0].spacing).toEqual({
      mode: 'custom',
      top: 24,
      bottom: 40,
      left: 16,
      right: 32,
    });
    expect(result.sections[1].spacing).toEqual({
      mode: 'auto',
      top: 10,
      bottom: 20,
      left: 30,
      right: 40,
    });
    expect(result.sections[2].spacing.mode).toBe('auto');
  });

  it('rejects invalid section spacing, units, values and unknown fields', () => {
    const badMode = fullConfig();
    badMode.sections[0].spacing = { mode: 'dynamic', top: 1, bottom: 1, left: 1, right: 1 };
    expectInvalid(badMode, { path: 'sections[0].spacing.mode', reason: 'invalid_value' });

    const notObject = fullConfig();
    notObject.sections[0].spacing = '10px';
    expectInvalid(notObject, { path: 'sections[0].spacing', reason: 'invalid_type' });

    const unknownKey = fullConfig();
    unknownKey.sections[0].spacing = { mode: 'custom', top: 1, bottom: 1, left: 1, right: 1, unit: 'px' };
    expectInvalid(unknownKey, { path: 'sections[0].spacing.unit', reason: 'unknown_property' });

    const customMissing = fullConfig();
    customMissing.sections[0].spacing = { mode: 'custom', top: 1, bottom: 1, left: 1 };
    expectInvalid(customMissing, { path: 'sections[0].spacing.right', reason: 'required' });

    for (const bad of [-1, 401, 1.5, '20', null, Number.NaN]) {
      const config = fullConfig();
      config.sections[0].spacing = { mode: 'custom', top: bad, bottom: 0, left: 0, right: 0 };
      if (bad === null) {
        expectInvalid(config, { path: 'sections[0].spacing.top', reason: 'required' });
      } else {
        expectInvalid(config, { path: 'sections[0].spacing.top', reason: 'invalid_value' });
      }
    }

    const autoInvalidNumber = fullConfig();
    autoInvalidNumber.sections[0].spacing = { mode: 'auto', top: 500 };
    expectInvalid(autoInvalidNumber, { path: 'sections[0].spacing.top', reason: 'invalid_value' });
  });

  it('rejects missing required theme/announcement/footer structures', () => {
    const noTheme = fullConfig();
    delete noTheme.theme;
    expectInvalid(noTheme, { path: 'theme', reason: 'invalid_type' });

    const noNavbar = fullConfig();
    delete noNavbar.navbar;
    expectInvalid(noNavbar, { path: 'navbar', reason: 'invalid_type' });

    const noSections = fullConfig();
    delete noSections.sections;
    expectInvalid(noSections, { path: 'sections', reason: 'invalid_type' });

    const badCardBool = fullConfig();
    badCardBool.theme.productCard.showPrice = 'yes';
    expectInvalid(badCardBool, {
      path: 'theme.productCard.showPrice',
      reason: 'invalid_type',
    });
  });

  describe('FAQ sections', () => {
    const FAQ_ITEM_1 = 'f1111111-1111-4111-8111-111111111111';
    const FAQ_ITEM_2 = 'f2222222-2222-4222-8222-222222222222';

    const faqItem = (overrides: Record<string, unknown> = {}) => ({
      id: FAQ_ITEM_1,
      question: 'Do you deliver?',
      answer: 'Yes, across the country.',
      ...overrides,
    });

    const faqSection = (overrides: Record<string, unknown> = {}) => ({
      id: SECTION_IDS[0],
      type: 'faq',
      enabled: true,
      title: 'Frequently asked questions',
      subtitle: 'Everything you need to know',
      items: [
        faqItem(),
        faqItem({
          id: FAQ_ITEM_2,
          question: { en: 'Which payment?', ar: 'ما طريقة الدفع؟', fr: 'Quel paiement ?' },
          answer: { en: 'Cash on delivery', ar: 'الدفع عند الاستلام', fr: 'Paiement à la livraison' },
        }),
      ],
      ...overrides,
    });

    const faqOnly = (overrides: Record<string, unknown> = {}) => {
      const config = fullConfig();
      config.sections = [faqSection(overrides)];
      return config;
    };

    it('accepts an FAQ section, preserves item order and normalizes localized text', () => {
      const config = fullConfig();
      config.sections = [
        {
          id: SECTION_IDS[0],
          type: 'faq',
          enabled: true,
          title: '  Questions fréquentes  ',
          subtitle: { en: '  Everything you need  ', ar: '', fr: '' },
          items: [
            { id: FAQ_ITEM_1, question: 'Do you deliver?', answer: 'Yes, everywhere.' },
            {
              id: FAQ_ITEM_2,
              question: { en: 'Payment?', ar: 'الدفع؟', fr: 'Paiement ?' },
              answer: { en: 'Cash', ar: 'نقداً', fr: 'Espèces' },
            },
          ],
        },
      ];

      const result: any = validateStorefrontConfig(config);
      expect(result.sections[0].type).toBe('faq');
      expect(result.sections[0].title).toEqual({
        en: 'Questions fréquentes',
        ar: 'Questions fréquentes',
        fr: 'Questions fréquentes',
      });
      expect(result.sections[0].subtitle).toEqual({
        en: 'Everything you need',
        ar: '',
        fr: '',
      });
      expect(result.sections[0].items.map((item: any) => item.id)).toEqual([
        FAQ_ITEM_1,
        FAQ_ITEM_2,
      ]);
      expect(result.sections[0].items[0].question).toEqual({
        en: 'Do you deliver?',
        ar: 'Do you deliver?',
        fr: 'Do you deliver?',
      });
      expect(result.sections[0].items[1].answer.ar).toBe('نقداً');
    });

    it('accepts an empty FAQ items list and optional title/subtitle', () => {
      const config = fullConfig();
      config.sections = [
        { id: SECTION_IDS[0], type: 'faq', enabled: true, items: [] },
      ];
      const result: any = validateStorefrontConfig(config);
      expect(result.sections[0].items).toEqual([]);
      expect(result.sections[0].title).toEqual({ en: '', ar: '', fr: '' });
      expect(result.sections[0].subtitle).toEqual({ en: '', ar: '', fr: '' });
    });

    it('keeps existing section types alongside FAQ', () => {
      const config = fullConfig();
      config.sections = [
        config.sections[0],
        faqSection({ id: SECTION_IDS[1] }),
        config.sections[6],
      ];
      const result: any = validateStorefrontConfig(config);
      expect(result.sections.map((section: any) => section.type)).toEqual([
        'hero',
        'faq',
        'promoBanner',
      ]);
      expect(result.sections[1].items).toHaveLength(2);
    });

    it('rejects a FAQ item with a missing or empty question', () => {
      const missing = faqOnly({
        items: [{ id: FAQ_ITEM_1, answer: 'Answer' }],
      });
      expectInvalid(missing, {
        path: 'sections[0].items[0].question',
        reason: 'required',
      });

      for (const question of ['   ', '', { en: '', ar: '', fr: '' }]) {
        expectInvalid(faqOnly({ items: [faqItem({ question })] }), {
          path: 'sections[0].items[0].question',
          reason: 'required',
        });
      }
    });

    it('rejects a FAQ item with a missing or empty answer', () => {
      const missing = faqOnly({
        items: [{ id: FAQ_ITEM_1, question: 'Question?' }],
      });
      expectInvalid(missing, {
        path: 'sections[0].items[0].answer',
        reason: 'required',
      });

      for (const answer of ['   ', '', { en: '', ar: '', fr: '' }]) {
        expectInvalid(faqOnly({ items: [faqItem({ answer })] }), {
          path: 'sections[0].items[0].answer',
          reason: 'required',
        });
      }
    });

    it('rejects invalid FAQ item ids, duplicates, unknown keys and bad item shapes', () => {
      expectInvalid(
        faqOnly({ items: [faqItem({ id: 'not-a-uuid' })] }),
        { path: 'sections[0].items[0].id', reason: 'invalid_uuid' },
      );

      expectInvalid(
        faqOnly({ items: [faqItem(), faqItem()] }),
        { path: 'sections[0].items[1].id', reason: 'duplicate_id' },
      );

      expectInvalid(
        faqOnly({ items: [faqItem({ order: 0 })] }),
        { path: 'sections[0].items[0].order', reason: 'unknown_property' },
      );

      expectInvalid(faqOnly({ items: ['not-an-object'] }), {
        path: 'sections[0].items[0]',
        reason: 'invalid_type',
      });

      expectInvalid(faqOnly({ items: 'not-an-array' }), {
        path: 'sections[0].items',
        reason: 'invalid_type',
      });

      expectInvalid(faqOnly({ items: undefined }), {
        path: 'sections[0].items',
        reason: 'invalid_type',
      });
    });

    it('enforces FAQ text limits and localized types', () => {
      expectInvalid(
        faqOnly({
          items: [faqItem({ question: 'x'.repeat(STOREFRONT_LIMITS.maxFaqQuestion + 1) })],
        }),
        { path: 'sections[0].items[0].question', reason: 'too_long' },
      );

      expectInvalid(
        faqOnly({
          items: [faqItem({ answer: 'x'.repeat(STOREFRONT_LIMITS.maxFaqAnswer + 1) })],
        }),
        { path: 'sections[0].items[0].answer', reason: 'too_long' },
      );

      expectInvalid(
        faqOnly({
          title: 'x'.repeat(STOREFRONT_LIMITS.maxSectionTitle + 1),
        }),
        { path: 'sections[0].title', reason: 'too_long' },
      );

      expectInvalid(
        faqOnly({
          subtitle: 'x'.repeat(STOREFRONT_LIMITS.maxFaqSubtitle + 1),
        }),
        { path: 'sections[0].subtitle', reason: 'too_long' },
      );

      expectInvalid(
        faqOnly({
          items: [faqItem({ answer: { en: 'ok', ar: 42, fr: '' } })],
        }),
        { path: 'sections[0].items[0].answer.ar', reason: 'invalid_type' },
      );
    });

    it('rejects unknown FAQ section properties', () => {
      expectInvalid(faqOnly({ productId: 'abcdefabcdefabcdefabcdef' }), {
        path: 'sections[0].productId',
        reason: 'unknown_property',
      });
    });

    it('enforces the FAQ item count limit', () => {
      const items = Array.from({ length: STOREFRONT_LIMITS.maxFaqItems }, (_, index) =>
        faqItem({
          id: `f${String(index + 1).padStart(7, '0')}-1111-4111-8111-${String(index + 1).padStart(12, '0')}`,
        }),
      );
      expect(() => validateStorefrontConfig(faqOnly({ items }))).not.toThrow();
      expectInvalid(
        faqOnly({
          items: [
            ...items,
            faqItem({ id: 'f9999999-9999-4999-8999-999999999999' }),
          ],
        }),
        { path: 'sections[0].items', reason: 'max_items' },
      );
    });
  });

  describe('Features grid sections', () => {
    const FEATURE_ITEM_1 = 'c1111111-1111-4111-8111-111111111111';
    const FEATURE_ITEM_2 = 'c2222222-2222-4222-8222-222222222222';
    const FEATURE_ITEM_3 = 'c3333333-3333-4333-8333-333333333333';
    const FEATURE_ITEM_4 = 'c4444444-4444-4444-8444-444444444444';
    const FEATURE_ITEM_5 = 'c5555555-5555-4555-8555-555555555555';
    const FEATURE_ITEM_6 = 'c6666666-6666-4666-8666-666666666666';

    const featureItem = (overrides: Record<string, unknown> = {}) => ({
      id: FEATURE_ITEM_1,
      icon: 'truck',
      heading: 'Delivery to all 58 wilayas',
      description: 'Home delivery or pickup point.',
      ...overrides,
    });

    const featuresSection = (overrides: Record<string, unknown> = {}) => ({
      id: SECTION_IDS[0],
      type: 'featuresGrid',
      enabled: true,
      title: 'Why shop with us',
      subtitle: 'Our promises',
      items: [
        featureItem(),
        featureItem({
          id: FEATURE_ITEM_2,
          icon: 'creditCard',
          heading: { en: 'Cash on delivery', ar: 'الدفع عند الاستلام', fr: 'Paiement à la livraison' },
          description: {
            en: 'Pay when your order arrives.',
            ar: 'ادفعي عند وصول طلبك.',
            fr: 'Payez à la réception de votre commande.',
          },
        }),
      ],
      ...overrides,
    });

    const featuresOnly = (overrides: Record<string, unknown> = {}) => {
      const config = fullConfig();
      config.sections = [featuresSection(overrides)];
      return config;
    };

    it('accepts a features grid section, preserves item order and normalizes localized text', () => {
      const config = fullConfig();
      config.sections = [
        {
          id: SECTION_IDS[0],
          type: 'featuresGrid',
          enabled: true,
          title: '  Nos engagements  ',
          subtitle: { en: '  Shop with confidence  ', ar: '', fr: '' },
          items: [
            featureItem(),
            {
              id: FEATURE_ITEM_2,
              icon: 'packageCheck',
              heading: { en: 'Inspect before paying', ar: 'عايني طلبك قبل الدفع', fr: 'Vérifiez avant de payer' },
              description: {
                en: 'Open the parcel before paying.',
                ar: 'تفتحين الطرد ثم تدفعين.',
                fr: 'Ouvrez le colis avant de payer.',
              },
            },
            featureItem({
              id: FEATURE_ITEM_3,
              icon: 'refreshCcw',
              heading: 'Easy returns',
              description: 'Exchange or return within 7 days.',
            }),
          ],
        },
      ];

      const result: any = validateStorefrontConfig(config);
      expect(result.sections[0].type).toBe('featuresGrid');
      expect(result.sections[0].title).toEqual({
        en: 'Nos engagements',
        ar: 'Nos engagements',
        fr: 'Nos engagements',
      });
      expect(result.sections[0].subtitle).toEqual({
        en: 'Shop with confidence',
        ar: '',
        fr: '',
      });
      expect(result.sections[0].items.map((item: any) => item.id)).toEqual([
        FEATURE_ITEM_1,
        FEATURE_ITEM_2,
        FEATURE_ITEM_3,
      ]);
      expect(result.sections[0].items.map((item: any) => item.icon)).toEqual([
        'truck',
        'packageCheck',
        'refreshCcw',
      ]);
      expect(result.sections[0].items[0].heading).toEqual({
        en: 'Delivery to all 58 wilayas',
        ar: 'Delivery to all 58 wilayas',
        fr: 'Delivery to all 58 wilayas',
      });
      expect(result.sections[0].items[1].heading.ar).toBe('عايني طلبك قبل الدفع');
      expect(result.sections[0].items[1].description.fr).toBe('Ouvrez le colis avant de payer.');
    });

    it('accepts empty items, optional title/subtitle and more than four items', () => {
      const emptyConfig = fullConfig();
      emptyConfig.sections = [
        { id: SECTION_IDS[0], type: 'featuresGrid', enabled: true, items: [] },
      ];
      const emptyResult: any = validateStorefrontConfig(emptyConfig);
      expect(emptyResult.sections[0].items).toEqual([]);
      expect(emptyResult.sections[0].title).toEqual({ en: '', ar: '', fr: '' });
      expect(emptyResult.sections[0].subtitle).toEqual({ en: '', ar: '', fr: '' });

      const sixIds = [
        FEATURE_ITEM_1,
        FEATURE_ITEM_2,
        FEATURE_ITEM_3,
        FEATURE_ITEM_4,
        FEATURE_ITEM_5,
        FEATURE_ITEM_6,
      ];
      const many = featuresOnly({
        items: sixIds.map((id, index) =>
          featureItem({
            id,
            icon: STOREFRONT_FEATURE_ICONS[index % STOREFRONT_FEATURE_ICONS.length],
            heading: `Highlight ${index + 1}`,
            description: `Description ${index + 1}`,
          }),
        ),
      });
      const manyResult: any = validateStorefrontConfig(many);
      expect(manyResult.sections[0].items).toHaveLength(6);
      expect(manyResult.sections[0].items.map((item: any) => item.id)).toEqual(sixIds);
      expect(manyResult.sections[0].items.map((item: any) => item.heading.en)).toEqual([
        'Highlight 1',
        'Highlight 2',
        'Highlight 3',
        'Highlight 4',
        'Highlight 5',
        'Highlight 6',
      ]);
    });

    it('keeps existing section types alongside the features grid', () => {
      const config = fullConfig();
      config.sections = [
        config.sections[0],
        featuresSection({ id: SECTION_IDS[1] }),
        config.sections[6],
      ];
      const result: any = validateStorefrontConfig(config);
      expect(result.sections.map((section: any) => section.type)).toEqual([
        'hero',
        'featuresGrid',
        'promoBanner',
      ]);
      expect(result.sections[1].items).toHaveLength(2);
    });

    it('rejects a features grid item with a missing or empty heading', () => {
      expectInvalid(
        featuresOnly({ items: [{ id: FEATURE_ITEM_1, icon: 'truck', description: 'Description' }] }),
        {
          path: 'sections[0].items[0].heading',
          reason: 'required',
        },
      );

      for (const heading of ['   ', '', { en: '', ar: '', fr: '' }]) {
        expectInvalid(featuresOnly({ items: [featureItem({ heading })] }), {
          path: 'sections[0].items[0].heading',
          reason: 'required',
        });
      }
    });

    it('rejects a features grid item with a missing or empty description', () => {
      expectInvalid(
        featuresOnly({ items: [{ id: FEATURE_ITEM_1, icon: 'truck', heading: 'Heading' }] }),
        {
          path: 'sections[0].items[0].description',
          reason: 'required',
        },
      );

      for (const description of ['   ', '', { en: '', ar: '', fr: '' }]) {
        expectInvalid(featuresOnly({ items: [featureItem({ description })] }), {
          path: 'sections[0].items[0].description',
          reason: 'required',
        });
      }
    });

    it('rejects unknown or invalid feature icons', () => {
      expectInvalid(featuresOnly({ items: [featureItem({ icon: 'rocket' })] }), {
        path: 'sections[0].items[0].icon',
        reason: 'invalid_value',
      });
      expectInvalid(featuresOnly({ items: [featureItem({ icon: '' })] }), {
        path: 'sections[0].items[0].icon',
        reason: 'invalid_value',
      });
      expectInvalid(featuresOnly({ items: [featureItem({ icon: 42 })] }), {
        path: 'sections[0].items[0].icon',
        reason: 'invalid_value',
      });
      expectInvalid(featuresOnly({ items: [featureItem({ icon: undefined })] }), {
        path: 'sections[0].items[0].icon',
        reason: 'invalid_value',
      });
    });

    it('rejects invalid feature item ids, duplicates, unknown keys and bad item shapes', () => {
      expectInvalid(featuresOnly({ items: [featureItem({ id: 'not-a-uuid' })] }), {
        path: 'sections[0].items[0].id',
        reason: 'invalid_uuid',
      });

      expectInvalid(featuresOnly({ items: [featureItem(), featureItem()] }), {
        path: 'sections[0].items[1].id',
        reason: 'duplicate_id',
      });

      expectInvalid(featuresOnly({ items: [featureItem({ order: 0 })] }), {
        path: 'sections[0].items[0].order',
        reason: 'unknown_property',
      });

      expectInvalid(featuresOnly({ items: ['not-an-object'] }), {
        path: 'sections[0].items[0]',
        reason: 'invalid_type',
      });

      expectInvalid(featuresOnly({ items: 'not-an-array' }), {
        path: 'sections[0].items',
        reason: 'invalid_type',
      });

      expectInvalid(featuresOnly({ items: undefined }), {
        path: 'sections[0].items',
        reason: 'invalid_type',
      });
    });

    it('enforces features grid text limits and localized types', () => {
      expectInvalid(
        featuresOnly({
          items: [featureItem({ heading: 'x'.repeat(STOREFRONT_LIMITS.maxFeatureHeading + 1) })],
        }),
        { path: 'sections[0].items[0].heading', reason: 'too_long' },
      );

      expectInvalid(
        featuresOnly({
          items: [
            featureItem({ description: 'x'.repeat(STOREFRONT_LIMITS.maxFeatureDescription + 1) }),
          ],
        }),
        { path: 'sections[0].items[0].description', reason: 'too_long' },
      );

      expectInvalid(
        featuresOnly({ title: 'x'.repeat(STOREFRONT_LIMITS.maxSectionTitle + 1) }),
        { path: 'sections[0].title', reason: 'too_long' },
      );

      expectInvalid(
        featuresOnly({ subtitle: 'x'.repeat(STOREFRONT_LIMITS.maxFeaturesSubtitle + 1) }),
        { path: 'sections[0].subtitle', reason: 'too_long' },
      );

      expectInvalid(
        featuresOnly({
          items: [featureItem({ heading: { en: 'ok', ar: 42, fr: '' } })],
        }),
        { path: 'sections[0].items[0].heading.ar', reason: 'invalid_type' },
      );
    });

    it('rejects unknown features grid section properties', () => {
      expectInvalid(featuresOnly({ productId: 'abcdefabcdefabcdefabcdef' }), {
        path: 'sections[0].productId',
        reason: 'unknown_property',
      });
    });

    it('enforces the features grid item count limit', () => {
      const items = Array.from({ length: STOREFRONT_LIMITS.maxFeatureItems }, (_, index) =>
        featureItem({
          id: `c${String(index + 1).padStart(7, '0')}-1111-4111-8111-${String(index + 1).padStart(12, '0')}`,
        }),
      );
      expect(() => validateStorefrontConfig(featuresOnly({ items }))).not.toThrow();
      expectInvalid(
        featuresOnly({
          items: [
            ...items,
            featureItem({ id: 'c9999999-9999-4999-8999-999999999999' }),
          ],
        }),
        { path: 'sections[0].items', reason: 'max_items' },
      );
    });
  });
});
