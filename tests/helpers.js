// Shared test helpers (not a test file itself).
import assert from 'node:assert/strict';
import { parseJSON } from '../app-src/parser.js';
import { alignTrees } from '../app-src/diff-engine.js';

// Parsed node -> plain JS value (loses key order / raw number text).
export function toJS(node) {
  switch (node.type) {
    case 'object':
      return Object.fromEntries(node.entries.map((e) => [e.key, toJS(e.value)]));
    case 'array':
      return node.items.map(toJS);
    default:
      return node.value;
  }
}

// Order-insensitive canonical string of a plain JS value: object keys sorted,
// array elements sorted by their own canonical form. Independent of hash.js.
export function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).sort().join(',') + ']';
  if (v !== null && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

export function stripBlank(text) {
  return text.split('\n').filter((l) => l.trim() !== '').join('\n');
}

export function resolvePath(tree, path) {
  let node = tree;
  for (const seg of path) {
    if ('k' in seg) {
      assert.equal(node.type, 'object', 'key segment must address an object');
      const entry = node.entries.find((e) => e.key === seg.k);
      assert.ok(entry, `key ${JSON.stringify(seg.k)} must exist`);
      node = entry.value;
    } else {
      assert.equal(node.type, 'array', 'index segment must address an array');
      assert.ok(seg.i >= 0 && seg.i < node.items.length, `index ${seg.i} in range`);
      node = node.items[seg.i];
    }
  }
  return node;
}

// Asserts every structural invariant of an alignTrees() result.
export function assertInvariants(result, leftTree, rightTree, orderSensitive) {
  const { leftText, rightText, rowKinds, rowMoved, records } = result;
  const leftLines = leftText.split('\n');
  const rightLines = rightText.split('\n');
  const rows = leftLines.length;

  assert.equal(rightLines.length, rows, 'both panes have the same line count');
  assert.equal(rowKinds.length, rows, 'rowKinds length matches line count');
  assert.equal(rowMoved.length, rows, 'rowMoved length matches line count');

  const covered = new Array(rows).fill(false);
  let prevRow = -1;
  for (const r of records) {
    assert.ok(['added', 'removed', 'modified', 'type-changed'].includes(r.kind), `known kind ${r.kind}`);
    assert.ok(r.row >= 0 && r.row < rows, `record row ${r.row} in range`);
    assert.ok(r.endRow >= r.row && r.endRow < rows, `record endRow ${r.endRow} in range`);
    assert.ok(r.row >= prevRow, 'records sorted by row');
    prevRow = r.row;
    for (let k = r.row; k <= r.endRow; k++) {
      assert.equal(rowKinds[k], r.kind, `rowKinds[${k}] matches its record kind`);
      covered[k] = true;
    }
    // Paths resolve in their own trees; parents are always containers.
    if (r.kind === 'added') assert.equal(r.leftPath, null);
    if (r.kind === 'removed') assert.equal(r.rightPath, null);
    if (r.leftPath) resolvePath(leftTree, r.leftPath);
    if (r.rightPath) resolvePath(rightTree, r.rightPath);
    if ((r.leftPath ?? r.rightPath).length > 0) {
      assert.ok(['object', 'array'].includes(resolvePath(leftTree, r.parentLeftPath).type));
      assert.ok(['object', 'array'].includes(resolvePath(rightTree, r.parentRightPath).type));
    }
  }
  rowKinds.forEach((k, idx) => {
    if (k !== null) assert.ok(covered[idx], `non-null rowKinds[${idx}] is covered by a record`);
    if (rowMoved[idx]) assert.equal(k, null, `moved row ${idx} carries no diff kind`);
  });

  // Each pane, minus filler lines, is valid JSON equal to its input.
  for (const [text, tree] of [[leftText, leftTree], [rightText, rightTree]]) {
    const shown = JSON.parse(stripBlank(text));
    const expected = toJS(tree);
    if (orderSensitive) assert.deepStrictEqual(shown, expected);
    else assert.equal(canon(shown), canon(expected));
  }
}

const EMPTY = new Set();

// Parse two JSON texts, align them, check invariants, return everything.
export function diff(leftJson, rightJson, { ignore = [], orderSensitive = false } = {}) {
  const leftTree = parseJSON(leftJson);
  const rightTree = parseJSON(rightJson);
  const ignoreSet = ignore.length ? new Set(ignore) : EMPTY;
  const result = alignTrees(leftTree, rightTree, { ignoreSet, orderSensitive });
  assertInvariants(result, leftTree, rightTree, orderSensitive);
  return { ...result, leftTree, rightTree, kinds: result.records.map((r) => r.kind) };
}

export function movedRows(result) {
  return result.rowMoved.flatMap((m, idx) => (m ? [idx] : []));
}
