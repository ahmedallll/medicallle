import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { LanguageCode, translations } from './translations';
import { StorageRepository } from '../services/storage';

import { validateTranslationKeys } from './validateTranslations';

interface LanguageContextType {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => Promise<void>;
  t: (key: string, fallback?: string) => string;
  dir: 'ltr' | 'rtl';
}

const LanguageContext = createContext<LanguageContextType>({
  language: 'fr',
  setLanguage: async () => {},
  t: (key, fallback) => fallback || key,
  dir: 'ltr',
});

const reportedMissingTranslationKeys = new Set<string>();

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<LanguageCode>(() => {
    try {
      const settings = StorageRepository.getSettings();
      if (settings?.language === 'ar' || settings?.language === 'fr') {
        return settings.language;
      }
    } catch {
      // fallback
    }
    return 'fr';
  });

  const dir: 'ltr' | 'rtl' = language === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    validateTranslationKeys();
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
  }, [language, dir]);

  const setLanguage = useCallback(async (newLang: LanguageCode) => {
    // Only allow supported languages
    if (newLang !== 'fr' && newLang !== 'ar') return;

    // 1. Update React state immediately for UI responsiveness
    setLanguageState(newLang);

    // 2. Persist safely in the background
    try {
      const currentSettings = StorageRepository.getSettings();
      if (currentSettings.language !== newLang) {
        const updated = { ...currentSettings, language: newLang };
        await StorageRepository.saveSettings(updated);
      }
    } catch (err) {
      // Failed persistence should not crash the app or block the UI change
      console.warn('[LanguageContext] Failed to persist language preference:', err);
    }
  }, []);

  const t = useCallback((key: string, fallback?: string): string => {
    const dict = translations[language] || translations.fr;
    const translatedValue: unknown = dict?.[key];

    if (typeof translatedValue === 'string') {
      return translatedValue;
    }

    const frenchValue: unknown = translations.fr?.[key];

    if (typeof frenchValue === 'string') {
      if (
        language === 'ar' &&
        !reportedMissingTranslationKeys.has(key)
      ) {
        reportedMissingTranslationKeys.add(key);
        console.warn(
          `[i18n] Missing Arabic translation: "${key}"`
        );
      }

      return frenchValue;
    }

    return typeof fallback === 'string' ? fallback : key;
  }, [language]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t, dir }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useTranslation = () => useContext(LanguageContext);
