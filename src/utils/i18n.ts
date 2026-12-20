import { useState, useEffect } from 'react';

type Translations = Record<string, string>;

let zhTW: Translations | null = null;

async function loadZhTW(): Promise<Translations> {
  if (zhTW) return zhTW;
  const { default: data } = await import('./i18n.zhTW');
  zhTW = data;
  return zhTW;
}

/**
 * Map the device/browser language preferences to an app language.
 * First supported preference wins:
 * - zh-HK / zh-TW / zh-MO / zh-Hant*  -> 繁體中文 (zh-TW pack)
 * - other zh* (zh-CN, zh-Hans, bare zh) -> 繁體中文 too: the app has no
 *   Simplified pack, and Traditional is closer than English for a
 *   Chinese-reading user.
 * - ja* -> 日本語 (via Google Translate, as before)
 * - en* -> English
 * - anything else / empty -> English
 */
export function detectLanguage(languages: readonly string[] = []): string {
  for (const raw of languages) {
    if (!raw) continue;
    const lang = raw.trim().toLowerCase().replace(/_/g, '-');
    if (!lang) continue;
    if (lang === 'ja' || lang.startsWith('ja-')) return 'ja';
    if (lang === 'zh' || lang.startsWith('zh-')) return 'zh-TW';
    if (lang === 'en' || lang.startsWith('en-')) return 'en';
    // Unsupported preference: keep scanning — a later supported
    // language in the device list should still win over the fallback.
  }
  return 'en';
}

// Languages a user may have explicitly picked in the past, including
// legacy Google-Translate codes no longer offered in the picker.
const EXPLICIT_LANGUAGES = new Set(['en', 'zh-TW', 'ja', 'zh-CN', 'ko']);

/**
 * Resolve the language to use on load: an explicit user pick
 * (userPickedLanguage, only ever written by the language switcher)
 * always wins; otherwise follow the device setting. The derived
 * result is cached in appLanguage for t() and other readers — that
 * cache is rewritten on every load, so it never poisons detection.
 */
export function resolveInitialLanguage(): string {
  const userPicked = localStorage.getItem('userPickedLanguage');
  const deviceLanguages =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || 'en'];
  const lang =
    userPicked && EXPLICIT_LANGUAGES.has(userPicked)
      ? userPicked
      : detectLanguage(deviceLanguages);
  localStorage.setItem('appLanguage', lang);
  document.documentElement.lang = lang;
  return lang;
}

export function getAppLanguage(): string {
  return localStorage.getItem('appLanguage') || resolveInitialLanguage();
}

export function t(key: string): string {
  const lang = getAppLanguage();
  if (lang === 'zh-TW' && zhTW) return zhTW[key] ?? key;
  return key;
}

export function useTranslation() {
  const [lang, setLang] = useState(() => resolveInitialLanguage());
  const [ready, setReady] = useState(() => {
    const l = getAppLanguage();
    return l !== 'zh-TW' || zhTW !== null;
  });

  useEffect(() => {
    const handler = async () => {
      const current = getAppLanguage();
      if (current === 'zh-TW' && !zhTW) {
        await loadZhTW();
        setReady(true);
      }
      setLang(current);
    };
    window.addEventListener('languagechange', handler);
    // Load on mount if zh-TW is already selected
    handler();
    return () => window.removeEventListener('languagechange', handler);
  }, []);

  const translate = (key: string): string => {
    if (lang === 'zh-TW' && zhTW) return zhTW[key] ?? key;
    return key;
  };

  return { t: translate, lang, ready };
}
