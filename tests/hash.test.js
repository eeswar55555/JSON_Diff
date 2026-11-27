import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { hashNode, deepEqualNodes, leafEqual } from '../app-src/hash.js';
import { parseJSON } from '../app-src/parser.js';

const NONE = new Set();
const h = (text, ignore = NONE) => hashNode(parseJSON(text), ignore);
const eq = (a, b, ignore = NONE) => deepEqualNodes(parseJSON(a), parseJSON(b), ignore);

describe('hashNode', () => {
  test('is deterministic; containers and long scalars use the "a:b" two-part form', () => {
    assert.equal(h('{"a":[1,2]}'), h('{"a":[1,2]}'));
    assert.match(h('{"a":[1,2]}'), /^[0-9a-z]+:[0-9a-z]+$/);
    assert.match(h('[1]'), /^[0-9a-z]+:[0-9a-z]+$/);
    assert.match(h(JSON.stringify('x'.repeat(40))), /^[0-9a-z]+:[0-9a-z]+$/);
  });

  test('short scalars are their own exact canonical form, distinct from any hash', () => {
    assert.equal(h('1'), 'n1');
    assert.equal(h('1.0'), 'n1');
    assert.equal(h('"a:b"'), 's"a:b"');
    assert.equal(h('true'), 'bT');
    assert.equal(h('null'), 'z');
    assert.notEqual(h('"1"'), h('1'));
  });

  test('memoizes per node (same result on repeat calls)', () => {
    const node = parseJSON('{"a":[1,{"b":2}]}');
    assert.equal(hashNode(node, NONE), hashNode(node, NONE));
  });

  test('object key order does not matter', () => {
    assert.equal(h('{"a":1,"b":2,"10":3}'), h('{"10":3,"b":2,"a":1}'));
  });

  test('array order does not matter, recursively at every depth', () => {
    assert.equal(h('[1,2,3]'), h('[3,1,2]'));
    assert.equal(h('{"x":[[1,2],[3,[4,5]]]}'), h('{"x":[[[5,4],3],[2,1]]}'));
    assert.equal(h('[{"a":[1,2]},{"b":[3]}]'), h('[{"b":[3]},{"a":[2,1]}]'));
  });

  test('arrays are compared as multisets (duplicates count)', () => {
    assert.notEqual(h('[1,1,2]'), h('[1,2,2]'));
    assert.notEqual(h('[1,2]'), h('[1,2,2]'));
  });

  test('different values, keys and types hash differently', () => {
    const distinct = ['1', '2', '"1"', 'true', '"true"', 'false', '0', 'null', '"null"', '""', '[]', '{}', '[[]]', '{"a":1}', '{"b":1}', '{"a":2}', '[1]', '[[1]]'];
    const hashes = distinct.map((t) => h(t));
    assert.equal(new Set(hashes).size, distinct.length);
  });

  test('equivalent numeric forms hash equal: 5, 5.0, 5e0, 50e-1', () => {
    assert.equal(h('5'), h('5.0'));
    assert.equal(h('5'), h('5e0'));
    assert.equal(h('5'), h('50e-1'));
    assert.equal(h('1.5'), h('1.50'));
    assert.equal(h('{"n":[5]}'), h('{"n":[5.0]}'));
  });

  test('large integers beyond safe precision stay distinct', () => {
    assert.equal(Number('12345678901234567890'), Number('12345678901234567891'));
    assert.notEqual(h('12345678901234567890'), h('12345678901234567891'));
    assert.notEqual(h('9007199254740993'), h('9007199254740992'));
    assert.equal(h('12345678901234567890'), h('12345678901234567890'));
  });

  test('ignored keys are excluded anywhere in the tree', () => {
    const ignore = new Set(['ts']);
    assert.equal(h('{"a":1,"ts":1}', ignore), h('{"a":1,"ts":2}', ignore));
    assert.equal(h('{"a":1,"ts":1}', ignore), h('{"a":1}', ignore));
    assert.equal(h('[{"a":{"ts":"x","b":[{"ts":1,"c":2}]}}]', ignore), h('[{"a":{"ts":"y","b":[{"c":2}]}}]', ignore));
    // Without the ignore set, they differ.
    assert.notEqual(h('{"a":1,"ts":1}'), h('{"a":1,"ts":2}'));
  });

  test('ignoring a key does not hide changes to other keys', () => {
    const ignore = new Set(['ts']);
    assert.notEqual(h('{"a":1,"ts":1}', ignore), h('{"a":2,"ts":1}', ignore));
  });

  test('cached hash is not reused across different ignore sets', () => {
    const a = parseJSON('{"v":1,"ts":1}');
    const b = parseJSON('{"v":1,"ts":2}');
    const ignore = new Set(['ts']);
    assert.notEqual(hashNode(a, NONE), hashNode(b, NONE));
    assert.equal(hashNode(a, ignore), hashNode(b, ignore));
    assert.notEqual(hashNode(a, NONE), hashNode(b, NONE));
  });

  test('throws on unknown node types', () => {
    assert.throws(() => hashNode({ type: 'bogus' }, NONE), /Unknown node type/);
  });

  test('object canonical form is injective for keys containing "=" and ","', () => {
    const one = h('1');
    const a = `{"x":1,"y":2}`;
    const b = `{${JSON.stringify(`x=${one},y`)}:2}`;
    assert.notEqual(h(a), h(b));
    assert.equal(eq(`[${a}]`, `[${b}]`), false);
  });
});

describe('leafEqual', () => {
  const leaf = (t) => parseJSON(t);
  test('compares primitives by type and normalized value', () => {
    assert.ok(leafEqual(leaf('5'), leaf('5.0')));
    assert.ok(leafEqual(leaf('"a"'), leaf('"a"')));
    assert.ok(leafEqual(leaf('null'), leaf('null')));
    assert.ok(leafEqual(leaf('true'), leaf('true')));
    assert.ok(!leafEqual(leaf('5'), leaf('"5"')));
    assert.ok(!leafEqual(leaf('true'), leaf('false')));
    assert.ok(!leafEqual(leaf('12345678901234567890'), leaf('12345678901234567891')));
  });

  test('is false for containers', () => {
    assert.ok(!leafEqual(leaf('{}'), leaf('{}')));
    assert.ok(!leafEqual(leaf('[]'), leaf('[]')));
  });
});

describe('deepEqualNodes', () => {
  test('objects equal regardless of key order', () => {
    assert.ok(eq('{"a":1,"b":{"c":[1,2]}}', '{"b":{"c":[1,2]},"a":1}'));
  });

  test('arrays equal regardless of element order', () => {
    assert.ok(eq('[1,{"a":2},[3,4]]', '[[4,3],{"a":2},1]'));
  });

  test('detects value, key, length and type differences', () => {
    assert.ok(!eq('{"a":1}', '{"a":2}'));
    assert.ok(!eq('{"a":1}', '{"b":1}'));
    assert.ok(!eq('{"a":1}', '{"a":1,"b":1}'));
    assert.ok(!eq('[1,2]', '[1,2,2]'));
    assert.ok(!eq('[1,1,2]', '[1,2,2]'));
    assert.ok(!eq('{}', '[]'));
    assert.ok(!eq('1', '"1"'));
    assert.ok(!eq('null', '{}'));
  });

  test('5 vs 5.0 equal, distinct large ints not equal', () => {
    assert.ok(eq('{"n":5}', '{"n":5.0}'));
    assert.ok(!eq('{"n":12345678901234567890}', '{"n":12345678901234567891}'));
  });

  test('honours the ignore set, including keys present on one side only', () => {
    const ignore = new Set(['ts']);
    assert.ok(eq('{"a":1,"ts":1}', '{"a":1,"ts":2}', ignore));
    assert.ok(eq('{"a":1,"ts":1}', '{"a":1}', ignore));
    assert.ok(eq('[{"a":{"ts":1}}]', '[{"a":{}}]', ignore));
    assert.ok(!eq('{"a":1,"ts":1}', '{"a":1}'));
  });

  test('agrees with hash equality on a mixed corpus', () => {
    const docs = ['{"a":[1,2]}', '{"a":[2,1]}', '{"a":[1,2,2]}', '{"a":[1.0,2]}', '{"a":["1",2]}', '{"b":[1,2]}', '[{"a":[1,2]}]'];
    for (const x of docs) {
      for (const y of docs) {
        assert.equal(eq(x, y), h(x) === h(y), `${x} vs ${y}`);
      }
    }
  });
});
