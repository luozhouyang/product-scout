import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pi.theme';
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (preference === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return preference;
}

export function applyTheme(target: HTMLElement, theme: ResolvedTheme): void {
  target.classList.toggle('dark', theme === 'dark');
  target.dataset['theme'] = theme;
}

let cachedPreference: ThemePreference | undefined;

export async function readThemePreference(): Promise<ThemePreference> {
  try {
    const stored = await browser.storage.local.get(THEME_STORAGE_KEY);
    const value = stored[THEME_STORAGE_KEY];
    cachedPreference = isThemePreference(value) ? value : DEFAULT_THEME_PREFERENCE;
  } catch {
    cachedPreference = DEFAULT_THEME_PREFERENCE;
  }
  return cachedPreference;
}

export async function writeThemePreference(preference: ThemePreference): Promise<void> {
  await browser.storage.local.set({ [THEME_STORAGE_KEY]: preference });
}

/**
 * Applies the stored theme (or the OS theme when set to "system") and keeps it
 * in sync with both the media query and changes made in another extension page.
 * Returns a cleanup for the listeners.
 */
export async function applyStoredTheme(target: HTMLElement): Promise<() => void> {
  let preference = await readThemePreference();
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const render = (): void => {
    applyTheme(target, resolveTheme(preference, media.matches));
  };

  render();

  const onMediaChange = (): void => {
    if (preference === 'system') {
      render();
    }
  };
  media.addEventListener('change', onMediaChange);

  const onStorageChange: Parameters<typeof browser.storage.onChanged.addListener>[0] = (
    changes,
    areaName,
  ) => {
    if (areaName !== 'local' || !(THEME_STORAGE_KEY in changes)) {
      return;
    }
    const next = changes[THEME_STORAGE_KEY]?.newValue;
    if (isThemePreference(next)) {
      preference = next;
      render();
    }
  };
  browser.storage.onChanged.addListener(onStorageChange);

  return () => {
    media.removeEventListener('change', onMediaChange);
    browser.storage.onChanged.removeListener(onStorageChange);
  };
}

export interface ThemeControl {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
}

/** Settings-page control; the document itself is kept in sync by `main.tsx`. */
export function useThemePreference(): ThemeControl {
  const [preference, setPreferenceState] = useState<ThemePreference>(
    cachedPreference ?? DEFAULT_THEME_PREFERENCE,
  );

  useEffect(() => {
    let cancelled = false;
    void readThemePreference().then((next) => {
      if (!cancelled) {
        setPreferenceState(next);
      }
    });

    const onStorageChange: Parameters<typeof browser.storage.onChanged.addListener>[0] = (
      changes,
      areaName,
    ) => {
      if (areaName !== 'local' || !(THEME_STORAGE_KEY in changes)) {
        return;
      }
      const next = changes[THEME_STORAGE_KEY]?.newValue;
      if (isThemePreference(next)) {
        setPreferenceState(next);
      }
    };

    try {
      browser.storage.onChanged.addListener(onStorageChange);
    } catch {
      // Storage is unavailable in unit tests; the default preference stands.
    }

    return () => {
      cancelled = true;
      try {
        browser.storage.onChanged.removeListener(onStorageChange);
      } catch {
        // Ignore a missing listener registry.
      }
    };
  }, []);

  return {
    preference,
    setPreference: (next) => {
      setPreferenceState(next);
      void writeThemePreference(next).catch(() => undefined);
    },
  };
}
