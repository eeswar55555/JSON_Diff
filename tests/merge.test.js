import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { applyMerge } from '../app-src/merge.js';
import { alignTrees } from '../app-src/diff-engine.js';
import { parseJSON } from '../app-src/parser.js';
import { printSolo } from '../app-src/printer.js';
import { toJS, canon, assertInvariants } from './helpers.js';

const MAX_STEPS = 50;

// Mirrors the app: merge ONE record, re-align, repeat until nothing is left.
// `pick` chooses which of the current records to merge each step.
function mergeAll(leftJson, rightJson, direction, { ignore = [], orderSensitive = false, pick = (recs) => recs[0] } = {}) {
  let leftTree = parseJSON(leftJson);
  let rightTree = parseJSON(rightJson);
  const ignoreSet = new Set(ignore);
  const sourceBefore = printSolo(direction === 'toRight' ? leftTree : rightTree).join('\n');
  let steps = 0;
  let result = alignTrees(leftTree, rightTree, { ignoreSet, orderSensitive });
  while (result.records.length > 0 && steps < MAX_STEPS) {
    ({ leftTree, rightTree } = applyMerge(leftTree, rightTree, pick(result.records), direction));
    steps++;
    result = alignTrees(leftTree, rightTree, { ignoreSet, orderSensitive });
    assertInvariants(result, leftTree, rightTree, orderSensitive);
  }
  const sourceAfter = printSolo(direction === 'toRight' ? leftTree : rightTree).join('\n');
  return { leftTree, rightTree, records: result.records, steps, sourceBefore, sourceAfter };
}

const FIXTURES = {
  'modified leaf': ['{"a":1,"b":2}', '{"a":1,"b":3}'],
  'added key': ['{"a":1}', '{"a":1,"b":{"c":[1,2]}}'],
  'removed key': ['{"a":1,"b":{"c":[1,2]}}', '{"a":1}'],
  'type-changed (nested)': ['{"a":"5","b":{"x":1}}', '{"a":5,"b":[1,2]}'],
  'type-changed (root)': ['[1,2]', '{"a":1}'],
  'modified root scalar': ['1', '2'],
  'added array element': ['[1,2]', '[1,2,3]'],
  'removed array element': ['[1,2,3]', '[1,3]'],
  'id-matched modified element': [
    '[{"id":1,"v":1,"w":"a"},{"id":2,"v":2,"w":"b"}]',
    '[{"id":2,"v":20,"w":"b"},{"id":1,"v":1,"w":"z"}]',
  ],
  'deeply nested': ['{"a":{"b":[{"id":1,"c":{"d":[1,2]}}]}}', '{"a":{"b":[{"id":1,"c":{"d":[2,3],"e":true}}]}}'],
  'everything at once': [
    '{"keep":1,"mod":"x","gone":[1],"type":1,"arr":[{"id":1,"v":1},{"id":2,"v":2},3,4],"nest":{"x":{"y":null}}}',
    '{"new":{"k":1},"keep":1,"mod":"y","type":[1],"arr":[4,{"id":2,"v":22},{"id":3},5],"nest":{"x":{"y":0,"z":1}}}',
  ],
};

describe('applyMerge: merging every record converges to zero diffs (unordered)', () => {
  for (const [name, [left, right]] of Object.entries(FIXTURES)) {
    for (const direction of ['toRight', 'toLeft']) {
      test(`${name} — ${direction}`, () => {
        const before = alignTrees(parseJSON(left), parseJSON(right), { ignoreSet: new Set(), orderSensitive: false });
        assert.ok(before.records.length > 0, 'fixture must start with diffs');

        const out = mergeAll(left, right, direction);
        assert.equal(out.records.length, 0, `${out.records.length} records left after ${out.steps} steps`);
        // Destination now equals the source; the source side was never touched.
        assert.equal(canon(toJS(out.leftTree)), canon(toJS(out.rightTree)));
        assert.equal(out.sourceAfter, out.sourceBefore);
        const expected = direction === 'toRight' ? left : right;
        assert.equal(canon(toJS(out.leftTree)), canon(JSON.parse(expected)));
      });
    }
  }

  test('merging the LAST record first also converges', () => {
    const [left, right] = FIXTURES['everything at once'];
    for (const direction of ['toRight', 'toLeft']) {
      const out = mergeAll(left, right, direction, { pick: (recs) => recs[recs.length - 1] });
      assert.equal(out.records.length, 0, direction);
    }
  });
});

describe('applyMerge: single-record semantics', () => {
  const ignoreSet = new Set();
  const align = (l, r) => alignTrees(l, r, { ignoreSet, orderSensitive: false });

  test('merging one record changes only that spot', () => {
    const l = parseJSON('{"a":1,"b":2}');
    const r = parseJSON('{"a":10,"b":20}');
    const { records } = align(l, r);
    assert.equal(records.length, 2);
    const out = applyMerge(l, r, records[0], 'toRight');
    assert.deepStrictEqual(toJS(out.rightTree), { a: 1, b: 20 });
    assert.deepStrictEqual(toJS(out.leftTree), { a: 1, b: 2 });
    assert.deepStrictEqual(align(out.leftTree, out.rightTree).records.map((x) => x.leftPath), [[{ k: 'b' }]]);
  });

  test('"added" toRight removes it from the right; toLeft copies it to the left', () => {
    let l = parseJSON('{"a":1}');
    let r = parseJSON('{"a":1,"b":2}');
    assert.equal(align(l, r).records[0].kind, 'added');
    assert.deepStrictEqual(toJS(applyMerge(l, r, align(l, r).records[0], 'toRight').rightTree), { a: 1 });
    l = parseJSON('{"a":1}');
    r = parseJSON('{"a":1,"b":2}');
    assert.deepStrictEqual(toJS(applyMerge(l, r, align(l, r).records[0], 'toLeft').leftTree), { a: 1, b: 2 });
  });

  test('"removed" toRight copies it to the right; toLeft deletes it from the left', () => {
    let l = parseJSON('[1,2,3]');
    let r = parseJSON('[3,1]');
    assert.deepStrictEqual(toJS(applyMerge(l, r, align(l, r).records[0], 'toRight').rightTree).sort(), [1, 2, 3]);
    l = parseJSON('[1,2,3]');
    r = parseJSON('[3,1]');
    assert.deepStrictEqual(toJS(applyMerge(l, r, align(l, r).records[0], 'toLeft').leftTree), [1, 3]);
  });

  test('merged values are copies, not shared references', () => {
    const l = parseJSON('{"o":{"x":1}}');
    const r = parseJSON('{}');
    const out = applyMerge(l, r, align(l, r).records[0], 'toRight');
    out.rightTree.entries[0].value.entries[0].value.value = 99;
    assert.deepStrictEqual(toJS(l), { o: { x: 1 } });
  });

  test('root-level type change replaces the destination tree', () => {
    const l = parseJSON('[1]');
    const r = parseJSON('{"a":1}');
    const out = applyMerge(l, r, align(l, r).records[0], 'toRight');
    assert.notEqual(out.rightTree, r);
    assert.equal(out.leftTree, l);
    assert.deepStrictEqual(toJS(out.rightTree), [1]);
  });

  test('raw number text survives a merge', () => {
    const l = parseJSON('{"n":12345678901234567890}');
    const r = parseJSON('{"n":1}');
    const out = applyMerge(l, r, align(l, r).records[0], 'toRight');
    assert.equal(printSolo(out.rightTree).join('\n'), '{\n  "n": 12345678901234567890\n}');
  });
});

describe('applyMerge: ignored keys', () => {
  test('ignored-key differences are left alone and do not block convergence', () => {
    const out = mergeAll('{"ts":1,"a":1,"l":[{"ts":5,"v":1}]}', '{"ts":2,"a":2,"l":[{"ts":6,"v":2}]}', 'toRight', { ignore: ['ts'] });
    assert.equal(out.records.length, 0);
    assert.deepStrictEqual(toJS(out.rightTree).ts, 2, 'ignored key not overwritten');
    assert.equal(toJS(out.rightTree).a, 1);
  });
});

describe('applyMerge: order-sensitive mode', () => {
  const converges = {
    'modified element': ['[{"a":1},{"b":2},{"c":3}]', '[{"a":1},{"b":9},{"c":3}]'],
    'object keys': ['{"a":1,"b":[1,2]}', '{"b":[1,2],"c":3}'],
    'added element at end': ['[1,2]', '[1,2,3]'],
  };
  for (const [name, [left, right]] of Object.entries(converges)) {
    for (const direction of ['toRight', 'toLeft']) {
      test(`${name} — ${direction}`, () => {
        const out = mergeAll(left, right, direction, { orderSensitive: true });
        assert.equal(out.records.length, 0);
        assert.deepStrictEqual(toJS(out.leftTree), toJS(out.rightTree));
      });
    }
  }

  test('merging an element removed from the MIDDLE of an array toRight converges', () => {
    const out = mergeAll('[1,2,3]', '[1,3]', 'toRight', { orderSensitive: true });
    assert.equal(out.records.length, 0, `${out.records.length} records left after ${out.steps} steps`);
  });

  test('merging a middle insertion toLeft lands in one step', () => {
    const out = mergeAll('[1,3]', '[1,2,3]', 'toLeft', { orderSensitive: true });
    assert.equal(out.steps, 1);
    assert.deepStrictEqual(toJS(out.leftTree), [1, 2, 3]);
  });
});
