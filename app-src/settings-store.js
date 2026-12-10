// Settings persistence via localStorage, scoped to this file:// page.

const STORAGE_KEY = 'json-diff.settings.v1';

export const DEFAULT_IGNORE_FIELDS = [
  { name: 'height', active: true },
  { name: 'width', active: true },
  { name: 'x', active: true },
  { name: 'y', active: true },
];

const DEFAULTS = {
  ignoreFields: DEFAULT_IGNORE_FIELDS,
  ignoreArrayOrder: true,
  syncScroll: true,
  showMoved: true,
  theme: 'system', // 'system' | 'light' | 'dark'
};

/**
 * Normalize an untrusted ignore-fields list (either the current
 * `{ name, active }[]` format or the legacy `string[]` format).
 * Drops invalid/empty entries and deduplicates by exact field name.
 */
export function normalizeIgnoreFields(raw, fallback = DEFAULT_IGNORE_FIELDS) {
  if (!Array.isArray(raw)) {
    return fallback.map((f) => ({ name: f.name, active: f.active }));
  }
  const seen = new Set();
  const result = [];
  for (const item of raw) {
    let name;
    let active = true;
    if (typeof item === 'string') {
      name = item;
    } else if (item && typeof item === 'object' && typeof item.name === 'string') {
      name = item.name;
      active = typeof item.active === 'boolean' ? item.active : true;
    } else {
      continue;
    }
    if (name.length === 0 || seen.has(name)) continue;
    seen.add(name);
    result.push({ name, active });
  }
  return result;
}

/** Return the list of active field names to exclude during comparison. */
export function getActiveIgnoreKeys(ignoreFields) {
  if (!Array.isArray(ignoreFields)) return [];
  return ignoreFields.filter((f) => f && f.active === true && typeof f.name === 'string' && f.name.length > 0).map((f) => f.name);
}

/** Parse comma-separated field names and append any new ones as active. */
export function addIgnoreFields(ignoreFields, rawInput) {
  const base = normalizeIgnoreFields(ignoreFields, []);
  if (typeof rawInput !== 'string') return base;
  const names = rawInput
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) return base;
  const seen = new Set(base.map((f) => f.name));
  const next = [...base];
  for (const name of names) {
    if (!seen.has(name)) {
      seen.add(name);
      next.push({ name, active: true });
    }
  }
  return next;
}

/** Toggle the active state of a single field by name. */
export function toggleIgnoreField(ignoreFields, name) {
  const base = normalizeIgnoreFields(ignoreFields, []);
  return base.map((f) => (f.name === name ? { ...f, active: !f.active } : f));
}

/** Remove a single field by name. */
export function removeIgnoreField(ignoreFields, name) {
  const base = normalizeIgnoreFields(ignoreFields, []);
  return base.filter((f) => f.name !== name);
}

export function loadSettings(storage = globalThis.localStorage) {
  const cloneDefaults = () => ({
    ...DEFAULTS,
    ignoreFields: DEFAULT_IGNORE_FIELDS.map((f) => ({ ...f })),
  });
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return cloneDefaults();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return cloneDefaults();
    const merged = { ...cloneDefaults(), ...parsed };
    // Migrate legacy `ignoreKeys: string[]` if `ignoreFields` is not present.
    if (Array.isArray(parsed.ignoreFields)) {
      merged.ignoreFields = normalizeIgnoreFields(parsed.ignoreFields);
    } else if (Array.isArray(parsed.ignoreKeys)) {
      merged.ignoreFields = normalizeIgnoreFields(parsed.ignoreKeys);
    } else {
      merged.ignoreFields = DEFAULT_IGNORE_FIELDS.map((f) => ({ ...f }));
    }
    delete merged.ignoreKeys;
    if (!['system', 'light', 'dark'].includes(merged.theme)) merged.theme = 'system';
    return merged;
  } catch {
    return cloneDefaults();
  }
}

export function saveSettings(settings, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage unavailable: settings just won't persist across restarts.
  }
}
