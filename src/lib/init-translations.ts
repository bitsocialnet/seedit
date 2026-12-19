import i18next from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import { SUPPORTED_LANGUAGES } from './languages';
import { translationBackend } from './translation-backend';

i18next
  .use(translationBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    fallbackLng: 'en',
    showSupportNotice: false,
    supportedLngs: SUPPORTED_LANGUAGES,

    ns: ['default'],
    defaultNS: 'default',
  });
