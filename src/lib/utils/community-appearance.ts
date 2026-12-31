const colorFields = ['primaryColor', 'secondaryColor'] as const;
const imageFields = ['avatarUrl', 'bannerUrl', 'backgroundUrl'] as const;
export type AppearanceField = (typeof colorFields)[number] | (typeof imageFields)[number];
export type SuggestedAppearance = Partial<Record<AppearanceField, unknown>>;

export const isAppearanceColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

const imageUrl = (value: unknown) => {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url.href;
  } catch {
    return;
  }
};

// Older communities can have other color formats or URL schemes. Leave them alone on unrelated edits.
export const isValidAppearanceEdit = (next?: SuggestedAppearance, previous?: SuggestedAppearance) => {
  const changed = (field: AppearanceField) => next?.[field] !== undefined && next[field] !== previous?.[field];
  return colorFields.every((field) => !changed(field) || isAppearanceColor(next?.[field])) && imageFields.every((field) => !changed(field) || imageUrl(next?.[field]));
};

// WCAG sRGB relative luminance. Only opaque colors can establish a known contrast over artwork.
const luminance = (hex: string) => {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
};

const contrast = (a: string, b: string) => {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
};

const readablePair = (hex: string) => (contrast(hex, '#000000') >= contrast(hex, '#ffffff') ? '#000000' : '#ffffff');

const titleColors = (text: unknown, background: unknown) => {
  if (isAppearanceColor(background)) {
    const color = isAppearanceColor(text) && contrast(text, background) >= 4.5 ? text : readablePair(background);
    return { color, backgroundColor: background };
  }
  if (isAppearanceColor(text)) return { color: text, backgroundColor: readablePair(text) };
};

// Only the five structured fields are used. A community cannot supply a stylesheet, a rule or a CSS URL.
export const getCommunityAppearance = (suggested: SuggestedAppearance | undefined, showImages: boolean) => {
  if (!suggested) return;
  const title = titleColors(suggested.primaryColor, suggested.secondaryColor);
  const banner = showImages ? imageUrl(suggested.bannerUrl) : undefined;
  const background = showImages ? imageUrl(suggested.backgroundUrl) : undefined;
  const icon = showImages ? imageUrl(suggested.avatarUrl) : undefined;
  if (title || banner || background || icon) return { title, banner, background, icon };
};
