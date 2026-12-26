import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import {
  STOREFRONT_BRAND_DISPLAYS,
  STOREFRONT_BUTTON_SHAPES,
  STOREFRONT_CATEGORY_DEFAULTS,
  STOREFRONT_CATEGORY_DISPLAY_STYLES,
  STOREFRONT_CATEGORY_SHAPES,
  STOREFRONT_FEATURE_ICONS,
  STOREFRONT_FONTS,
  STOREFRONT_HERO_HEIGHTS,
  STOREFRONT_HERO_LAYOUTS,
  STOREFRONT_IMAGE_POSITIONS,
  STOREFRONT_IMAGE_RATIOS,
  STOREFRONT_LIMITS,
  STOREFRONT_LEGACY_CATEGORY_DISPLAY_STYLES,
  STOREFRONT_LOCALES,
  STOREFRONT_LOGO_SHAPES,
  STOREFRONT_NAVBAR_VARIANTS,
  STOREFRONT_PROMO_IMAGE_HEIGHTS,
  STOREFRONT_PROMO_LAYOUTS,
  STOREFRONT_SCHEMA_VERSION,
  STOREFRONT_SECTION_SPACING_MAX,
  STOREFRONT_SECTION_SPACING_MODES,
  STOREFRONT_SECTION_TYPES,
  StorefrontSectionSpacing,
  StorefrontSectionSpacingMode,
  STOREFRONT_TEXT_ALIGNS,
  STOREFRONT_TEXT_POSITIONS,
  StorefrontAnnouncementConfig,
  StorefrontBrandDisplay,
  StorefrontCategoriesSection,
  StorefrontCategoryColumns,
  StorefrontCategoryDisplayStyle,
  StorefrontCategoryRows,
  StorefrontCategoryShape,
  StorefrontConfigPayload,
  StorefrontFaqItem,
  StorefrontFaqSection,
  StorefrontFeatureIcon,
  StorefrontFeaturesGridItem,
  StorefrontFeaturesGridSection,
  StorefrontFooterConfig,
  StorefrontHeroHeight,
  StorefrontHeroLayout,
  StorefrontHeroSection,
  StorefrontHeroSlide,
  StorefrontImagePosition,
  StorefrontImageRatio,
  StorefrontImageWithTextSection,
  StorefrontLocalizedText,
  StorefrontLogoShape,
  StorefrontNavbarConfig,
  StorefrontNavbarVariant,
  StorefrontProductCardConfig,
  StorefrontProductCollectionSection,
  StorefrontProductCollectionSource,
  StorefrontPromoBannerSection,
  StorefrontPromoImageHeight,
  StorefrontPromoLayout,
  StorefrontSection,
  StorefrontSectionType,
  StorefrontTextAlign,
  StorefrontTextPosition,
  StorefrontTheme,
  StorefrontButtonShape,
  StorefrontFont,
} from './storefront.constants';

type JsonObject = Record<string, unknown>;

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ROOT_KEYS = ['schemaVersion', 'theme', 'navbar', 'announcement', 'footer', 'sections'];
const THEME_KEYS = ['colors', 'font', 'buttonShape', 'productImageRatio', 'productCard'];
const THEME_COLOR_KEYS = [
  'primary',
  'secondary',
  'background',
  'text',
  'buttonBg',
  'buttonText',
];
const PRODUCT_CARD_KEYS = [
  'showImage',
  'showStoreName',
  'showName',
  'showDescription',
  'showPrice',
];
const NAVBAR_KEYS = ['variant', 'brandDisplay', 'logoShape'];
const ANNOUNCEMENT_KEYS = ['enabled', 'text', 'backgroundColor', 'textColor', 'textAlign'];
const FOOTER_KEYS = ['backgroundColor', 'textColor', 'showLogo'];

function invalid(path: string, reason: string): never {
  throw new AppException(AppErrorCode.STOREFRONT_CONFIG_INVALID, { path, reason });
}

function isPlainObject(value: unknown): value is JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function childPath(base: string, key: string): string {
  return base ? `${base}.${key}` : key;
}

function requireObject(value: unknown, path: string): JsonObject {
  if (!isPlainObject(value)) invalid(path, 'invalid_type');
  return value;
}

function assertKnownKeys(obj: JsonObject, allowed: readonly string[], path: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      invalid(childPath(path, key), 'unknown_property');
    }
  }
}

/**
 * Reads a per-locale text field. Accepts a legacy plain string (normalized into every locale so
 * old single-language designs render and edit unchanged) or `{ en, ar, fr }`.
 * `required` means at least one locale must be non-empty; the storefront falls back at render time.
 */
function readLocalizedText(
  value: unknown,
  path: string,
  opts: { required?: boolean; max: number },
): StorefrontLocalizedText {
  if (value === undefined || value === null) {
    if (opts.required) invalid(path, 'required');
    return { en: '', ar: '', fr: '' };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (opts.required && !trimmed) invalid(path, 'required');
    if (trimmed.length > opts.max) invalid(path, 'too_long');
    return { en: trimmed, ar: trimmed, fr: trimmed };
  }
  if (!isPlainObject(value)) invalid(path, 'invalid_type');
  assertKnownKeys(value, STOREFRONT_LOCALES, path);

  const result: StorefrontLocalizedText = { en: '', ar: '', fr: '' };
  let hasText = false;
  for (const locale of STOREFRONT_LOCALES) {
    const raw = value[locale];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'string') invalid(`${path}.${locale}`, 'invalid_type');
    const trimmed = raw.trim();
    if (trimmed.length > opts.max) invalid(`${path}.${locale}`, 'too_long');
    result[locale] = trimmed;
    if (trimmed) hasText = true;
  }
  if (opts.required && !hasText) invalid(path, 'required');
  return result;
}

function readBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') invalid(path, 'invalid_type');
  return value;
}

function readEnum<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    invalid(path, 'invalid_value');
  }
  return value as T;
}

/** Pre-branding payloads omit these fields; missing/null keeps the previous appearance. */
function readOptionalEnum<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
  fallback: T,
): T {
  if (value === undefined || value === null) return fallback;
  return readEnum(value, path, allowed);
}

function readHexColor(value: unknown, path: string): string {
  if (typeof value !== 'string') invalid(path, 'invalid_color');
  const trimmed = value.trim();
  if (!HEX_COLOR.test(trimmed)) invalid(path, 'invalid_color');
  return trimmed.toUpperCase();
}

function readImageUrl(
  value: unknown,
  path: string,
  opts?: { nullable?: boolean },
): string | null {
  if (value === undefined || value === null || value === '') {
    if (opts?.nullable) return null;
    invalid(path, 'required');
  }
  if (typeof value !== 'string') invalid(path, 'invalid_type');
  const trimmed = value.trim();
  if (!trimmed) {
    if (opts?.nullable) return null;
    invalid(path, 'required');
  }
  if (trimmed.length > STOREFRONT_LIMITS.maxImageUrl) invalid(path, 'too_long');
  if (/[\s\u0000-\u001f]/.test(trimmed)) invalid(path, 'invalid_image_url');
  const isHttp = /^https?:\/\//i.test(trimmed);
  const isRelative = trimmed.startsWith('/') && !trimmed.startsWith('//');
  if (!isHttp && !isRelative) invalid(path, 'invalid_image_url');
  return trimmed;
}

function readObjectId(value: unknown, path: string): string {
  if (typeof value !== 'string') invalid(path, 'invalid_id');
  const trimmed = value.trim();
  if (!OBJECT_ID.test(trimmed)) invalid(path, 'invalid_id');
  return trimmed;
}

function readUuid(value: unknown, path: string): string {
  if (typeof value !== 'string') invalid(path, 'invalid_uuid');
  const trimmed = value.trim();
  if (!UUID_V4.test(trimmed)) invalid(path, 'invalid_uuid');
  return trimmed;
}

function readArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalid(path, 'invalid_type');
  return value;
}

const SECTION_SPACING_KEYS = ['mode', 'top', 'bottom', 'left', 'right'] as const;
const SECTION_SPACING_FIELDS = ['top', 'bottom', 'left', 'right'] as const;

function readSpacingNumber(value: unknown, path: string, required: boolean): number {
  if (value === undefined || value === null) {
    if (required) invalid(path, 'required');
    return 0;
  }
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > STOREFRONT_SECTION_SPACING_MAX
  ) {
    invalid(path, 'invalid_value');
  }
  return value;
}

/**
 * Spacing is optional on legacy payloads (missing => auto with zeroed custom values). Custom
 * spacing requires all four whole-pixel numbers within [0, STOREFRONT_SECTION_SPACING_MAX].
 */
function readSectionSpacing(value: unknown, path: string): StorefrontSectionSpacing {
  if (value === undefined || value === null) {
    return { mode: 'auto', top: 0, bottom: 0, left: 0, right: 0 };
  }
  const obj = requireObject(value, path);
  assertKnownKeys(obj, SECTION_SPACING_KEYS, path);
  const mode =
    obj.mode === undefined || obj.mode === null
      ? 'auto'
      : readEnum<StorefrontSectionSpacingMode>(
          obj.mode,
          `${path}.mode`,
          STOREFRONT_SECTION_SPACING_MODES,
        );
  const required = mode === 'custom';
  const numbers: Record<string, number> = {};
  for (const field of SECTION_SPACING_FIELDS) {
    numbers[field] = readSpacingNumber(obj[field], `${path}.${field}`, required);
  }
  return {
    mode,
    top: numbers.top,
    bottom: numbers.bottom,
    left: numbers.left,
    right: numbers.right,
  };
}

function readTheme(value: unknown, path: string): StorefrontTheme {
  const obj = requireObject(value, path);
  assertKnownKeys(obj, THEME_KEYS, path);

  const colorsObj = requireObject(obj.colors, `${path}.colors`);
  assertKnownKeys(colorsObj, THEME_COLOR_KEYS, `${path}.colors`);
  const colors = {
    primary: readHexColor(colorsObj.primary, `${path}.colors.primary`),
    secondary: readHexColor(colorsObj.secondary, `${path}.colors.secondary`),
    background: readHexColor(colorsObj.background, `${path}.colors.background`),
    text: readHexColor(colorsObj.text, `${path}.colors.text`),
    buttonBg: readHexColor(colorsObj.buttonBg, `${path}.colors.buttonBg`),
    buttonText: readHexColor(colorsObj.buttonText, `${path}.colors.buttonText`),
  };

  const cardObj = requireObject(obj.productCard, `${path}.productCard`);
  assertKnownKeys(cardObj, PRODUCT_CARD_KEYS, `${path}.productCard`);
  const productCard: StorefrontProductCardConfig = {
    showImage: readBoolean(cardObj.showImage, `${path}.productCard.showImage`),
    showStoreName: readBoolean(cardObj.showStoreName, `${path}.productCard.showStoreName`),
    showName: readBoolean(cardObj.showName, `${path}.productCard.showName`),
    showDescription: readBoolean(cardObj.showDescription, `${path}.productCard.showDescription`),
    showPrice: readBoolean(cardObj.showPrice, `${path}.productCard.showPrice`),
  };

  return {
    colors,
    font: readEnum<StorefrontFont>(obj.font, `${path}.font`, STOREFRONT_FONTS),
    buttonShape: readEnum<StorefrontButtonShape>(
      obj.buttonShape,
      `${path}.buttonShape`,
      STOREFRONT_BUTTON_SHAPES,
    ),
    productImageRatio: readEnum<StorefrontImageRatio>(
      obj.productImageRatio,
      `${path}.productImageRatio`,
      STOREFRONT_IMAGE_RATIOS,
    ),
    productCard,
  };
}

function readNavbar(value: unknown, path: string): StorefrontNavbarConfig {
  const obj = requireObject(value, path);
  assertKnownKeys(obj, NAVBAR_KEYS, path);
  return {
    variant: readEnum<StorefrontNavbarVariant>(
      obj.variant,
      `${path}.variant`,
      STOREFRONT_NAVBAR_VARIANTS,
    ),
    brandDisplay: readOptionalEnum<StorefrontBrandDisplay>(
      obj.brandDisplay,
      `${path}.brandDisplay`,
      STOREFRONT_BRAND_DISPLAYS,
      'logoAndName',
    ),
    logoShape: readOptionalEnum<StorefrontLogoShape>(
      obj.logoShape,
      `${path}.logoShape`,
      STOREFRONT_LOGO_SHAPES,
      'circle',
    ),
  };
}

function readAnnouncement(value: unknown, path: string): StorefrontAnnouncementConfig {
  const obj = requireObject(value, path);
  assertKnownKeys(obj, ANNOUNCEMENT_KEYS, path);
  const enabled = readBoolean(obj.enabled, `${path}.enabled`);
  const text = readLocalizedText(obj.text, `${path}.text`, {
    max: STOREFRONT_LIMITS.maxAnnouncementText,
  });
  if (enabled && !text.en && !text.ar && !text.fr) invalid(`${path}.text`, 'required');
  return {
    enabled,
    text,
    backgroundColor: readHexColor(obj.backgroundColor, `${path}.backgroundColor`),
    textColor: readHexColor(obj.textColor, `${path}.textColor`),
    textAlign: readEnum<StorefrontTextAlign>(
      obj.textAlign,
      `${path}.textAlign`,
      STOREFRONT_TEXT_ALIGNS,
    ),
  };
}

function readFooter(value: unknown, path: string): StorefrontFooterConfig {
  const obj = requireObject(value, path);
  assertKnownKeys(obj, FOOTER_KEYS, path);
  return {
    backgroundColor: readHexColor(obj.backgroundColor, `${path}.backgroundColor`),
    textColor: readHexColor(obj.textColor, `${path}.textColor`),
    showLogo: readBoolean(obj.showLogo, `${path}.showLogo`),
  };
}

function readHeroSection(
  obj: JsonObject,
  path: string,
  id: string,
  enabled: boolean,
): Omit<StorefrontHeroSection, 'spacing'> {
  assertKnownKeys(
    obj,
    [
      'id',
      'type',
      'enabled',
      'spacing',
      'layout',
      'height',
      'textAlign',
      'textPosition',
      'textColor',
      'buttonText',
      'slides',
    ],
    path,
  );
  const slidesRaw = readArray(obj.slides, `${path}.slides`);
  if (slidesRaw.length < STOREFRONT_LIMITS.minHeroSlides) {
    invalid(`${path}.slides`, 'min_items');
  }
  if (slidesRaw.length > STOREFRONT_LIMITS.maxHeroSlides) {
    invalid(`${path}.slides`, 'max_items');
  }
  const seenSlideIds = new Set<string>();
  let legacyButtonText: StorefrontLocalizedText | null = null;
  const slides: StorefrontHeroSlide[] = slidesRaw.map((raw, index) => {
    const slidePath = `${path}.slides[${index}]`;
    const slideObj = requireObject(raw, slidePath);
    // `buttonText` on a slide is the pre-upgrade shape; read it so old drafts migrate to the
    // section-level button without a storage migration.
    assertKnownKeys(
      slideObj,
      ['id', 'desktopImage', 'mobileImage', 'heading', 'description', 'buttonText'],
      slidePath,
    );
    const slideId = readUuid(slideObj.id, `${slidePath}.id`);
    const key = slideId.toLowerCase();
    if (seenSlideIds.has(key)) invalid(`${slidePath}.id`, 'duplicate_id');
    seenSlideIds.add(key);
    if (slideObj.buttonText !== undefined && slideObj.buttonText !== null) {
      const legacy = readLocalizedText(slideObj.buttonText, `${slidePath}.buttonText`, {
        max: STOREFRONT_LIMITS.maxButtonText,
      });
      if (!legacyButtonText && (legacy.en || legacy.ar || legacy.fr)) {
        legacyButtonText = legacy;
      }
    }
    return {
      id: slideId,
      desktopImage: readImageUrl(slideObj.desktopImage, `${slidePath}.desktopImage`) as string,
      mobileImage: readImageUrl(slideObj.mobileImage, `${slidePath}.mobileImage`, {
        nullable: true,
      }),
      heading: readLocalizedText(slideObj.heading, `${slidePath}.heading`, {
        required: true,
        max: STOREFRONT_LIMITS.maxHeading,
      }),
      description: readLocalizedText(slideObj.description, `${slidePath}.description`, {
        max: STOREFRONT_LIMITS.maxHeroSlideDescription,
      }),
    };
  });

  const buttonText =
    obj.buttonText !== undefined && obj.buttonText !== null
      ? readLocalizedText(obj.buttonText, `${path}.buttonText`, {
          max: STOREFRONT_LIMITS.maxButtonText,
        })
      : legacyButtonText ?? { en: '', ar: '', fr: '' };

  return {
    id,
    type: 'hero',
    enabled,
    layout: readEnum<StorefrontHeroLayout>(obj.layout, `${path}.layout`, STOREFRONT_HERO_LAYOUTS),
    height: readEnum<StorefrontHeroHeight>(
      obj.height,
      `${path}.height`,
      STOREFRONT_HERO_HEIGHTS,
    ),
    textAlign: readEnum<StorefrontTextAlign>(
      obj.textAlign,
      `${path}.textAlign`,
      STOREFRONT_TEXT_ALIGNS,
    ),
    textPosition: readEnum<StorefrontTextPosition>(
      obj.textPosition,
      `${path}.textPosition`,
      STOREFRONT_TEXT_POSITIONS,
    ),
    textColor: readHexColor(obj.textColor, `${path}.textColor`),
    buttonText,
    slides,
  };
}

function readImageWithTextSection(
  obj: JsonObject,
  path: string,
  id: string,
  enabled: boolean,
): Omit<StorefrontImageWithTextSection, 'spacing'> {
  assertKnownKeys(
    obj,
    [
      'id',
      'type',
      'enabled',
      'spacing',
      'image',
      'imagePosition',
      'heading',
      'description',
      'buttonText',
      'textColor',
      'backgroundColor',
      'textAlign',
    ],
    path,
  );
  return {
    id,
    type: 'imageWithText',
    enabled,
    image: readImageUrl(obj.image, `${path}.image`) as string,
    imagePosition: readEnum<StorefrontImagePosition>(
      obj.imagePosition,
      `${path}.imagePosition`,
      STOREFRONT_IMAGE_POSITIONS,
    ),
    heading: readLocalizedText(obj.heading, `${path}.heading`, {
      required: true,
      max: STOREFRONT_LIMITS.maxHeading,
    }),
    description: readLocalizedText(obj.description, `${path}.description`, {
      max: STOREFRONT_LIMITS.maxDescription,
    }),
    buttonText: readLocalizedText(obj.buttonText, `${path}.buttonText`, {
      max: STOREFRONT_LIMITS.maxButtonText,
    }),
    textColor: readHexColor(obj.textColor, `${path}.textColor`),
    backgroundColor: readHexColor(obj.backgroundColor, `${path}.backgroundColor`),
    textAlign: readEnum<StorefrontTextAlign>(
      obj.textAlign,
      `${path}.textAlign`,
      STOREFRONT_TEXT_ALIGNS,
    ),
  };
}

function readCategoryRows(value: unknown, path: string): StorefrontCategoryRows {
  if (value === undefined || value === null) return STOREFRONT_CATEGORY_DEFAULTS.rows;
  if (value !== 1 && value !== 2 && value !== 3) invalid(path, 'invalid_value');
  return value as StorefrontCategoryRows;
}

function readCategoryShape(value: unknown, path: string): StorefrontCategoryShape {
  if (value === undefined || value === null) return STOREFRONT_CATEGORY_DEFAULTS.imageShape;
  return readEnum<StorefrontCategoryShape>(value, path, STOREFRONT_CATEGORY_SHAPES);
}

function readCategoriesSection(
  obj: JsonObject,
  path: string,
  id: string,
  enabled: boolean,
): Omit<StorefrontCategoriesSection, 'spacing'> {
  assertKnownKeys(
    obj,
    [
      'id',
      'type',
      'enabled',
      'spacing',
      'title',
      'categoryIds',
      'displayStyle',
      'columns',
      'rows',
      'imageShape',
      'showImages',
      'showBoxes',
    ],
    path,
  );
  const rawIds = readArray(obj.categoryIds, `${path}.categoryIds`);
  if (rawIds.length > STOREFRONT_LIMITS.maxCategoryIds) {
    invalid(`${path}.categoryIds`, 'max_items');
  }
  const categoryIds: string[] = [];
  const seen = new Set<string>();
  rawIds.forEach((raw, index) => {
    const value = readObjectId(raw, `${path}.categoryIds[${index}]`);
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    categoryIds.push(value);
  });

  const columns = obj.columns;
  if (columns !== 2 && columns !== 3 && columns !== 4) {
    invalid(`${path}.columns`, 'invalid_value');
  }

  // Pre-upgrade configs stored `displayStyle: 'cards'`; they normalize to the slider
  // presentation without a storage migration.
  const rawDisplayStyle = obj.displayStyle;
  const displayStyle: StorefrontCategoryDisplayStyle =
    typeof rawDisplayStyle === 'string' &&
    (STOREFRONT_LEGACY_CATEGORY_DISPLAY_STYLES as readonly string[]).includes(rawDisplayStyle)
      ? 'slider'
      : readEnum<StorefrontCategoryDisplayStyle>(
          rawDisplayStyle,
          `${path}.displayStyle`,
          STOREFRONT_CATEGORY_DISPLAY_STYLES,
        );

  const showBoxesRaw = obj.showBoxes;
  if (
    showBoxesRaw !== undefined &&
    showBoxesRaw !== null &&
    typeof showBoxesRaw !== 'boolean'
  ) {
    invalid(`${path}.showBoxes`, 'invalid_type');
  }
  return {
    id,
    type: 'categories',
    enabled,
    title: readLocalizedText(obj.title, `${path}.title`, {
      max: STOREFRONT_LIMITS.maxSectionTitle,
    }),
    categoryIds,
    displayStyle,
    columns: columns as StorefrontCategoryColumns,
    rows: readCategoryRows(obj.rows, `${path}.rows`),
    imageShape: readCategoryShape(obj.imageShape, `${path}.imageShape`),
    showImages: readBoolean(obj.showImages, `${path}.showImages`),
    showBoxes: showBoxesRaw === true,
  };
}

function readProductCollectionSource(
  value: unknown,
  path: string,
): StorefrontProductCollectionSource {
  const obj = requireObject(value, path);
  if (typeof obj.kind !== 'string') invalid(`${path}.kind`, 'invalid_value');

  if (obj.kind === 'latest') {
    assertKnownKeys(obj, ['kind'], path);
    return { kind: 'latest' };
  }

  if (obj.kind === 'category') {
    assertKnownKeys(obj, ['kind', 'categoryId'], path);
    return {
      kind: 'category',
      categoryId: readObjectId(obj.categoryId, `${path}.categoryId`),
    };
  }

  if (obj.kind === 'manual') {
    assertKnownKeys(obj, ['kind', 'productIds'], path);
    const rawIds = readArray(obj.productIds, `${path}.productIds`);
    if (rawIds.length > STOREFRONT_LIMITS.maxManualProducts) {
      invalid(`${path}.productIds`, 'max_items');
    }
    const productIds: string[] = [];
    const seen = new Set<string>();
    rawIds.forEach((raw, index) => {
      const value = readObjectId(raw, `${path}.productIds[${index}]`);
      const key = value.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      productIds.push(value);
    });
    if (productIds.length < STOREFRONT_LIMITS.minManualProducts) {
      invalid(`${path}.productIds`, 'min_items');
    }
    return { kind: 'manual', productIds };
  }

  invalid(`${path}.kind`, 'invalid_value');
}

function readProductCollectionSection(
  obj: JsonObject,
  path: string,
  id: string,
  enabled: boolean,
): Omit<StorefrontProductCollectionSection, 'spacing'> {
  assertKnownKeys(obj, ['id', 'type', 'enabled', 'spacing', 'title', 'source', 'limit'], path);
  const source = readProductCollectionSource(obj.source, `${path}.source`);

  const defaultLimit = source.kind === 'category' ? 4 : 8;
  let limit: number;
  if (obj.limit === undefined || obj.limit === null) {
    limit = defaultLimit;
  } else {
    if (
      typeof obj.limit !== 'number' ||
      !Number.isInteger(obj.limit) ||
      obj.limit < STOREFRONT_LIMITS.minCollectionLimit ||
      obj.limit > STOREFRONT_LIMITS.maxCollectionLimit
    ) {
      invalid(`${path}.limit`, 'invalid_value');
    }
    limit = obj.limit;
  }

  return {
    id,
    type: 'productCollection',
    enabled,
    title: readLocalizedText(obj.title, `${path}.title`, {
      max: STOREFRONT_LIMITS.maxSectionTitle,
    }),
    source,
    limit,
  };
}

function readPromoBannerSection(
  obj: JsonObject,
  path: string,
  id: string,
  enabled: boolean,
): Omit<StorefrontPromoBannerSection, 'spacing'> {
  assertKnownKeys(
    obj,
    [
      'id',
      'type',
      'enabled',
      'spacing',
      'productId',
      'boxId',
      'image',
      'mobileImage',
      'imageHeight',
      'heading',
      'description',
      'layout',
      'textColor',
      'backgroundColor',
      'textAlign',
    ],
    path,
  );
  const productId =
    obj.productId === undefined ||
    obj.productId === null ||
    (typeof obj.productId === 'string' && obj.productId.trim() === '')
      ? ''
      : readObjectId(obj.productId, `${path}.productId`);
  const boxId =
    obj.boxId === undefined ||
    obj.boxId === null ||
    (typeof obj.boxId === 'string' && obj.boxId.trim() === '')
      ? null
      : readObjectId(obj.boxId, `${path}.boxId`);
  if (!productId && !boxId) invalid(`${path}.productId`, 'invalid_id');
  if (productId && boxId) invalid(`${path}.boxId`, 'invalid_value');
  return {
    id,
    type: 'promoBanner',
    enabled,
    productId,
    boxId,
    image: readImageUrl(obj.image, `${path}.image`, { nullable: true }),
    mobileImage: readImageUrl(obj.mobileImage, `${path}.mobileImage`, { nullable: true }),
    imageHeight:
      obj.imageHeight === undefined || obj.imageHeight === null
        ? 'auto'
        : readEnum<StorefrontPromoImageHeight>(
            obj.imageHeight,
            `${path}.imageHeight`,
            STOREFRONT_PROMO_IMAGE_HEIGHTS,
          ),
    heading: readLocalizedText(obj.heading, `${path}.heading`, {
      max: STOREFRONT_LIMITS.maxHeading,
    }),
    description: readLocalizedText(obj.description, `${path}.description`, {
      max: STOREFRONT_LIMITS.maxPromoDescription,
    }),
    layout: readEnum<StorefrontPromoLayout>(
      obj.layout,
      `${path}.layout`,
      STOREFRONT_PROMO_LAYOUTS,
    ),
    textColor: readHexColor(obj.textColor, `${path}.textColor`),
    backgroundColor: readHexColor(obj.backgroundColor, `${path}.backgroundColor`),
    textAlign: readEnum<StorefrontTextAlign>(
      obj.textAlign,
      `${path}.textAlign`,
      STOREFRONT_TEXT_ALIGNS,
    ),
  };
}

const FAQ_ITEM_KEYS = ['id', 'question', 'answer'];

function readFaqItems(value: unknown, path: string): StorefrontFaqItem[] {
  const rawItems = readArray(value, path);
  if (rawItems.length > STOREFRONT_LIMITS.maxFaqItems) invalid(path, 'max_items');
  const seenItemIds = new Set<string>();
  return rawItems.map((raw, index) => {
    const itemPath = `${path}[${index}]`;
    const obj = requireObject(raw, itemPath);
    assertKnownKeys(obj, FAQ_ITEM_KEYS, itemPath);
    const id = readUuid(obj.id, `${itemPath}.id`);
    const key = id.toLowerCase();
    if (seenItemIds.has(key)) invalid(`${itemPath}.id`, 'duplicate_id');
    seenItemIds.add(key);
    return {
      id,
      question: readLocalizedText(obj.question, `${itemPath}.question`, {
        required: true,
        max: STOREFRONT_LIMITS.maxFaqQuestion,
      }),
      answer: readLocalizedText(obj.answer, `${itemPath}.answer`, {
        required: true,
        max: STOREFRONT_LIMITS.maxFaqAnswer,
      }),
    };
  });
}

function readFaqSection(
  obj: JsonObject,
  path: string,
  id: string,
  enabled: boolean,
): Omit<StorefrontFaqSection, 'spacing'> {
  assertKnownKeys(
    obj,
    ['id', 'type', 'enabled', 'spacing', 'title', 'subtitle', 'items'],
    path,
  );
  return {
    id,
    type: 'faq',
    enabled,
    title: readLocalizedText(obj.title, `${path}.title`, {
      max: STOREFRONT_LIMITS.maxSectionTitle,
    }),
    subtitle: readLocalizedText(obj.subtitle, `${path}.subtitle`, {
      max: STOREFRONT_LIMITS.maxFaqSubtitle,
    }),
    items: readFaqItems(obj.items, `${path}.items`),
  };
}

const FEATURE_ITEM_KEYS = ['id', 'icon', 'heading', 'description'];

function readFeatureItems(value: unknown, path: string): StorefrontFeaturesGridItem[] {
  const rawItems = readArray(value, path);
  if (rawItems.length > STOREFRONT_LIMITS.maxFeatureItems) invalid(path, 'max_items');
  const seenItemIds = new Set<string>();
  return rawItems.map((raw, index) => {
    const itemPath = `${path}[${index}]`;
    const obj = requireObject(raw, itemPath);
    assertKnownKeys(obj, FEATURE_ITEM_KEYS, itemPath);
    const id = readUuid(obj.id, `${itemPath}.id`);
    const key = id.toLowerCase();
    if (seenItemIds.has(key)) invalid(`${itemPath}.id`, 'duplicate_id');
    seenItemIds.add(key);
    return {
      id,
      icon: readEnum<StorefrontFeatureIcon>(
        obj.icon,
        `${itemPath}.icon`,
        STOREFRONT_FEATURE_ICONS,
      ),
      heading: readLocalizedText(obj.heading, `${itemPath}.heading`, {
        required: true,
        max: STOREFRONT_LIMITS.maxFeatureHeading,
      }),
      description: readLocalizedText(obj.description, `${itemPath}.description`, {
        required: true,
        max: STOREFRONT_LIMITS.maxFeatureDescription,
      }),
    };
  });
}

function readFeaturesGridSection(
  obj: JsonObject,
  path: string,
  id: string,
  enabled: boolean,
): Omit<StorefrontFeaturesGridSection, 'spacing'> {
  assertKnownKeys(
    obj,
    ['id', 'type', 'enabled', 'spacing', 'title', 'subtitle', 'items'],
    path,
  );
  return {
    id,
    type: 'featuresGrid',
    enabled,
    title: readLocalizedText(obj.title, `${path}.title`, {
      max: STOREFRONT_LIMITS.maxSectionTitle,
    }),
    subtitle: readLocalizedText(obj.subtitle, `${path}.subtitle`, {
      max: STOREFRONT_LIMITS.maxFeaturesSubtitle,
    }),
    items: readFeatureItems(obj.items, `${path}.items`),
  };
}

function readSection(raw: unknown, index: number, seenIds: Set<string>): StorefrontSection {
  const path = `sections[${index}]`;
  const obj = requireObject(raw, path);
  const id = readUuid(obj.id, `${path}.id`);
  const key = id.toLowerCase();
  if (seenIds.has(key)) invalid(`${path}.id`, 'duplicate_id');
  seenIds.add(key);

  const type = readEnum<StorefrontSectionType>(
    obj.type,
    `${path}.type`,
    STOREFRONT_SECTION_TYPES,
  );
  const enabled = readBoolean(obj.enabled, `${path}.enabled`);
  const spacing = readSectionSpacing(obj.spacing, `${path}.spacing`);

  switch (type) {
    case 'hero':
      return { ...readHeroSection(obj, path, id, enabled), spacing };
    case 'imageWithText':
      return { ...readImageWithTextSection(obj, path, id, enabled), spacing };
    case 'categories':
      return { ...readCategoriesSection(obj, path, id, enabled), spacing };
    case 'productCollection':
      return { ...readProductCollectionSection(obj, path, id, enabled), spacing };
    case 'promoBanner':
      return { ...readPromoBannerSection(obj, path, id, enabled), spacing };
    case 'faq':
      return { ...readFaqSection(obj, path, id, enabled), spacing };
    case 'featuresGrid':
      return { ...readFeaturesGridSection(obj, path, id, enabled), spacing };
    default:
      invalid(`${path}.type`, 'invalid_value');
  }
}

/**
 * Structural + size validation for one storefront configuration payload.
 *
 * Performs no database access. Returns a normalized payload (trimmed strings, uppercased
 * colors, deduped ID lists, defaulted collection limit); any violation throws
 * `STOREFRONT_CONFIG_INVALID` with `{ path, reason }`.
 */
export function validateStorefrontConfig(input: unknown): StorefrontConfigPayload {
  if (!isPlainObject(input)) invalid('', 'invalid_type');

  let serialized: string;
  try {
    serialized = JSON.stringify(input);
  } catch {
    invalid('', 'invalid_type');
  }
  if (serialized.length > STOREFRONT_LIMITS.maxConfigBytes) {
    invalid('', 'config_too_large');
  }

  assertKnownKeys(input, ROOT_KEYS, '');
  if (input.schemaVersion !== STOREFRONT_SCHEMA_VERSION) {
    invalid('schemaVersion', 'unsupported_schema_version');
  }

  const theme = readTheme(input.theme, 'theme');
  const navbar = readNavbar(input.navbar, 'navbar');
  const announcement = readAnnouncement(input.announcement, 'announcement');
  const footer = readFooter(input.footer, 'footer');

  const sectionsRaw = readArray(input.sections, 'sections');
  if (sectionsRaw.length > STOREFRONT_LIMITS.maxSections) {
    invalid('sections', 'max_items');
  }
  const seenSectionIds = new Set<string>();
  const sections = sectionsRaw.map((raw, index) => readSection(raw, index, seenSectionIds));

  return {
    schemaVersion: STOREFRONT_SCHEMA_VERSION,
    theme,
    navbar,
    announcement,
    footer,
    sections,
  };
}
