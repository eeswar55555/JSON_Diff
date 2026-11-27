// Hand-written recursive-descent JSON parser.
//
// Two deliberate departures from `JSON.parse`:
//  - Objects are built as an ORDERED LIST of {key, value} entries, not native JS
//    objects. `JSON.parse` + `Object.keys`/`JSON.stringify` silently reorders any
//    integer-like string keys ("0", "1", "10", ...) ahead of other keys per the
//    ECMAScript spec, which would corrupt the "preserve source key order" guarantee
//    for a node-ID-keyed map.
//  - Numbers keep their raw source literal alongside the parsed value, so large
//    64-bit-style IDs beyond Number.MAX_SAFE_INTEGER don't silently lose precision
//    when hashed or re-printed.

export class JsonParseError extends Error {
  constructor(message, pos, text) {
    const { line, col } = indexToLineCol(text, pos);
    super(`${message} (line ${line}, col ${col})`);
    this.pos = pos;
    this.line = line;
    this.col = col;
  }
}

function indexToLineCol(text, pos) {
  let line = 1;
  let col = 1;
  const end = Math.min(pos, text.length);
  for (let i = 0; i < end; i++) {
    if (text[i] === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, col };
}

const WHITESPACE = new Set([' ', '\t', '\n', '\r']);

export function parseJSON(text) {
  let i = 0;
  const n = text.length;

  function error(msg) {
    throw new JsonParseError(msg, i, text);
  }

  function skipWs() {
    while (i < n && WHITESPACE.has(text[i])) i++;
  }

  function parseValue() {
    skipWs();
    if (i >= n) error('Unexpected end of input');
    const c = text[i];
    if (c === '{') return parseObject();
    if (c === '[') return parseArray();
    if (c === '"') return parseString();
    if (c === 't' || c === 'f') return parseBoolean();
    if (c === 'n') return parseNull();
    if (c === '-' || (c >= '0' && c <= '9')) return parseNumber();
    error(`Unexpected character '${c}'`);
  }

  function parseObject() {
    i++; // consume '{'
    const entries = [];
    skipWs();
    if (text[i] === '}') {
      i++;
      return { type: 'object', entries };
    }
    while (true) {
      skipWs();
      if (text[i] !== '"') error("Expected string key");
      const key = parseString().value;
      skipWs();
      if (text[i] !== ':') error("Expected ':'");
      i++;
      const value = parseValue();
      entries.push({ key, value });
      skipWs();
      if (text[i] === ',') {
        i++;
        continue;
      }
      if (text[i] === '}') {
        i++;
        break;
      }
      error("Expected ',' or '}'");
    }
    return { type: 'object', entries };
  }

  function parseArray() {
    i++; // consume '['
    const items = [];
    skipWs();
    if (text[i] === ']') {
      i++;
      return { type: 'array', items };
    }
    while (true) {
      items.push(parseValue());
      skipWs();
      if (text[i] === ',') {
        i++;
        continue;
      }
      if (text[i] === ']') {
        i++;
        break;
      }
      error("Expected ',' or ']'");
    }
    return { type: 'array', items };
  }

  function parseString() {
    i++; // consume opening quote
    let out = '';
    while (true) {
      // Copy the run of plain characters up to the next quote, backslash or
      // control character in one slice (much faster than char-by-char).
      const runStart = i;
      while (i < n) {
        const code = text.charCodeAt(i);
        if (code === 34 || code === 92 || code < 32) break;
        i++;
      }
      if (i > runStart) out += text.slice(runStart, i);
      if (i >= n) error('Unterminated string');
      const c = text[i];
      if (c === '"') {
        i++;
        break;
      }
      if (c !== '\\') error('Unescaped control character in string (use \\n, \\t, ...)');
      {
        i++;
        const e = text[i];
        switch (e) {
          case '"': out += '"'; break;
          case '\\': out += '\\'; break;
          case '/': out += '/'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'u': {
            const hex = text.substr(i + 1, 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) error('Invalid unicode escape');
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
            break;
          }
          default:
            error(`Invalid escape '\\${e}'`);
        }
        i++;
      }
    }
    return { type: 'string', value: out };
  }

  function parseBoolean() {
    if (text.startsWith('true', i)) {
      i += 4;
      return { type: 'boolean', value: true };
    }
    if (text.startsWith('false', i)) {
      i += 5;
      return { type: 'boolean', value: false };
    }
    error('Invalid literal');
  }

  function parseNull() {
    if (text.startsWith('null', i)) {
      i += 4;
      return { type: 'null', value: null };
    }
    error('Invalid literal');
  }

  function parseNumber() {
    const start = i;
    if (text[i] === '-') i++;
    if (!(text[i] >= '0' && text[i] <= '9')) error('Invalid number');
    if (text[i] === '0' && text[i + 1] >= '0' && text[i + 1] <= '9') error('Leading zeros are not allowed in numbers');
    while (i < n && text[i] >= '0' && text[i] <= '9') i++;
    if (text[i] === '.') {
      i++;
      if (!(text[i] >= '0' && text[i] <= '9')) error('Invalid number');
      while (i < n && text[i] >= '0' && text[i] <= '9') i++;
    }
    if (text[i] === 'e' || text[i] === 'E') {
      i++;
      if (text[i] === '+' || text[i] === '-') i++;
      if (!(text[i] >= '0' && text[i] <= '9')) error('Invalid number');
      while (i < n && text[i] >= '0' && text[i] <= '9') i++;
    }
    const raw = text.slice(start, i);
    return { type: 'number', value: Number(raw), raw };
  }

  const result = parseValue();
  skipWs();
  if (i < n) error('Unexpected trailing content');
  return result;
}
