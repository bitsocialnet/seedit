// Each language's name in that language, so a reader finds their own. Written out rather than taken from
// Intl.DisplayNames, whose names depend on the browser's locale data: Chromium names sq "Albanian", not "Shqip".
const LANGUAGE_NAMES: Record<string, string> = {
  ar: 'العربية',
  bn: 'বাংলা',
  cs: 'Čeština',
  da: 'Dansk',
  de: 'Deutsch',
  el: 'Ελληνικά',
  en: 'English',
  es: 'Español',
  fa: 'فارسی',
  fi: 'Suomi',
  fil: 'Filipino',
  fr: 'Français',
  he: 'עברית',
  hi: 'हिन्दी',
  hu: 'Magyar',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  mr: 'मराठी',
  nl: 'Nederlands',
  no: 'Norsk',
  pl: 'Polski',
  pt: 'Português',
  ro: 'Română',
  ru: 'Русский',
  sq: 'Shqip',
  sv: 'Svenska',
  te: 'తెలుగు',
  th: 'ไทย',
  tr: 'Türkçe',
  uk: 'Українська',
  ur: 'اردو',
  vi: 'Tiếng Việt',
  zh: '中文',
};

/** The interface languages, one per folder in public/translations. */
export const SUPPORTED_LANGUAGES = Object.keys(LANGUAGE_NAMES);

/** A language's name in that language, such as "Deutsch" for de; the code for a language not listed. */
export const getLanguageName = (code: string): string => LANGUAGE_NAMES[code] ?? code;
