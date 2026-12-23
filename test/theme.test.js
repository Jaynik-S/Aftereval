import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_THEME,
  THEMES,
  THEME_LOCAL_KEY,
  THEME_STORAGE_KEY,
  applyTheme,
  initTheme,
  normalizeTheme,
} from '../src/theme.js';

test('normalizeTheme validates known theme ids and falls back to studio-charcoal', () => {
  assert.equal(DEFAULT_THEME, 'studio-charcoal');
  assert.equal(THEMES.length, 5);
  for (const theme of THEMES) {
    assert.equal(normalizeTheme(theme.id), theme.id);
  }
  assert.equal(normalizeTheme('unknown'), DEFAULT_THEME);
  assert.equal(normalizeTheme(''), DEFAULT_THEME);
  assert.equal(normalizeTheme(null), DEFAULT_THEME);
  assert.equal(normalizeTheme(undefined), DEFAULT_THEME);
});

test('initTheme hydrates, persists on change, and live-syncs via chrome.storage.onChanged', async () => {
  const localMap = new Map();
  const chromeStore = new Map([[THEME_STORAGE_KEY, 'archival-linen']]);
  let chromeSetCalls = 0;
  const listeners = new Set();

  const origDoc = globalThis.document;
  const origLocalStorage = globalThis.localStorage;
  const origChrome = globalThis.chrome;

  const docEl = {
    dataset: { theme: DEFAULT_THEME },
    classList: {
      add() {},
      remove() {},
    },
    offsetWidth: 0,
  };
  const selectListeners = new Map();
  const selectEl = {
    value: DEFAULT_THEME,
    options: [],
    appendChild(opt) {
      this.options.push(opt);
    },
    addEventListener(type, fn) {
      selectListeners.set(type, fn);
    },
    removeEventListener(type) {
      selectListeners.delete(type);
    },
  };

  globalThis.document = /** @type {any} */ ({
    documentElement: docEl,
    createElement(tag) {
      return { tag, value: '', textContent: '' };
    },
  });
  globalThis.localStorage = /** @type {any} */ ({
    getItem: (k) => (localMap.has(k) ? localMap.get(k) : null),
    setItem: (k, v) => localMap.set(k, String(v)),
  });
  globalThis.chrome = /** @type {any} */ ({
    storage: {
      local: {
        async get(key) {
          return chromeStore.has(key) ? { [key]: chromeStore.get(key) } : {};
        },
        async set(obj) {
          chromeSetCalls += 1;
          for (const [k, v] of Object.entries(obj)) {
            chromeStore.set(k, v);
          }
        },
      },
      onChanged: {
        addListener(fn) {
          listeners.add(fn);
        },
        removeListener(fn) {
          listeners.delete(fn);
        },
      },
    },
  });

  try {
    assert.equal(applyTheme('slate-nordic'), 'slate-nordic');
    assert.equal(docEl.dataset.theme, 'slate-nordic');
    assert.equal(localMap.get(THEME_LOCAL_KEY), 'slate-nordic');

    const seen = [];
    const controller = initTheme(/** @type {any} */ (selectEl), {
      onChange: (id) => seen.push(id),
    });

    assert.equal(selectEl.options.length, 5);
    // Allow initial async chrome.storage.local.get to resolve.
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(controller.getTheme(), 'archival-linen');
    assert.equal(docEl.dataset.theme, 'archival-linen');
    assert.equal(selectEl.value, 'archival-linen');
    assert.equal(localMap.get(THEME_LOCAL_KEY), 'archival-linen');
    assert.equal(chromeSetCalls, 0);

    // User selects a new theme via dropdown.
    selectEl.value = 'midnight-graphite';
    selectListeners.get('change')();
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(controller.getTheme(), 'midnight-graphite');
    assert.equal(docEl.dataset.theme, 'midnight-graphite');
    assert.equal(chromeStore.get(THEME_STORAGE_KEY), 'midnight-graphite');
    assert.equal(localMap.get(THEME_LOCAL_KEY), 'midnight-graphite');
    assert.equal(chromeSetCalls, 1);

    // External live sync via chrome.storage.onChanged (e.g. from popup or another review tab).
    for (const fn of listeners) {
      fn({ [THEME_STORAGE_KEY]: { oldValue: 'midnight-graphite', newValue: 'espresso-walnut' } }, 'local');
    }
    assert.equal(controller.getTheme(), 'espresso-walnut');
    assert.equal(docEl.dataset.theme, 'espresso-walnut');
    assert.equal(selectEl.value, 'espresso-walnut');
    assert.equal(localMap.get(THEME_LOCAL_KEY), 'espresso-walnut');
    assert.deepEqual(seen, ['archival-linen', 'midnight-graphite', 'espresso-walnut']);

    controller.destroy();
    assert.equal(listeners.size, 0);
  } finally {
    globalThis.document = origDoc;
    globalThis.localStorage = origLocalStorage;
    globalThis.chrome = origChrome;
  }
});
