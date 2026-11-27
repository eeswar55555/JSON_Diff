// Settings persistence via localStorage, scoped to this file:// page.

const STORAGE_KEY = 'json-diff.settings.v1';

const DEFAULTS = {
  ignoreKeys: ['height', 'width', 'x', 'y'],
  ignoreArrayOrder: true,
  syncScroll: true,
  showMoved: true,
  theme: 'system', // 'system' | 'light' | 'dark'
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULTS, ...parsed };
    // Guard against a hand-edited or corrupted store.
    if (!Array.isArray(merged.ignoreKeys)) merged.ignoreKeys = [...DEFAULTS.ignoreKeys];
    merged.ignoreKeys = merged.ignoreKeys.filter((k) => typeof k === 'string' && k.length > 0);
    if (!['system', 'light', 'dark'].includes(merged.theme)) merged.theme = 'system';
    return merged;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage unavailable: settings just won't persist across restarts.
  }
}
