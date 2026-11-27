import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseJSON, JsonParseError } from '../app-src/parser.js';
import { toJS } from './helpers.js';

describe('parseJSON: node shapes', () => {
  test('primitives', () => {
    assert.deepStrictEqual(parseJSON('"hi"'), { type: 'string', value: 'hi' });
    assert.deepStrictEqual(parseJSON('true'), { type: 'boolean', value: true });
    assert.deepStrictEqual(parseJSON('false'), { type: 'boolean', value: false });
    assert.deepStrictEqual(parseJSON('null'), { type: 'null', value: null });
    assert.deepStrictEqual(parseJSON('42'), { type: 'number', value: 42, raw: '42' });
  });

  test('objects are ordered entry lists, arrays are item lists', () => {
    assert.deepStrictEqual(parseJSON('{"a": [1, {}], "b": []}'), {
      type: 'object',
      entries: [
        {
          key: 'a',
          value: {
            type: 'array',
            items: [{ type: 'number', value: 1, raw: '1' }, { type: 'object', entries: [] }],
          },
        },
        { key: 'b', value: { type: 'array', items: [] } },
      ],
    });
  });

  test('surrounding and interior whitespace (space, tab, CR, LF) is ignored', () => {
    const node = parseJSON(' \r\n\t{ "a" :\t1 ,\r\n "b" : [ ] }\n ');
    assert.deepStrictEqual(toJS(node), { a: 1, b: [] });
  });

  test('agrees with JSON.parse on a mixed document', () => {
    const text = '{"s":"x","n":-1.5e3,"t":true,"f":false,"z":null,"arr":[1,[2,[3]],{"k":"v"}],"o":{"p":{}}}';
    assert.deepStrictEqual(toJS(parseJSON(text)), JSON.parse(text));
  });
});

describe('parseJSON: key order', () => {
  test('source key order is preserved, including integer-like keys', () => {
    const node = parseJSON('{"b":1,"10":2,"a":3,"2":4,"0":5}');
    assert.deepStrictEqual(node.entries.map((e) => e.key), ['b', '10', 'a', '2', '0']);
    // Sanity: native JSON.parse would have reordered these.
    assert.deepStrictEqual(Object.keys(JSON.parse('{"b":1,"10":2,"a":3,"2":4,"0":5}')), ['0', '2', '10', 'b', 'a']);
  });

  test('nested object key order is preserved', () => {
    const node = parseJSON('{"z":{"3":0,"1":0,"y":0}}');
    assert.deepStrictEqual(node.entries[0].value.entries.map((e) => e.key), ['3', '1', 'y']);
  });

  test('duplicate keys are kept as separate entries', () => {
    const node = parseJSON('{"a":1,"a":2}');
    assert.deepStrictEqual(node.entries.map((e) => e.value.value), [1, 2]);
  });
});

describe('parseJSON: numbers', () => {
  test('integers beyond MAX_SAFE_INTEGER keep their exact raw text', () => {
    const node = parseJSON('12345678901234567890');
    assert.equal(node.raw, '12345678901234567890');
    assert.equal(node.value, 12345678901234567890);
    const arr = parseJSON('[9007199254740993, 9007199254740992]');
    assert.deepStrictEqual(arr.items.map((n) => n.raw), ['9007199254740993', '9007199254740992']);
    // Both collapse to the same float -- only raw distinguishes them.
    assert.equal(arr.items[0].value, arr.items[1].value);
  });

  test('fraction, exponent and sign forms keep raw and parse value', () => {
    for (const raw of ['0', '-0', '1.50', '-12.25', '1e5', '2E-3', '6.02e+23', '-1E+2']) {
      const node = parseJSON(raw);
      assert.equal(node.type, 'number');
      assert.equal(node.raw, raw);
      assert.equal(node.value, Number(raw));
    }
  });

  test('malformed numbers are rejected', () => {
    for (const bad of ['-', '1.', '.5', '1e', '1e+', '+1', '-a']) {
      assert.throws(() => parseJSON(bad), JsonParseError, bad);
    }
  });

  test('leading zeros are rejected like JSON.parse', () => {
    assert.throws(() => JSON.parse('01'));
    assert.throws(() => parseJSON('01'), JsonParseError);
    assert.throws(() => parseJSON('-01'), JsonParseError);
  });
});

describe('parseJSON: strings', () => {
  test('all simple escapes decode', () => {
    const node = parseJSON('"q\\" b\\\\ s\\/ \\b\\f\\n\\r\\t"');
    assert.equal(node.value, 'q" b\\ s/ \b\f\n\r\t');
  });

  test('unicode escapes, including surrogate pairs and raw non-ASCII', () => {
    assert.equal(parseJSON('"caf\\u00e9"').value, 'café');
    assert.equal(parseJSON('"\\u00E9"').value, 'é');
    assert.equal(parseJSON('"\\ud83d\\ude00"').value, '😀');
    assert.equal(parseJSON('"日本語 😀"').value, '日本語 😀');
  });

  test('escaped keys decode too', () => {
    assert.equal(parseJSON('{"a\\nb\\u0041":1}').entries[0].key, 'a\nbA');
  });

  test('invalid escapes are rejected', () => {
    assert.throws(() => parseJSON('"\\x"'), /Invalid escape/);
    assert.throws(() => parseJSON('"\\u12"'), /Invalid unicode escape/);
    assert.throws(() => parseJSON('"\\uZZZZ"'), /Invalid unicode escape/);
  });

  test('unterminated string is rejected', () => {
    assert.throws(() => parseJSON('"abc'), /Unterminated string/);
    assert.throws(() => parseJSON('"abc\\'), JsonParseError);
  });

  test('raw control characters in strings are rejected like JSON.parse', () => {
    assert.throws(() => JSON.parse('"a\nb"'));
    assert.throws(() => parseJSON('"a\nb"'), JsonParseError);
  });
});

describe('parseJSON: errors', () => {
  test('errors are JsonParseError carrying pos, line and col', () => {
    const text = '{\n  "a": x\n}';
    assert.throws(() => parseJSON(text), (e) => {
      assert.ok(e instanceof JsonParseError);
      assert.ok(e instanceof Error);
      assert.equal(e.line, 2);
      assert.equal(e.col, 8);
      assert.equal(e.pos, text.indexOf('x'));
      assert.match(e.message, /Unexpected character 'x' \(line 2, col 8\)/);
      return true;
    });
  });

  test('line/col on the first line and after several lines', () => {
    const at = (text) => {
      try {
        parseJSON(text);
      } catch (e) {
        return [e.line, e.col];
      }
      assert.fail('expected a parse error');
    };
    assert.deepStrictEqual(at('[1 2]'), [1, 4]);
    assert.deepStrictEqual(at('[\n1,\n2,\n]'), [4, 1]);
    assert.deepStrictEqual(at('{"a":1\n"b":2}'), [2, 1]);
  });

  test('structural errors', () => {
    const cases = {
      '': /Unexpected end of input/,
      '   ': /Unexpected end of input/,
      '{"a" 1}': /Expected ':'/,
      '{a:1}': /Expected string key/,
      '{"a":1,}': /Expected string key/,
      '[1,]': /Unexpected character ']'/,
      '[1 2]': /Expected ',' or ']'/,
      '{"a":1 "b":2}': /Expected ',' or '}'/,
      '[1': /Expected ',' or ']'/,
      '{"a":1': /Expected ',' or '}'/,
      'tru': /Invalid literal/,
      'nul': /Invalid literal/,
      'undefined': /Unexpected character 'u'/,
      "'a'": /Unexpected character/,
    };
    for (const [text, re] of Object.entries(cases)) {
      assert.throws(() => parseJSON(text), (e) => e instanceof JsonParseError && re.test(e.message), JSON.stringify(text));
    }
  });

  test('trailing content after the root value is rejected', () => {
    for (const text of ['{} x', '1 2', '[]]', 'nulls', 'true false', '"a""b"', '{}{}']) {
      assert.throws(() => parseJSON(text), /Unexpected trailing content/, text);
    }
    // ...but trailing whitespace is fine.
    assert.deepStrictEqual(toJS(parseJSON('{}  \n\t ')), {});
  });
});
