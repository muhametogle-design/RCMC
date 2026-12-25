import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { TRANSLATIONS, getEnumLabel, type Language, type TranslationKey } from '@rcms/shared';

interface LanguageContextValue {
  lang: Language;
  setLang: (l: Language) => void;
  t: (key: TranslationKey) => string;
  enumLabel: (group: string, value: string) => string;
  /** Pick localized field from *_so/*_en pair objects. */
  pick: (so: string | undefined | null, en: string | undefined | null) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('rcms-lang') : null;
    return saved === 'en' ? 'en' : 'so'; // Somali is the default language
  });

  const setLang = useCallback((l: Language) => {
    setLangState(l);
    try {
      window.localStorage.setItem('rcms-lang', l);
    } catch {
      // storage unavailable
    }
    document.documentElement.lang = l;
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      t: (key) => TRANSLATIONS[lang][key] ?? TRANSLATIONS.en[key] ?? key,
      enumLabel: (group, v) => getEnumLabel(lang, group, v),
      pick: (so, en) => (lang === 'so' ? so ?? en ?? '' : en ?? so ?? ''),
    }),
    [lang, setLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLang(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLang must be used within LanguageProvider');
  return ctx;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    timeZone: 'Africa/Mogadishu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { timeZone: 'Africa/Mogadishu', year: 'numeric', month: '2-digit', day: '2-digit' });
}
