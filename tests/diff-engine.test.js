import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { alignTrees, longestIncreasingSubsequence } from '../app-src/diff-engine.js';
import { parseJSON } from '../app-src/parser.js';
import { printSolo } from '../app-src/printer.js';
import { diff, movedRows, assertInvariants } from './helpers.js';

const ORDERED = { orderSensitive: true };

// Row index of the first line (at or after `from`) whose text, trimmed and
// without a trailing comma, satisfies `pred`.
function rowOf(text, pred, from = 0) {
  const lines = text.split('\n');
  for (let k = from; k < lines.length; k++) if (pred(lines[k].trim().replace(/,$/, ''))) return k;
  return -1;
}

describe('alignTrees: identical and trivially equal inputs', () => {
  test('identical documents: no records, panes equal the pretty-printed input', () => {
    const json = '{"b":1,"10":[1,{"x":null}],"a":"s"}';
    for (const orderSensitive of [false, true]) {
      const r = diff(json, json, { orderSensitive });
      assert.equal(r.records.length, 0);
      assert.equal(r.leftText, printSolo(parseJSON(json)).join('\n'));
      assert.equal(r.rightText, r.leftText);
      assert.ok(r.rowKinds.every((k) => k === null));
      assert.ok(r.rowMoved.every((m) => m === false));
    }
  });

  test('scalar roots', () => {
    assert.deepStrictEqual(diff('1', '1').kinds, []);
    assert.deepStrictEqual(diff('5', '5.0').kinds, []);
    assert.deepStrictEqual(diff('1', '2').kinds, ['modified']);
    assert.deepStrictEqual(diff('"1"', '1').kinds, ['type-changed']);
  });

  test('object key order never matters', () => {
    const r = diff('{"a":1,"b":{"c":2,"d":3}}', '{"b":{"d":3,"c":2},"a":1}');
    assert.equal(r.records.length, 0);
  });
});

describe('alignTrees: unordered arrays (default)', () => {
  test('a reordered array yields zero records and identical panes', () => {
    const r = diff('[1,2,3,"x",null]', '[null,"x",3,1,2]');
    assert.equal(r.records.length, 0);
    assert.equal(r.leftText, r.rightText);
  });

  test('reordering is ignored recursively at depth', () => {
    const left = '{"a":[{"b":[1,2,{"c":[3,4,[5,6]]}]},7,[8,9]]}';
    const right = '{"a":[[9,8],7,{"b":[{"c":[[6,5],4,3]},2,1]}]}';
    const r = diff(left, right);
    assert.equal(r.records.length, 0);
    assert.equal(r.leftText, r.rightText);
  });

  test('duplicates are matched as a multiset', () => {
    assert.deepStrictEqual(diff('[1,1,2]', '[2,1,1]').kinds, []);
    assert.deepStrictEqual(diff('[1,1,2]', '[1,2]').kinds, ['removed']);
    assert.deepStrictEqual(diff('[1,2]', '[1,2,2]').kinds, ['added']);
  });

  test('added and removed array elements', () => {
    const r = diff('[1,2,3]', '[3,4,1]');
    assert.deepStrictEqual(r.kinds.sort(), ['added', 'removed']);
  });

  test('ordered mode does report a pure reorder', () => {
    const r = diff('[1,2,3]', '[3,1,2]', ORDERED);
    assert.ok(r.records.length > 0);
    assert.deepStrictEqual([...new Set(r.kinds)].sort(), ['added', 'removed']);
  });
});

describe('alignTrees: ignored keys', () => {
  const left = '{"id":1,"ts":"a","meta":{"ts":"b","v":1},"list":[{"ts":1,"v":1},{"ts":2,"v":2}],"only":{"ts":{"deep":[1]}}}';
  const right = '{"ts":[1,2,3],"id":1,"meta":{"v":1,"ts":{"x":"y"}},"list":[{"v":2,"ts":9},{"v":1}],"only":{}}';

  test('ignored keys anywhere never produce records', () => {
    const r = diff(left, right, { ignore: ['ts'] });
    assert.equal(r.records.length, 0);
    assert.ok(r.rowKinds.every((k) => k === null));
  });

  test('ignored keys are still rendered on both sides', () => {
    const r = diff(left, right, { ignore: ['ts'] });
    assert.ok(r.leftText.includes('"ts": "a"'));
    assert.ok(r.rightText.includes('"ts": ['));
    assert.ok(r.leftText.includes('"deep"'));
  });

  test('without the ignore set the same inputs do differ', () => {
    assert.ok(diff(left, right).records.length > 0);
  });

  test('changes to non-ignored siblings are still reported', () => {
    const r = diff('{"ts":1,"v":1}', '{"ts":2,"v":2}', { ignore: ['ts'] });
    assert.deepStrictEqual(r.kinds, ['modified']);
    assert.deepStrictEqual(r.records[0].leftPath, [{ k: 'v' }]);
  });
});

describe('alignTrees: record kinds', () => {
  test('a changed leaf is one "modified" record on the value row', () => {
    const r = diff('{"a":1,"b":2,"c":3}', '{"a":1,"b":20,"c":3}');
    assert.deepStrictEqual(r.kinds, ['modified']);
    const rec = r.records[0];
    assert.equal(rec.row, rec.endRow);
    assert.equal(r.leftText.split('\n')[rec.row].trim(), '"b": 2,');
    assert.equal(r.rightText.split('\n')[rec.row].trim(), '"b": 20,');
    assert.deepStrictEqual(rec.leftPath, [{ k: 'b' }]);
    assert.deepStrictEqual(rec.rightPath, [{ k: 'b' }]);
    assert.deepStrictEqual(rec.parentLeftPath, []);
  });

  test('added key -> "added", filler on the left', () => {
    const r = diff('{"a":1}', '{"a":1,"b":{"x":[1,2]}}');
    assert.deepStrictEqual(r.kinds, ['added']);
    const rec = r.records[0];
    assert.equal(rec.leftPath, null);
    assert.deepStrictEqual(rec.rightPath, [{ k: 'b' }]);
    // One record covers the whole multi-line subtree.
    assert.equal(rec.endRow - rec.row + 1, printSolo(parseJSON('{"x":[1,2]}')).length);
    const leftLines = r.leftText.split('\n');
    for (let k = rec.row; k <= rec.endRow; k++) assert.equal(leftLines[k], '');
  });

  test('removed key -> "removed", filler on the right', () => {
    const r = diff('{"a":1,"b":2}', '{"a":1}');
    assert.deepStrictEqual(r.kinds, ['removed']);
    assert.equal(r.records[0].rightPath, null);
    assert.equal(r.rightText.split('\n')[r.records[0].row], '');
  });

  test('string vs number -> "type-changed"', () => {
    const r = diff('{"n":"5"}', '{"n":5}');
    assert.deepStrictEqual(r.kinds, ['type-changed']);
  });

  test('object vs array -> one "type-changed" record spanning the taller side', () => {
    const r = diff('{"v":{"a":1,"b":2}}', '{"v":[1]}');
    assert.deepStrictEqual(r.kinds, ['type-changed']);
    const rec = r.records[0];
    assert.equal(rec.endRow - rec.row + 1, 4); // {, "a", "b", }
  });

  test('root-level type change', () => {
    const r = diff('[1]', '{"a":1}');
    assert.deepStrictEqual(r.kinds, ['type-changed']);
    assert.deepStrictEqual(r.records[0].leftPath, []);
  });

  test('null vs value and boolean flips', () => {
    assert.deepStrictEqual(diff('{"a":null}', '{"a":0}').kinds, ['type-changed']);
    assert.deepStrictEqual(diff('{"a":true}', '{"a":false}').kinds, ['modified']);
  });

  test('changes inside an added subtree are not counted per leaf', () => {
    const r = diff('{}', '{"big":{"a":1,"b":[1,2,3],"c":{"d":4}}}');
    assert.equal(r.records.length, 1);
  });

  test('several independent changes produce one record each, in row order', () => {
    const r = diff('{"a":1,"b":2,"c":3,"d":4}', '{"a":9,"c":"3","d":4,"e":5}');
    assert.deepStrictEqual(r.kinds, ['modified', 'removed', 'type-changed', 'added']);
  });
});

describe('alignTrees: matching changed array elements', () => {
  test('object matched by "id" across a reorder -> leaf "modified", not add+remove', () => {
    const left = '[{"id":1,"name":"a","v":1},{"id":2,"name":"b","v":2},{"id":3,"name":"c","v":3}]';
    const right = '[{"id":3,"name":"c","v":3},{"id":2,"name":"b","v":200},{"id":1,"name":"a","v":1}]';
    const r = diff(left, right);
    assert.deepStrictEqual(r.kinds, ['modified']);
    assert.deepStrictEqual(r.records[0].leftPath, [{ i: 1 }, { k: 'v' }]);
    assert.deepStrictEqual(r.records[0].rightPath, [{ i: 1 }, { k: 'v' }]);
  });

  test('id matching works when several elements change and ids are strings', () => {
    const left = '[{"id":"x","v":1,"w":1},{"id":"y","v":2,"w":2}]';
    const right = '[{"id":"y","v":2,"w":0},{"id":"x","v":0,"w":1}]';
    const r = diff(left, right);
    assert.deepStrictEqual(r.kinds, ['modified', 'modified']);
  });

  test('a changed id is reported as remove + add', () => {
    const r = diff('[{"id":1,"v":1}]', '[{"id":2,"v":1}]');
    assert.deepStrictEqual(r.kinds.sort(), ['added', 'removed']);
  });

  test('without an id field, similar objects are paired by structural similarity', () => {
    const r = diff('[{"b":"s","c":"s","a":1},{"z":0}]', '[{"z":0},{"b":"s","c":"s","a":2}]');
    assert.deepStrictEqual(r.kinds, ['modified']);
  });

  test('pairing of a changed object does not depend on which key changed', () => {
    const r = diff('[{"a":1,"b":"s","c":"s"}]', '[{"a":2,"b":"s","c":"s"}]');
    assert.deepStrictEqual(r.kinds, ['modified']);
  });
});

describe('alignTrees: "moved" means relative order changed', () => {
  test('inserting at the front shifts indices but marks nothing moved', () => {
    const r = diff('[1,2,3,4]', '[0,1,2,3,4]');
    assert.deepStrictEqual(movedRows(r), []);
    assert.deepStrictEqual(r.kinds, ['added']);
  });

  test('removing from the front marks nothing moved', () => {
    const r = diff('[0,1,2,3,4]', '[1,2,3,4]');
    assert.deepStrictEqual(movedRows(r), []);
    assert.deepStrictEqual(r.kinds, ['removed']);
  });

  test('[1,2,3] -> [3,1,2]: exactly the row of one element is moved', () => {
    const r = diff('[1,2,3]', '[3,1,2]');
    assert.equal(r.records.length, 0);
    const moved = movedRows(r);
    assert.equal(moved.length, 1);
    assert.equal(moved[0], rowOf(r.leftText, (l) => l === '3'));
  });

  test('a moved multi-line element has all of its rows marked', () => {
    const r = diff('[{"a":1},{"b":2},{"c":3}]', '[{"c":3},{"a":1},{"b":2}]');
    const start = rowOf(r.leftText, (l) => l === '"c": 3') - 1;
    assert.deepStrictEqual(movedRows(r), [start, start + 1, start + 2]);
  });

  test('swapping two neighbours in a longer list moves only one of them', () => {
    const r = diff('[1,2,3,4,5,6]', '[1,2,4,3,5,6]');
    assert.equal(movedRows(r).length, 1);
  });

  test('a pure reorder in an unchanged array keeps everything else unmoved', () => {
    const r = diff('{"keep":[1,2,3],"moved":[1,2,3]}', '{"moved":[2,3,1],"keep":[1,2,3]}');
    assert.equal(movedRows(r).length, 1);
    const secondArray = rowOf(r.leftText, (l) => l === '"moved": [');
    assert.equal(movedRows(r)[0], rowOf(r.leftText, (l) => l === '1', secondArray));
  });

  test('ordered mode never marks rows as moved', () => {
    const r = diff('[1,2,3]', '[3,1,2]', ORDERED);
    assert.deepStrictEqual(movedRows(r), []);
  });

  test('id-matched (non-exact) elements are not flagged moved', () => {
    const r = diff('[{"id":1,"v":1},{"id":2,"v":2}]', '[{"id":2,"v":3},{"id":1,"v":1}]');
    const modRow = r.records[0].row;
    assert.equal(r.rowMoved[modRow], false);
  });
});

describe('longestIncreasingSubsequence', () => {
  const lis = (seq) => [...longestIncreasingSubsequence(seq)].sort((a, b) => a - b);

  // O(n^2) reference for LIS length.
  function refLength(seq) {
    const best = seq.map(() => 1);
    for (let i = 0; i < seq.length; i++) {
      for (let j = 0; j < i; j++) if (seq[j] < seq[i]) best[i] = Math.max(best[i], best[j] + 1);
    }
    return seq.length ? Math.max(...best) : 0;
  }

  test('basic cases', () => {
    assert.deepStrictEqual(lis([]), []);
    assert.deepStrictEqual(lis([5]), [0]);
    assert.deepStrictEqual(lis([1, 2, 3]), [0, 1, 2]);
    assert.equal(lis([3, 2, 1]).length, 1);
    assert.deepStrictEqual(lis([3, 1, 2]), [1, 2]);
    assert.deepStrictEqual(lis([1, 2, 0, 3]), [0, 1, 3]);
  });

  test('returns a Set of positions', () => {
    assert.ok(longestIncreasingSubsequence([2, 1]) instanceof Set);
  });

  test('strictly increasing: equal values do not chain', () => {
    assert.equal(lis([2, 2, 2]).length, 1);
  });

  test('classic example', () => {
    const seq = [2, 5, 3, 7, 11, 8, 10, 13, 6];
    const idx = lis(seq);
    assert.equal(idx.length, 6);
    for (let k = 1; k < idx.length; k++) assert.ok(seq[idx[k - 1]] < seq[idx[k]]);
  });

  test('matches an O(n^2) reference on random sequences', () => {
    let seed = 12345;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let t = 0; t < 200; t++) {
      const n = Math.floor(rand() * 40);
      const seq = Array.from({ length: n }, () => Math.floor(rand() * 30));
      const idx = lis(seq);
      assert.equal(idx.length, refLength(seq), JSON.stringify(seq));
      for (let k = 1; k < idx.length; k++) assert.ok(seq[idx[k - 1]] < seq[idx[k]]);
    }
  });
});

describe('alignTrees: order-sensitive mode', () => {
  test('a changed middle element is one "modified" record, not removed+added', () => {
    const r = diff('[{"a":1},{"b":2},{"c":3}]', '[{"a":1},{"b":9},{"c":3}]', ORDERED);
    assert.deepStrictEqual(r.kinds, ['modified']);
    assert.deepStrictEqual(r.records[0].leftPath, [{ i: 1 }, { k: 'b' }]);
  });

  test('a changed scalar element is one "modified" record', () => {
    assert.deepStrictEqual(diff('[1,2,3]', '[1,9,3]', ORDERED).kinds, ['modified']);
  });

  test('insertion in the middle is one "added" record', () => {
    const r = diff('[{"a":1},{"c":3}]', '[{"a":1},{"b":2},{"c":3}]', ORDERED);
    assert.deepStrictEqual(r.kinds, ['added']);
    assert.deepStrictEqual(r.records[0].rightPath, [{ i: 1 }]);
    assert.deepStrictEqual(diff('[1,2,3]', '[1,2,99,3]', ORDERED).kinds, ['added']);
  });

  test('removal in the middle is one "removed" record', () => {
    assert.deepStrictEqual(diff('[1,2,3,4]', '[1,2,4]', ORDERED).kinds, ['removed']);
  });

  test('replaced run longer on one side pairs what it can and adds the rest', () => {
    const r = diff('[0,1,2,9]', '[0,5,6,7,9]', ORDERED);
    assert.deepStrictEqual(r.kinds, ['modified', 'modified', 'added']);
  });

  test('ignored keys still never produce records', () => {
    const r = diff('[{"ts":1,"v":1},{"ts":2,"v":2}]', '[{"ts":3,"v":1},{"v":2}]', { ...ORDERED, ignore: ['ts'] });
    assert.equal(r.records.length, 0);
  });

  test('beyond the LCS cell cap the changed middle is compared positionally', () => {
    const left = JSON.stringify(Array.from({ length: 600 }, (_, i) => i));
    const right = JSON.stringify(Array.from({ length: 650 }, (_, i) => i + 10000));
    const r = diff(left, right, ORDERED);
    assert.equal(r.kinds.filter((k) => k === 'modified').length, 600);
    assert.equal(r.kinds.filter((k) => k === 'added').length, 50);
  });
});

describe('alignTrees: large input', () => {
  const N = 60000;
  const makeItems = () => Array.from({ length: N }, (_, i) => ({ id: i, name: 'item' + i, tags: ['t' + (i % 7)], v: i % 13 }));

  // Times alignTrees() alone (parsing and the invariant checks are excluded).
  function timedAlign(leftValue, rightValue, orderSensitive) {
    const leftTree = parseJSON(JSON.stringify(leftValue));
    const rightTree = parseJSON(JSON.stringify(rightValue));
    const t0 = performance.now();
    const result = alignTrees(leftTree, rightTree, { ignoreSet: new Set(), orderSensitive });
    const ms = performance.now() - t0;
    assertInvariants(result, leftTree, rightTree, orderSensitive);
    return { ...result, ms, kinds: result.records.map((r) => r.kind) };
  }

  test(`unordered: ${N} objects, reversed with 3 changes, aligns in < 10s`, () => {
    const rightArr = makeItems().reverse();
    for (const id of [5, 30000, 59999]) rightArr.find((o) => o.id === id).v = -1;
    const r = timedAlign({ items: makeItems() }, { items: rightArr }, false);
    assert.deepStrictEqual(r.kinds, ['modified', 'modified', 'modified']);
    assert.ok(r.ms < 10000, `took ${Math.round(r.ms)}ms`);
  });

  test(`order-sensitive: ${N} objects with 3 changes, aligns in < 10s`, () => {
    const rightArr = makeItems();
    for (const i of [5, 30000, 59999]) rightArr[i].v = -1;
    const r = timedAlign(makeItems(), rightArr, true);
    assert.deepStrictEqual(r.kinds, ['modified', 'modified', 'modified']);
    assert.ok(r.ms < 10000, `took ${Math.round(r.ms)}ms`);
  });

  test(`${N} added objects on one side do not overflow the stack`, () => {
    const r = timedAlign({ items: [] }, { items: makeItems() }, false);
    assert.equal(r.records.length, N);
    assert.ok(r.ms < 10000, `took ${Math.round(r.ms)}ms`);
  });

  test(`object with ${N} keys`, () => {
    const obj = Object.fromEntries(Array.from({ length: N }, (_, i) => ['k' + i, i]));
    const r = timedAlign(obj, { ...obj, k123: 'x' }, false);
    assert.deepStrictEqual(r.kinds, ['type-changed']);
    assert.ok(r.ms < 10000, `took ${Math.round(r.ms)}ms`);
  });
});
