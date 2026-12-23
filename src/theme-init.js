import { DEFAULT_THEME, THEME_LOCAL_KEY, normalizeTheme } from './theme.js';

try {
  const saved = globalThis.localStorage?.getItem(THEME_LOCAL_KEY);
  document.documentElement.dataset.theme = normalizeTheme(saved);
} catch {
  document.documentElement.dataset.theme = DEFAULT_THEME;
}
