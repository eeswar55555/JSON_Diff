import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_IGNORE_FIELDS,
  normalizeIgnoreFields,
  getActiveIgnoreKeys,
  addIgnoreFields,
  toggleIgnoreField,
  removeIgnoreField,
  loadSettings,
  saveSettings,
} from '../app-src/settings-store.js';
import { parseJSON } from '../app-src/parser.js';
import { alignTrees } from '../app-src/diff-engine.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

describe('settings-store: ignoreFields helpers', () => {
  it('getActiveIgnoreKeys returns only active field names', () => {
    const fields = [
      { name: 'x', active: true },
      { name: 'y', active: false },
      { name: 'width', active: true },
      { name: 'height', active: false },
    ];
    assert.deepEqual(getActiveIgnoreKeys(fields), ['x', 'width']);
    assert.deepEqual(getActiveIgnoreKeys([]), []);
    assert.deepEqual(getActiveIgnoreKeys(null), []);
  });

  it('addIgnoreFields appends new active fields without altering existing ones', () => {
    const initial = [
      { name: 'x', active: false },
      { name: 'y', active: true },
    ];
    const next = addIgnoreFields(initial, 'width, height, x, , width');
    assert.deepEqual(next, [
      { name: 'x', active: false },
      { name: 'y', active: true },
      { name: 'width', active: true },
      { name: 'height', active: true },
    ]);
    // Original array is not mutated.
    assert.equal(initial.length, 2);
  });

  it('addIgnoreFields handles case-sensitive names and empty/non-string input', () => {
    const initial = [{ name: 'id', active: false }];
    assert.deepEqual(addIgnoreFields(initial, 'ID'), [
      { name: 'id', active: false },
      { name: 'ID', active: true },
    ]);
    assert.deepEqual(addIgnoreFields(initial, '   , , '), initial);
    assert.deepEqual(addIgnoreFields(initial, null), initial);
  });

  it('toggleIgnoreField flips active state without removing the field', () => {
    const initial = [
      { name: 'x', active: true },
      { name: 'y', active: true },
    ];
    const off = toggleIgnoreField(initial, 'x');
    assert.deepEqual(off, [
      { name: 'x', active: false },
      { name: 'y', active: true },
    ]);
    const onAgain = toggleIgnoreField(off, 'x');
    assert.deepEqual(onAgain, initial);
    // Toggling an unknown field is a safe no-op.
    assert.deepEqual(toggleIgnoreField(off, 'missing'), off);
  });

  it('removeIgnoreField removes only the targeted field', () => {
    const initial = [
      { name: 'x', active: false },
      { name: 'y', active: true },
    ];
    assert.deepEqual(removeIgnoreField(initial, 'x'), [{ name: 'y', active: true }]);
    assert.deepEqual(removeIgnoreField(initial, 'missing'), initial);
  });
});

describe('settings-store: persistence & migration edge cases', () => {
  it('loads defaults when storage is empty or unavailable', () => {
    const s1 = loadSettings(createMemoryStorage());
    assert.deepEqual(s1.ignoreFields, DEFAULT_IGNORE_FIELDS);
    const s2 = loadSettings(undefined);
    assert.deepEqual(s2.ignoreFields, DEFAULT_IGNORE_FIELDS);
  });

  it('migrates legacy ignoreKeys string array to active ignoreFields', () => {
    const storage = createMemoryStorage({
      'json-diff.settings.v1': JSON.stringify({ ignoreKeys: ['timestamp', 'x'], theme: 'dark' }),
    });
    const loaded = loadSettings(storage);
    assert.deepEqual(loaded.ignoreFields, [
      { name: 'timestamp', active: true },
      { name: 'x', active: true },
    ]);
    assert.equal(loaded.ignoreKeys, undefined);
    assert.equal(loaded.theme, 'dark');
  });

  it('sanitizes corrupted, duplicate, and partially valid ignoreFields entries', () => {
    const normalized = normalizeIgnoreFields([
      null,
      42,
      '',
      { name: '' },
      { name: 123, active: true },
      { name: 'x', active: false },
      { name: 'x', active: true }, // duplicate: first wins
      { name: 'y', active: 'invalid' }, // non-boolean active defaults to true
      'z', // legacy string entry
    ]);
    assert.deepEqual(normalized, [
      { name: 'x', active: false },
      { name: 'y', active: true },
      { name: 'z', active: true },
    ]);
  });

  it('round-trips active and inactive states through saveSettings/loadSettings', () => {
    const storage = createMemoryStorage();
    const s = loadSettings(storage);
    s.ignoreFields = toggleIgnoreField(addIgnoreFields(s.ignoreFields, 'updatedAt'), 'x');
    saveSettings(s, storage);

    const reloaded = loadSettings(storage);
    assert.deepEqual(reloaded.ignoreFields, [
      { name: 'height', active: true },
      { name: 'width', active: true },
      { name: 'x', active: false },
      { name: 'y', active: true },
      { name: 'updatedAt', active: true },
    ]);
  });

  it('falls back to defaults on invalid JSON in storage', () => {
    const storage = createMemoryStorage({ 'json-diff.settings.v1': '{broken' });
    const loaded = loadSettings(storage);
    assert.deepEqual(loaded.ignoreFields, DEFAULT_IGNORE_FIELDS);
  });
});

describe('diff-engine integration: active vs inactive ignored fields', () => {
  it('excludes only active ignored fields during comparison', () => {
    const left = parseJSON('{"id": 1, "x": 10, "y": 20, "meta": {"x": 1}}');
    const right = parseJSON('{"id": 1, "x": 99, "y": 200, "meta": {"x": 2}}');

    let fields = [
      { name: 'x', active: true },
      { name: 'y', active: true },
    ];

    // Both active -> 0 diffs.
    let res = alignTrees(left, right, { ignoreSet: new Set(getActiveIgnoreKeys(fields)) });
    assert.equal(res.records.length, 0);

    // Deactivate 'x' -> 'x' diffs appear (root + nested), 'y' still ignored.
    fields = toggleIgnoreField(fields, 'x');
    res = alignTrees(left, right, { ignoreSet: new Set(getActiveIgnoreKeys(fields)) });
    assert.equal(res.records.length, 2);

    // Re-activate 'x' -> 0 diffs again without re-adding.
    fields = toggleIgnoreField(fields, 'x');
    res = alignTrees(left, right, { ignoreSet: new Set(getActiveIgnoreKeys(fields)) });
    assert.equal(res.records.length, 0);
  });
});
