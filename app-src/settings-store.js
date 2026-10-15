// Settings persistence via localStorage, scoped to this file:// page --
// the same mechanism QuickNotes already uses successfully in browser mode.

const STORAGE_KEY = 'json-diff.settings.v1';

const DEFAULTS = {
  ignoreKeys: ['height', 'width', 'x', 'y'],
  ignoreArrayOrder: true,
  syncScroll: true,
  showMoved: true,
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage unavailable (e.g. private/blocked storage) -- settings
    // just won't persist across restarts, nothing else depends on this.
  }
}
