/**
 * Storefront homepage builder — shared constants and canonical config shapes
 * (STOREFRONT-HOMEPAGE-BUILDER-IMPLEMENTATION-PLAN.md §6.3, §7.1).
 *
 * Pure module: no Nest/Mongoose imports, so the validator and the service can both build on
 * it, and the storefront/vendorFront type mirrors can be checked against one source of truth.
 */

export const STOREFRONT_SCHEMA_VERSION = 1 as const;

/** Seller-authored storefront text is stored per locale and resolved at render time. */
export const STOREFRONT_LOCALES = ['en', 'ar', 'fr'] as const;
export type StorefrontLocale = (typeof STOREFRONT_LOCALES)[number];

export interface StorefrontLocalizedText {
  en: string;
  ar: string;
  fr: string;
}

export function emptyStorefrontText(): StorefrontLocalizedText {
  return { en: '', ar: '', fr: '' };
}

/**
 * Legacy single-language payloads had no locale metadata; the text was shown in every locale.
 * Normalizing it into every slot keeps existing published storefronts displaying unchanged.
 */
export function legacyStorefrontText(value: string): StorefrontLocalizedText {
  return { en: value, ar: value, fr: value };
}

export const STOREFRONT_MODES = ['default', 'custom'] as const;
export type StorefrontMode = (typeof STOREFRONT_MODES)[number];

export const STOREFRONT_FONTS = ['plex', 'cairo', 'tajawal'] as const;
export type StorefrontFont = (typeof STOREFRONT_FONTS)[number];

export const STOREFRONT_BUTTON_SHAPES = ['square', 'rounded'] as const;
export type StorefrontButtonShape = (typeof STOREFRONT_BUTTON_SHAPES)[number];

export const STOREFRONT_IMAGE_RATIOS = ['1/1', '4/5', '3/4'] as const;
export type StorefrontImageRatio = (typeof STOREFRONT_IMAGE_RATIOS)[number];

export const STOREFRONT_TEXT_ALIGNS = ['start', 'center', 'end'] as const;
export type StorefrontTextAlign = (typeof STOREFRONT_TEXT_ALIGNS)[number];

export const STOREFRONT_TEXT_POSITIONS = ['top', 'middle', 'bottom'] as const;
export type StorefrontTextPosition = (typeof STOREFRONT_TEXT_POSITIONS)[number];

export const STOREFRONT_IMAGE_POSITIONS = ['start', 'end'] as const;
export type StorefrontImagePosition = (typeof STOREFRONT_IMAGE_POSITIONS)[number];

export const STOREFRONT_NAVBAR_VARIANTS = ['search', 'categories'] as const;
export type StorefrontNavbarVariant = (typeof STOREFRONT_NAVBAR_VARIANTS)[number];

export const STOREFRONT_BRAND_DISPLAYS = ['logoAndName', 'logoOnly', 'nameOnly'] as const;
export type StorefrontBrandDisplay = (typeof STOREFRONT_BRAND_DISPLAYS)[number];

export const STOREFRONT_LOGO_SHAPES = ['circle', 'square'] as const;
export type StorefrontLogoShape = (typeof STOREFRONT_LOGO_SHAPES)[number];

export const STOREFRONT_HERO_LAYOUTS = ['fullWidth', 'split', 'background'] as const;
export type StorefrontHeroLayout = (typeof STOREFRONT_HERO_LAYOUTS)[number];

export const STOREFRONT_HERO_HEIGHTS = ['compact', 'medium', 'tall'] as const;
export type StorefrontHeroHeight = (typeof STOREFRONT_HERO_HEIGHTS)[number];

export const STOREFRONT_CATEGORY_DISPLAY_STYLES = ['slider', 'imageGrid'] as const;
export type StorefrontCategoryDisplayStyle =
  (typeof STOREFRONT_CATEGORY_DISPLAY_STYLES)[number];

/** Pre-upgrade value accepted on read/save and normalized to `slider`. */
export const STOREFRONT_LEGACY_CATEGORY_DISPLAY_STYLES = ['cards'] as const;

export const STOREFRONT_CATEGORY_COLUMNS = [2, 3, 4] as const;
export type StorefrontCategoryColumns = (typeof STOREFRONT_CATEGORY_COLUMNS)[number];

export const STOREFRONT_CATEGORY_ROWS = [1, 2, 3] as const;
export type StorefrontCategoryRows = (typeof STOREFRONT_CATEGORY_ROWS)[number];

export const STOREFRONT_CATEGORY_SHAPES = ['rounded', 'circle'] as const;
export type StorefrontCategoryShape = (typeof STOREFRONT_CATEGORY_SHAPES)[number];

export const STOREFRONT_CATEGORY_DEFAULTS = {
  displayStyle: 'slider',
  columns: 4,
  rows: 1,
  imageShape: 'rounded',
  showImages: true,
  showBoxes: false,
} as const satisfies {
  displayStyle: StorefrontCategoryDisplayStyle;
  columns: StorefrontCategoryColumns;
  rows: StorefrontCategoryRows;
  imageShape: StorefrontCategoryShape;
  showImages: boolean;
  showBoxes: boolean;
};

export const STOREFRONT_PROMO_LAYOUTS = ['fullWidth', 'split', 'background'] as const;
export type StorefrontPromoLayout = (typeof STOREFRONT_PROMO_LAYOUTS)[number];

export const STOREFRONT_PROMO_IMAGE_HEIGHTS = ['auto', 'full'] as const;
export type StorefrontPromoImageHeight = (typeof STOREFRONT_PROMO_IMAGE_HEIGHTS)[number];

/** Curated decorative icons for the Store Highlights grid (mapped to Lucide on the frontends). */
export const STOREFRONT_FEATURE_ICONS = [
  'truck',
  'package',
  'packageCheck',
  'creditCard',
  'banknote',
  'shieldCheck',
  'badgeCheck',
  'refreshCcw',
  'repeat',
  'headphones',
  'heart',
  'gift',
  'clock',
  'mapPin',
  'shoppingBag',
  'checkCircle',
  'store',
  'sparkles',
  'messageCircle',
  'phone',
  'wallet',
] as const;
export type StorefrontFeatureIcon = (typeof STOREFRONT_FEATURE_ICONS)[number];

export const STOREFRONT_SECTION_TYPES = [
  'hero',
  'imageWithText',
  'categories',
  'productCollection',
  'promoBanner',
  'faq',
  'featuresGrid',
] as const;
export type StorefrontSectionType = (typeof STOREFRONT_SECTION_TYPES)[number];

export const STOREFRONT_SECTION_SPACING_MODES = ['auto', 'custom'] as const;
export type StorefrontSectionSpacingMode =
  (typeof STOREFRONT_SECTION_SPACING_MODES)[number];

/**
 * Per-section spacing, expressed in whole pixels. `auto` (the default) keeps the
 * built-in responsive Tailwind spacing; `custom` replaces it with fixed pixel values at every
 * viewport size (the storefront applies them as inline style overrides).
 */
export interface StorefrontSectionSpacing {
  mode: StorefrontSectionSpacingMode;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const STOREFRONT_SECTION_SPACING_DEFAULTS: StorefrontSectionSpacing = {
  mode: 'auto',
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
};

export const STOREFRONT_SECTION_SPACING_MAX = 400;

export const STOREFRONT_LIMITS = {
  maxSections: 20,
  maxHeroSlides: 3,
  minHeroSlides: 1,
  maxCategoryIds: 24,
  minManualProducts: 1,
  maxManualProducts: 12,
  minCollectionLimit: 1,
  maxCollectionLimit: 12,
  maxConfigBytes: 64 * 1024,
  maxHeading: 120,
  maxDescription: 1000,
  maxHeroSlideDescription: 500,
  maxPromoDescription: 500,
  maxButtonText: 40,
  maxSectionTitle: 80,
  maxAnnouncementText: 200,
  maxImageUrl: 2048,
  maxFaqItems: 50,
  maxFaqSubtitle: 300,
  maxFaqQuestion: 300,
  maxFaqAnswer: 2000,
  maxFeatureItems: 24,
  maxFeaturesSubtitle: 300,
  maxFeatureHeading: 80,
  maxFeatureDescription: 300,
} as const;

export const STOREFRONT_COLOR_DEFAULTS: StorefrontThemeColors = {
  primary: '#724444',
  secondary: '#C5A059',
  background: '#F9F7F2',
  text: '#333333',
  buttonBg: '#724444',
  buttonText: '#F9F7F2',
};

export interface StorefrontThemeColors {
  primary: string;
  secondary: string;
  background: string;
  text: string;
  buttonBg: string;
  buttonText: string;
}

export interface StorefrontProductCardConfig {
  showImage: boolean;
  showStoreName: boolean;
  showName: boolean;
  showDescription: boolean;
  showPrice: boolean;
}

export interface StorefrontTheme {
  colors: StorefrontThemeColors;
  font: StorefrontFont;
  buttonShape: StorefrontButtonShape;
  productImageRatio: StorefrontImageRatio;
  productCard: StorefrontProductCardConfig;
}

export interface StorefrontNavbarConfig {
  variant: StorefrontNavbarVariant;
  brandDisplay: StorefrontBrandDisplay;
  logoShape: StorefrontLogoShape;
}

export interface StorefrontAnnouncementConfig {
  enabled: boolean;
  text: StorefrontLocalizedText;
  backgroundColor: string;
  textColor: string;
  textAlign: StorefrontTextAlign;
}

export interface StorefrontFooterConfig {
  backgroundColor: string;
  textColor: string;
  showLogo: boolean;
}

export interface StorefrontHeroSlide {
  id: string;
  desktopImage: string;
  mobileImage: string | null;
  heading: StorefrontLocalizedText;
  description: StorefrontLocalizedText;
}

export interface StorefrontHeroSection {
  id: string;
  type: 'hero';
  enabled: boolean;
  spacing: StorefrontSectionSpacing;
  layout: StorefrontHeroLayout;
  height: StorefrontHeroHeight;
  textAlign: StorefrontTextAlign;
  textPosition: StorefrontTextPosition;
  textColor: string;
  buttonText: StorefrontLocalizedText;
  slides: StorefrontHeroSlide[];
}

export interface StorefrontImageWithTextSection {
  id: string;
  type: 'imageWithText';
  enabled: boolean;
  spacing: StorefrontSectionSpacing;
  image: string;
  imagePosition: StorefrontImagePosition;
  heading: StorefrontLocalizedText;
  description: StorefrontLocalizedText;
  buttonText: StorefrontLocalizedText;
  textColor: string;
  backgroundColor: string;
  textAlign: StorefrontTextAlign;
}

export interface StorefrontCategoriesSection {
  id: string;
  type: 'categories';
  enabled: boolean;
  spacing: StorefrontSectionSpacing;
  title: StorefrontLocalizedText;
  categoryIds: string[];
  displayStyle: StorefrontCategoryDisplayStyle;
  columns: StorefrontCategoryColumns;
  rows: StorefrontCategoryRows;
  imageShape: StorefrontCategoryShape;
  showImages: boolean;
  showBoxes: boolean;
}

export type StorefrontProductCollectionSource =
  | { kind: 'manual'; productIds: string[] }
  | { kind: 'category'; categoryId: string }
  | { kind: 'latest' };

export interface StorefrontProductCollectionSection {
  id: string;
  type: 'productCollection';
  enabled: boolean;
  spacing: StorefrontSectionSpacing;
  title: StorefrontLocalizedText;
  source: StorefrontProductCollectionSource;
  limit: number;
}

export interface StorefrontPromoBannerSection {
  id: string;
  type: 'promoBanner';
  enabled: boolean;
  spacing: StorefrontSectionSpacing;
  productId: string;
  boxId: string | null;
  image: string | null;
  mobileImage: string | null;
  imageHeight: StorefrontPromoImageHeight;
  heading: StorefrontLocalizedText;
  description: StorefrontLocalizedText;
  layout: StorefrontPromoLayout;
  textColor: string;
  backgroundColor: string;
  textAlign: StorefrontTextAlign;
}

export interface StorefrontFaqItem {
  id: string;
  question: StorefrontLocalizedText;
  answer: StorefrontLocalizedText;
}

/**
 * Ordered FAQ content. Item order is the array order (same convention as categoryIds /
 * productIds); there is no redundant `order` field. Item count is capped by `maxFaqItems`
 * and the whole payload is still bounded by `maxConfigBytes`.
 */
export interface StorefrontFaqSection {
  id: string;
  type: 'faq';
  enabled: boolean;
  spacing: StorefrontSectionSpacing;
  title: StorefrontLocalizedText;
  subtitle: StorefrontLocalizedText;
  items: StorefrontFaqItem[];
}

export interface StorefrontFeaturesGridItem {
  id: string;
  icon: StorefrontFeatureIcon;
  heading: StorefrontLocalizedText;
  description: StorefrontLocalizedText;
}

/**
 * Ordered store highlights (features grid). Item order is the array order (same convention as
 * FAQ items / categoryIds / productIds); there is no redundant `order` field. Item count is
 * capped by `maxFeatureItems` and the whole payload is still bounded by `maxConfigBytes`.
 */
export interface StorefrontFeaturesGridSection {
  id: string;
  type: 'featuresGrid';
  enabled: boolean;
  spacing: StorefrontSectionSpacing;
  title: StorefrontLocalizedText;
  subtitle: StorefrontLocalizedText;
  items: StorefrontFeaturesGridItem[];
}

export type StorefrontSection =
  | StorefrontHeroSection
  | StorefrontImageWithTextSection
  | StorefrontCategoriesSection
  | StorefrontProductCollectionSection
  | StorefrontPromoBannerSection
  | StorefrontFaqSection
  | StorefrontFeaturesGridSection;

export interface StorefrontConfigPayload {
  schemaVersion: typeof STOREFRONT_SCHEMA_VERSION;
  theme: StorefrontTheme;
  navbar: StorefrontNavbarConfig;
  announcement: StorefrontAnnouncementConfig;
  footer: StorefrontFooterConfig;
  sections: StorefrontSection[];
}

/** Server-materialized starter payload. Never written unless the seller saves a draft. */
export function createDefaultStorefrontConfig(): StorefrontConfigPayload {
  return {
    schemaVersion: STOREFRONT_SCHEMA_VERSION,
    theme: {
      colors: { ...STOREFRONT_COLOR_DEFAULTS },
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
    navbar: { variant: 'search', brandDisplay: 'logoAndName', logoShape: 'circle' },
    announcement: {
      enabled: false,
      text: emptyStorefrontText(),
      backgroundColor: '#724444',
      textColor: '#F9F7F2',
      textAlign: 'center',
    },
    footer: {
      backgroundColor: '#724444',
      textColor: '#F9F7F2',
      showLogo: true,
    },
    sections: [],
  };
}
