import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import en from './en.json';
import es from './es.json';
import fr from './fr.json';

export type Language = 'en' | 'es' | 'fr';

export const SUPPORTED_LANGUAGES: readonly Language[] = ['en', 'es', 'fr'] as const;

type Dict = typeof en;

const dictionaries: Record<Language, Dict> = { en, es, fr };

const STORAGE_KEY = 'hmc_language';

export function cycleLanguage(current: Language): Language {
  if (current === 'en') return 'es';
  if (current === 'es') return 'fr';
  return 'en';
}

function getInitialLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'es' || saved === 'fr') return saved;
    if (typeof navigator !== 'undefined' && navigator.language) {
      const lower = navigator.language.toLowerCase();
      if (lower.startsWith('es')) return 'es';
      if (lower.startsWith('fr')) return 'fr';
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'en';
}

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: (path: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function resolvePath(dict: Dict, path: string): string {
  const parts = path.split('.');
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return path;
    }
  }
  return typeof current === 'string' ? current : path;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(getInitialLanguage);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = (next: Language) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
    } catch {
      // Ignore storage errors
    }
  };

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      toggleLang: () => setLang(cycleLanguage(lang)),
      t: (path: string) => resolvePath(dictionaries[lang], path),
    }),
    [lang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
