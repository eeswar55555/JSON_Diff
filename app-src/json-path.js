// Formats a diff record's path (segments like {k: 'nodes'} / {i: 3}) as a
// readable JSON path: $.nodes[3].config["display name"]

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function formatPath(segments) {
  if (!segments) return '';
  let out = '$';
  for (const seg of segments) {
    if ('i' in seg) out += `[${seg.i}]`;
    else if (IDENTIFIER.test(seg.k)) out += `.${seg.k}`;
    else out += `[${JSON.stringify(seg.k)}]`;
  }
  return out;
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
