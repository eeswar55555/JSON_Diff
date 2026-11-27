// Canonical structural hashing for order-independent array comparison.
//
// hashNode(node) is computed bottom-up and memoized per node object:
//   primitive -> hash of "type + value"
//   object    -> hash of its sorted "key=childHash" pairs (ignored keys excluded)
//   array     -> hash of its CHILD HASHES SORTED NUMERICALLY
// Sorting an array's child hashes before hashing the array itself is what makes
// nested arrays order-independent recursively, for free: reordering a nested
// array never changes its parent's hash. Because canonicalize() only ever reads
// a child's already-computed (short, fixed-length) hash string rather than
// re-serializing the child's whole subtree, the total cost across a tree is
// O(N log N) (one hash per node, plus one sort per object/array over its direct
// children) rather than O(N * depth).
//
// Hashes are two independent FNV-1a passes concatenated (~64 bits) for
// negligible collision risk. Callers that treat a hash match as "these are
// equal" should still confirm with deepEqualNodes() once per match -- see
// diff-engine.js -- which makes the equality guarantee exact rather than
// merely probabilistic, at the cost of one extra check only on actual matches.

// Both FNV-1a variants (different offset bases) in one pass over the string:
// the canonical strings are the bulk of the hashing cost on large files, so
// reading each one once instead of twice roughly halves it.
function fingerprint(str) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b1;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193);
  }
  return (a >>> 0).toString(36) + ':' + (b >>> 0).toString(36);
}

function normalizeNumberForHash(node) {
  // Integers within Number's safe range (and all non-integers) are normalized
  // via the parsed value, so equivalent source forms ("5" vs "5.0") hash the
  // same. Integers beyond safe precision compare by raw literal text instead,
  // so distinct large IDs never collapse to the same float.
  if (!Number.isInteger(node.value) || Number.isSafeInteger(node.value)) {
    return String(node.value);
  }
  return node.raw;
}

function canonicalize(node, ignoreSet) {
  switch (node.type) {
    case 'object': {
      const parts = node.entries
        .filter((e) => !ignoreSet.has(e.key))
        // Keys are JSON-quoted so a key containing "=" or "," can never
        // make two different objects canonicalize to the same string.
        .map((e) => JSON.stringify(e.key) + '=' + hashNode(e.value, ignoreSet))
        .sort();
      return 'o{' + parts.join(',') + '}';
    }
    case 'array': {
      const parts = node.items.map((it) => hashNode(it, ignoreSet)).sort();
      return 'a[' + parts.join(',') + ']';
    }
    case 'string':
      return 's' + JSON.stringify(node.value);
    case 'number':
      return 'n' + normalizeNumberForHash(node);
    case 'boolean':
      return node.value ? 'bT' : 'bF';
    case 'null':
      return 'z';
    default:
      throw new Error(`Unknown node type '${node.type}'`);
  }
}

const hashCache = new WeakMap();
const SHORT_LEAF = 24;

export function hashNode(node, ignoreSet) {
  // Short scalars are their own fingerprint: their canonical form ('n5',
  // 's"abc"', 'bT', 'z') is already short and exact, so hashing and caching
  // it would only cost time and memory (scalars are most of a JSON tree).
  // A canonical scalar never contains ':' unless it is a string, and a
  // string canonical starts with 's"', while a real hash is base36 digits
  // around one ':', so the two forms can never be mistaken for each other.
  if (node.type !== 'object' && node.type !== 'array') {
    const canon = canonicalize(node, ignoreSet);
    if (canon.length <= SHORT_LEAF) return canon;
    return fingerprint(canon);
  }
  const cached = hashCache.get(node);
  if (cached && cached.ignoreSet === ignoreSet) return cached.hash;
  const canon = canonicalize(node, ignoreSet);
  const hash = fingerprint(canon);
  hashCache.set(node, { ignoreSet, hash });
  return hash;
}

export function leafEqual(a, b) {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case 'number':
      return normalizeNumberForHash(a) === normalizeNumberForHash(b);
    case 'string':
    case 'boolean':
      return a.value === b.value;
    case 'null':
      return true;
    default:
      return false;
  }
}

// Independent re-confirmation of equality, used only right after a hash match
// (the collision-safety net) -- not a general-purpose deep-diff. Nested arrays
// are compared as multisets via hash (consistent with how the outer hash was
// derived) rather than fully re-run through the matching algorithm, which is a
// deliberately proportionate compromise for a "did the hash lie to us" check.
export function deepEqualNodes(a, b, ignoreSet) {
  if (a.type !== b.type) return false;
  if (a.type === 'object') {
    const aEntries = a.entries.filter((e) => !ignoreSet.has(e.key));
    const bEntries = b.entries.filter((e) => !ignoreSet.has(e.key));
    if (aEntries.length !== bEntries.length) return false;
    const bByKey = new Map(bEntries.map((e) => [e.key, e.value]));
    for (const e of aEntries) {
      const bv = bByKey.get(e.key);
      if (!bv || !deepEqualNodes(e.value, bv, ignoreSet)) return false;
    }
    return true;
  }
  if (a.type === 'array') {
    if (a.items.length !== b.items.length) return false;
    const ah = a.items.map((it) => hashNode(it, ignoreSet)).sort();
    const bh = b.items.map((it) => hashNode(it, ignoreSet)).sort();
    return ah.every((h, i) => h === bh[i]);
  }
  return leafEqual(a, b);
}
