/**
 * Internationalisation. Portuguese is the default; English is secondary.
 *
 * A tiny typed wrapper rather than a full i18n runtime: the platform needs
 * exactly two static dictionaries, and this keeps key lookups type-checked
 * at compile time (a missing key is a build error, not a runtime "??").
 */
import { createContext, createElement, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Locale } from '@manifesto/types';
import { pt, type TranslationSchema } from './pt';
import { en } from './en';

const DICTIONARIES: Record<Locale, TranslationSchema> = { pt, en };
const STORAGE_KEY = 'manifesto.locale';

/** Dot-separated paths into the dictionary, e.g. `task.newTask`. */
type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : T[K] extends Record<string, unknown>
      ? Leaves<T[K], `${Prefix}${K}.`>
      : never;
}[keyof T & string];

export type TranslationKey = Leaves<TranslationSchema>;

function resolve(dictionary: TranslationSchema, key: string): string {
  const value = key.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object' && part in acc) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, dictionary);

  // A missing key is a bug: surface it loudly in development.
  if (typeof value !== 'string') {
    if (import.meta.env.DEV) console.warn(`[i18n] missing translation key: ${key}`);
    return key;
  }
  return value;
}

export type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translate;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  defaultLocale = 'pt',
}: {
  children: ReactNode;
  defaultLocale?: Locale;
}): ReactNode {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    return stored === 'pt' || stored === 'en' ? stored : defaultLocale;
  });

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    localStorage.setItem(STORAGE_KEY, next);
    document.documentElement.lang = next;
  }, []);

  const t = useCallback<Translate>(
    (key, params) => {
      let text = resolve(DICTIONARIES[locale], key);
      if (params) {
        for (const [name, value] of Object.entries(params)) {
          text = text.replaceAll(`{{${name}}}`, String(value));
        }
      }
      return text;
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside an I18nProvider');
  return context;
}

/** Formats a date consistently across the app. */
export function formatDate(value: string | Date | null | undefined, locale: Locale = 'pt'): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(locale === 'pt' ? 'pt-PT' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value: string | Date | null | undefined, locale: Locale = 'pt'): string {
  if (!value) return '—';
  return new Date(value).toLocaleString(locale === 'pt' ? 'pt-PT' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "há 3 dias" / "in 2 hours" — relative time without an extra dependency. */
export function formatRelative(value: string | Date | null | undefined, locale: Locale = 'pt'): string {
  if (!value) return '—';
  const target = new Date(value).getTime();
  const diffSeconds = Math.round((target - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(locale === 'pt' ? 'pt-PT' : 'en-GB', { numeric: 'auto' });

  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];

  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds) {
      return formatter.format(Math.round(diffSeconds / seconds), unit);
    }
  }
  return formatter.format(diffSeconds, 'second');
}
