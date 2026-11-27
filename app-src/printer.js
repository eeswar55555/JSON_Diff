// Single-side "solo" pretty-printer: turns one parsed node into 2-space-indented
// JSON text lines, preserving source key order. Used whenever a subtree exists
// on only one side (nothing to align against) or as raw material the aligner
// pads to match the other side's height.
//
// Convention shared with diff-engine.js's aligned renderer: row 0 of the
// returned lines carries NO leading indentation -- the caller (an object/array
// entry wrapper, or the top-level caller at depth 0) is responsible for
// prefixing it with a "key": label or a bare positional indent. Every row
// after that is fully self-indented, including the closing brace/bracket.

export function indentStr(depth) {
  return '  '.repeat(depth);
}

export function printSolo(node, depth = 0) {
  switch (node.type) {
    case 'object': {
      if (node.entries.length === 0) return ['{}'];
      const lines = ['{'];
      node.entries.forEach((entry, idx) => {
        const childLines = printSolo(entry.value, depth + 1);
        const last = idx === node.entries.length - 1;
        childLines[0] = indentStr(depth + 1) + JSON.stringify(entry.key) + ': ' + childLines[0];
        if (!last) childLines[childLines.length - 1] += ',';
        for (const l of childLines) lines.push(l);
      });
      lines.push(indentStr(depth) + '}');
      return lines;
    }
    case 'array': {
      if (node.items.length === 0) return ['[]'];
      const lines = ['['];
      node.items.forEach((item, idx) => {
        const childLines = printSolo(item, depth + 1);
        const last = idx === node.items.length - 1;
        childLines[0] = indentStr(depth + 1) + childLines[0];
        if (!last) childLines[childLines.length - 1] += ',';
        for (const l of childLines) lines.push(l);
      });
      lines.push(indentStr(depth) + ']');
      return lines;
    }
    case 'string':
      return [JSON.stringify(node.value)];
    case 'number':
      return [node.raw];
    case 'boolean':
      return [node.value ? 'true' : 'false'];
    case 'null':
      return ['null'];
    default:
      throw new Error(`Unknown node type '${node.type}'`);
  }
}
