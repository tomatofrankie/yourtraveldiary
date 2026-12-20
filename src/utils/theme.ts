import { useEffect, useState } from 'react';

/**
 * Night mode: 'auto' follows the device (prefers-color-scheme),
 * 'light' / 'dark' are explicit picks. Default is auto.
 * The resolved theme is applied as a `dark` class on <html> (Tailwind
 * dark: variant, see index.css) plus color-scheme + theme-color meta.
 * An inline script in index.html applies the same logic before first
 * paint so there is no flash; keep the two in sync.
 */
export type ThemeMode = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'themeMode';
const THEME_EVENT = 'thememodechange';

export const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: '#9333ea',
  dark: '#0e1730',
};

export function getStoredThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  } catch {
    /* storage unavailable */
  }
  return 'auto';
}

export function devicePrefersDark(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return devicePrefersDark() ? 'dark' : 'light';
}

export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode);
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[resolved]);
  return resolved;
}

export function setThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    /* storage unavailable */
  }
  applyTheme(mode);
  window.dispatchEvent(new Event(THEME_EVENT));
}

/**
 * Shared theme state: every toggle instance stays in sync (landing,
 * login, signed-in header), auto mode tracks live device changes.
 */
export function useTheme(): {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
} {
  const [mode, setModeState] = useState<ThemeMode>(() => getStoredThemeMode());
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(getStoredThemeMode()));

  useEffect(() => {
    const sync = () => {
      const current = getStoredThemeMode();
      setModeState(current);
      setResolved(applyTheme(current));
    };
    sync();
    window.addEventListener(THEME_EVENT, sync);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onDeviceChange = () => {
      if (getStoredThemeMode() === 'auto') sync();
    };
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onDeviceChange);
    }
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      if (typeof media.removeEventListener === 'function') {
        media.removeEventListener('change', onDeviceChange);
      }
    };
  }, []);

  return { mode, resolved, setMode: setThemeMode };
}
