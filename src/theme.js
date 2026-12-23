export const DEFAULT_THEME = 'studio-charcoal';
export const THEME_STORAGE_KEY = 'theme';
export const THEME_LOCAL_KEY = 'aftereval-theme';

export const THEMES = Object.freeze([
  Object.freeze({ id: 'studio-charcoal', label: 'Studio Charcoal' }),
  Object.freeze({ id: 'archival-linen', label: 'Archival Linen' }),
  Object.freeze({ id: 'slate-nordic', label: 'Slate Nordic' }),
  Object.freeze({ id: 'espresso-walnut', label: 'Espresso & Walnut' }),
  Object.freeze({ id: 'midnight-graphite', label: 'Midnight Graphite' }),
]);

/** @type {Set<string>} */
const VALID_THEME_IDS = new Set(THEMES.map((t) => t.id));

/**
 * Normalize an arbitrary stored/input value to a valid theme id.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeTheme(value) {
  return typeof value === 'string' && VALID_THEME_IDS.has(value) ? value : DEFAULT_THEME;
}

/**
 * Apply the theme attribute to <html> and mirror to localStorage for zero-FOUC reloads.
 * @param {unknown} value
 * @returns {string}
 */
export function applyTheme(value) {
  const id = normalizeTheme(value);
  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    const prev = root.dataset.theme;
    if (prev && prev !== id) {
      root.classList.add('theme-switching');
      root.dataset.theme = id;
      // Force style flush so transitions stay disabled for this paint only.
      void root.offsetWidth;
      root.classList.remove('theme-switching');
    } else {
      root.dataset.theme = id;
    }
  }
  try {
    globalThis.localStorage?.setItem(THEME_LOCAL_KEY, id);
  } catch {
    // Ignore storage quota or disabled localStorage errors.
  }
  return id;
}

/**
 * Populate and wire a <select> element to chrome.storage.local + live onChanged sync.
 * Never mutates chrome.storage.local on initial read so read-only views leave storage untouched.
 *
 * @param {HTMLSelectElement | null} selectEl
 * @param {{ onChange?: (themeId: string) => void }} [options]
 */
export function initTheme(selectEl, options = {}) {
  const onChange = typeof options.onChange === 'function' ? options.onChange : null;

  let current = normalizeTheme(
    typeof document !== 'undefined' ? document.documentElement?.dataset.theme : DEFAULT_THEME
  );

  if (selectEl) {
    if (selectEl.options.length === 0) {
      for (const theme of THEMES) {
        const opt = document.createElement('option');
        opt.value = theme.id;
        opt.textContent = theme.label;
        selectEl.appendChild(opt);
      }
    }
    selectEl.value = current;
  }

  function syncUI(themeId, notify = false) {
    const next = applyTheme(themeId);
    const changed = next !== current;
    current = next;
    if (selectEl && selectEl.value !== next) {
      selectEl.value = next;
    }
    if (notify && changed) {
      onChange?.(next);
    }
    return next;
  }

  /** @param {unknown} nextTheme */
  async function setTheme(nextTheme) {
    const next = syncUI(nextTheme, true);
    try {
      await chrome.storage?.local?.set({ [THEME_STORAGE_KEY]: next });
    } catch {
      // Theme is still applied locally even if extension storage fails.
    }
    return next;
  }

  function handleSelectChange() {
    if (!selectEl) return;
    setTheme(selectEl.value);
  }

  /**
   * @param {Record<string, chrome.storage.StorageChange>} changes
   * @param {string} areaName
   */
  function handleStorageChanged(changes, areaName) {
    if (areaName !== 'local' || !Object.prototype.hasOwnProperty.call(changes, THEME_STORAGE_KEY)) {
      return;
    }
    syncUI(changes[THEME_STORAGE_KEY]?.newValue, true);
  }

  selectEl?.addEventListener('change', handleSelectChange);
  chrome.storage?.onChanged?.addListener(handleStorageChanged);

  // Hydrate authoritative value from chrome.storage.local without writing back.
  chrome.storage?.local
    ?.get(THEME_STORAGE_KEY)
    .then((data) => {
      syncUI(data?.[THEME_STORAGE_KEY], true);
    })
    .catch(() => {
      // Keep localStorage / default value on storage error.
    });

  return {
    getTheme: () => current,
    setTheme,
    destroy() {
      selectEl?.removeEventListener('change', handleSelectChange);
      chrome.storage?.onChanged?.removeListener(handleStorageChanged);
    },
  };
}
