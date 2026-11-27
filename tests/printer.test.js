import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { printSolo, indentStr } from '../app-src/printer.js';
import { parseJSON } from '../app-src/parser.js';

const print = (text, depth) => printSolo(parseJSON(text), depth).join('\n');

const CORPUS = [
  '{}',
  '[]',
  '"x"',
  '-0',
  'null',
  '{"b":1,"10":2,"a":3,"2":4}',
  '[1.50, 5.0, 1e5, -2E-3, 12345678901234567890]',
  '{"s":"quote \\" backslash \\\\ nl \\n tab \\t ctl \\u0001 caf\\u00e9 😀"}',
  '{"nested":{"arr":[[], {}, [[1]], {"x":{"y":[true,false,null]}}]},"empty":""}',
  '[{"id":1,"tags":["a","b"]},{"id":2,"tags":[]}]',
];

describe('printSolo', () => {
  test('indentStr is two spaces per level', () => {
    assert.equal(indentStr(0), '');
    assert.equal(indentStr(3), '      ');
  });

  test('pretty-prints with 2-space indentation in source key order', () => {
    assert.equal(
      print('{"b":1,"10":[true,null],"a":{"x":"y"}}'),
      ['{', '  "b": 1,', '  "10": [', '    true,', '    null', '  ],', '  "a": {', '    "x": "y"', '  }', '}'].join('\n'),
    );
  });

  test('empty containers print on one line', () => {
    assert.deepStrictEqual(printSolo(parseJSON('{}')), ['{}']);
    assert.deepStrictEqual(printSolo(parseJSON('[]')), ['[]']);
    assert.equal(print('{"a":{},"b":[]}'), '{\n  "a": {},\n  "b": []\n}');
  });

  test('row 0 is unindented; later rows are indented relative to depth', () => {
    assert.deepStrictEqual(printSolo(parseJSON('[1]'), 2), ['[', '      1', '    ]']);
  });

  test('numbers print their raw source text', () => {
    assert.equal(print('[1.50, 5.0, 12345678901234567890, 1E5]'), '[\n  1.50,\n  5.0,\n  12345678901234567890,\n  1E5\n]');
  });

  test('strings and keys are JSON-escaped', () => {
    assert.equal(print('{"k\\"ey":"a\\nb\\u0001"}'), '{\n  "k\\"ey": "a\\nb\\u0001"\n}');
  });

  test('unknown node type throws', () => {
    assert.throws(() => printSolo({ type: 'bogus' }), /Unknown node type 'bogus'/);
  });

  test('output round-trips through the parser (structure, key order and raw numbers intact)', () => {
    for (const text of CORPUS) {
      const node = parseJSON(text);
      const printed = printSolo(node).join('\n');
      assert.deepStrictEqual(parseJSON(printed), node, text);
      assert.deepStrictEqual(JSON.parse(printed), JSON.parse(text), text);
    }
  });

  test('printing is idempotent: print(parse(print(x))) === print(x)', () => {
    for (const text of CORPUS) {
      const once = print(text);
      assert.equal(print(once), once, text);
    }
  });
});
