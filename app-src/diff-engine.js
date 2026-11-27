// Combined structural diff + ALIGNED rendering.
//
// This does not diff two independently-printed texts -- it builds both panes'
// text TOGETHER, row by row, so that anything the two sides have in common
// lands on the exact same line number in both editors. Where one side has
// content the other lacks (an added/removed key or array element), the other
// side gets blank filler lines inserted so the two panes stay the same total
// height and everything below stays aligned. Matched array elements are
// re-ordered to a single common sequence (left's original order, by
// convention) on BOTH sides, rather than each side keeping its own original
// order -- that's what actually makes reordering-only changes disappear
// visually instead of just being un-flagged.
//
// Objects are compared as maps -- key order never matters for MATCHING, and
// any key in `ignoreSet` is rendered on both sides (unchanged, uncolored) but
// never used to decide whether two objects match and never flagged as a diff,
// anywhere in the tree.
//
// Arrays are matched order-independently by default: elements are first
// multiset-matched by an exact structural hash (handles pure reordering and
// true duplicates for free, recursively at every depth), then the small
// leftover of genuinely-changed elements is paired up by a shared identity
// field if one exists, else by greedy structural similarity. An
// `orderSensitive` flag switches to a simple LCS-based positional diff
// instead, for callers that want strict order checking (no "moved" concept
// applies there -- order differences are exactly what that mode reports).
//
// alignTrees() returns:
//   leftText / rightText : the two panes' full text, same line count.
//   rowKinds  : per row (0-indexed, shared by both sides since a row is
//               either matched, or blank-padded on one side -- never two
//               DIFFERENT real kinds at once), 'added'|'removed'|'modified'|
//               'type-changed'|null.
//   rowMoved  : per row, true if this row is part of an array element that
//               hash-matched exactly but changed position -- informational
//               only, never a counted diff, and mutually exclusive with a
//               non-null rowKinds entry (an exact match is by definition
//               fully equal, so nothing underneath it is ever also flagged).
//   records   : one entry per leaf-level change, or per whole added/removed
//               subtree (never one entry per leaf INSIDE an added/removed
//               subtree -- that would make the diff count meaningless),
//               `{ kind, row, endRow, leftPath, rightPath, parentLeftPath,
//               parentRightPath }`, ascending by row. leftPath/rightPath
//               locate the value itself in each parsed tree (null on the
//               side that doesn't have it); parentLeftPath/parentRightPath
//               locate its containing object/array on each side (always
//               resolvable, since a diff's ancestors are always matched --
//               an unmatched ancestor would itself be the added/removed
//               record instead). This is exactly what a merge (see
//               merge.js) needs to splice a single diff's change from one
//               side to the other without touching anything else.

import { hashNode, deepEqualNodes, leafEqual } from './hash.js';
import { printSolo, indentStr } from './printer.js';

const DEFAULT_ID_KEYS = ['id', 'Id', 'ID', 'key', 'Key', 'name', 'Name', 'guid', 'Guid', 'GUID', 'uuid', 'Uuid'];
const SIMILARITY_SHAPE_CAP = 500;
const LCS_CELL_CAP = 250000;

export function alignTrees(leftRoot, rightRoot, options) {
  const { ignoreSet, orderSensitive } = options;
  const block = alignValue(leftRoot, rightRoot, [], [], ignoreSet, orderSensitive, 0);
  return {
    leftText: block.left.join('\n'),
    rightText: block.right.join('\n'),
    rowKinds: block.kinds,
    rowMoved: block.moved,
    records: block.records.slice().sort((a, b) => a.row - b.row),
  };
}

// ---------------------------------------------------------------------------
// Row-block helpers. A block is { left, right, kinds, moved, records }, with
// left/right/kinds/moved all the same length, and records' `row`/`endRow`
// values relative to the block's own row 0 (rebased on concat).
// ---------------------------------------------------------------------------

function singleRow(leftText, rightText, kind, pathInfo) {
  return {
    left: [leftText],
    right: [rightText],
    kinds: [kind ?? null],
    moved: [false],
    records: kind ? [{ kind, row: 0, endRow: 0, ...pathInfo }] : [],
  };
}

function concatBlocks(blocks) {
  const left = [];
  const right = [];
  const kinds = [];
  const moved = [];
  const records = [];
  let offset = 0;
  // Plain loops rather than push(...spread): spreading a block with tens of
  // thousands of rows overflows the call stack (RangeError) on big exports.
  for (const b of blocks) {
    appendAll(left, b.left);
    appendAll(right, b.right);
    appendAll(kinds, b.kinds);
    appendAll(moved, b.moved);
    for (const r of b.records) records.push({ ...r, row: r.row + offset, endRow: r.endRow + offset });
    offset += b.left.length;
  }
  return { left, right, kinds, moved, records };
}

function appendAll(target, source) {
  for (let i = 0; i < source.length; i++) target.push(source[i]);
}

function markMoved(block) {
  return { ...block, moved: block.moved.map(() => true) };
}

// A whole subtree that exists on only one side: real content (and its own
// diff color) on `side`, blank filler on the other, one diff record. Passing
// kind=null renders it uncolored and un-counted (used for ignored keys that
// are present on only one side -- still visible, but excluded from diffing).
function renderSoloAsBlock(node, side, depth, kind, pathInfo) {
  const lines = printSolo(node, depth);
  const blank = lines.map(() => '');
  return {
    left: side === 'left' ? lines : blank,
    right: side === 'right' ? lines : blank,
    kinds: lines.map(() => kind ?? null),
    moved: lines.map(() => false),
    records: kind ? [{ kind, row: 0, endRow: lines.length - 1, ...pathInfo }] : [],
  };
}

// Two colliding types (or an ignored key whose value we're not diffing) --
// nothing to align internally, so just top-align both sides' own rendering
// and pad the shorter to match.
function renderTypeChanged(left, right, depth, pathInfo) {
  const leftLines = printSolo(left, depth);
  const rightLines = printSolo(right, depth);
  const height = Math.max(leftLines.length, rightLines.length);
  while (leftLines.length < height) leftLines.push('');
  while (rightLines.length < height) rightLines.push('');
  return {
    left: leftLines,
    right: rightLines,
    kinds: new Array(height).fill('type-changed'),
    moved: new Array(height).fill(false),
    records: [{ kind: 'type-changed', row: 0, endRow: height - 1, ...pathInfo }],
  };
}

// An ignored key's value, present on both sides: shown as-is on each side,
// height-padded to match, but never compared and never colored.
function renderOpaquePair(leftVal, rightVal, depth) {
  const leftLines = printSolo(leftVal, depth);
  const rightLines = printSolo(rightVal, depth);
  const height = Math.max(leftLines.length, rightLines.length);
  while (leftLines.length < height) leftLines.push('');
  while (rightLines.length < height) rightLines.push('');
  return {
    left: leftLines,
    right: rightLines,
    kinds: new Array(height).fill(null),
    moved: new Array(height).fill(false),
    records: [],
  };
}

// For a sequence of items where each is 'pair' (real content both sides),
// 'leftOnly', or 'rightOnly': does item i need a trailing comma on each side?
// Computed independently per side, since a leftOnly item contributes nothing
// to the right side's own comma-separated sequence, and vice versa.
function computeCommaFlags(items) {
  const needsLeft = new Array(items.length).fill(false);
  const needsRight = new Array(items.length).fill(false);
  let sawLeftLater = false;
  let sawRightLater = false;
  for (let i = items.length - 1; i >= 0; i--) {
    needsLeft[i] = sawLeftLater;
    needsRight[i] = sawRightLater;
    if (items[i].type !== 'rightOnly') sawLeftLater = true;
    if (items[i].type !== 'leftOnly') sawRightLater = true;
  }
  return { needsLeft, needsRight };
}

function indentArrayEntry(block, depth, type) {
  const pad = indentStr(depth);
  if (type !== 'rightOnly') block.left[0] = pad + block.left[0];
  if (type !== 'leftOnly') block.right[0] = pad + block.right[0];
  return block;
}

function indentObjectEntry(block, depth, key, type) {
  const label = JSON.stringify(key) + ': ';
  const pad = indentStr(depth);
  if (type !== 'rightOnly') block.left[0] = pad + label + block.left[0];
  if (type !== 'leftOnly') block.right[0] = pad + label + block.right[0];
  return block;
}

// ---------------------------------------------------------------------------
// Value dispatch
// ---------------------------------------------------------------------------

function alignValue(left, right, leftPath, rightPath, ignoreSet, orderSensitive, depth) {
  if (!left) return renderSoloAsBlock(right, 'right', depth, 'added', pathInfoFor(leftPath, rightPath));
  if (!right) return renderSoloAsBlock(left, 'left', depth, 'removed', pathInfoFor(leftPath, rightPath));
  if (left.type !== right.type) return renderTypeChanged(left, right, depth, pathInfoFor(leftPath, rightPath));
  if (left.type === 'object') return alignObject(left, right, leftPath, rightPath, ignoreSet, orderSensitive, depth);
  if (left.type === 'array') {
    return orderSensitive
      ? alignArrayOrdered(left, right, leftPath, rightPath, ignoreSet, orderSensitive, depth)
      : alignArrayUnordered(left, right, leftPath, rightPath, ignoreSet, orderSensitive, depth);
  }
  const leftText = printSolo(left, depth)[0];
  const rightText = printSolo(right, depth)[0];
  return singleRow(leftText, rightText, leafEqual(left, right) ? null : 'modified', pathInfoFor(leftPath, rightPath));
}

// Path info attached to a record: leftPath/rightPath locate the value on
// each side; parentLeftPath/parentRightPath (one segment shorter) locate its
// containing object/array, needed to splice a merge in without a
// destination-side path to overwrite (an add or a remove).
function pathInfoFor(leftPath, rightPath) {
  return {
    leftPath,
    rightPath,
    parentLeftPath: leftPath.slice(0, -1),
    parentRightPath: rightPath.slice(0, -1),
  };
}

// ---------------------------------------------------------------------------
// Objects
// ---------------------------------------------------------------------------

function alignObject(leftObj, rightObj, leftPath, rightPath, ignoreSet, orderSensitive, depth) {
  const rightByKey = new Map(rightObj.entries.map((e) => [e.key, e.value]));
  const seen = new Set();
  const items = [];
  for (const entry of leftObj.entries) {
    seen.add(entry.key);
    const rv = rightByKey.get(entry.key);
    const ignored = ignoreSet.has(entry.key);
    if (rv !== undefined) items.push({ type: 'pair', key: entry.key, leftVal: entry.value, rightVal: rv, ignored });
    else items.push({ type: 'leftOnly', key: entry.key, leftVal: entry.value, ignored });
  }
  for (const entry of rightObj.entries) {
    if (seen.has(entry.key)) continue;
    items.push({ type: 'rightOnly', key: entry.key, rightVal: entry.value, ignored: ignoreSet.has(entry.key) });
  }

  if (items.length === 0) return singleRow('{}', '{}', null);

  const { needsLeft, needsRight } = computeCommaFlags(items);
  const blocks = [singleRow('{', '{', null)];
  items.forEach((item, idx) => {
    const childLeftPath = item.type !== 'rightOnly' ? [...leftPath, { k: item.key }] : null;
    const childRightPath = item.type !== 'leftOnly' ? [...rightPath, { k: item.key }] : null;
    let block;
    if (item.type === 'pair') {
      block = item.ignored
        ? renderOpaquePair(item.leftVal, item.rightVal, depth + 1)
        : alignValue(item.leftVal, item.rightVal, childLeftPath, childRightPath, ignoreSet, orderSensitive, depth + 1);
    } else if (item.type === 'leftOnly') {
      block = renderSoloAsBlock(item.leftVal, 'left', depth + 1, item.ignored ? null : 'removed', {
        leftPath: childLeftPath,
        rightPath: childRightPath,
        parentLeftPath: leftPath,
        parentRightPath: rightPath,
      });
    } else {
      block = renderSoloAsBlock(item.rightVal, 'right', depth + 1, item.ignored ? null : 'added', {
        leftPath: childLeftPath,
        rightPath: childRightPath,
        parentLeftPath: leftPath,
        parentRightPath: rightPath,
      });
    }
    block = indentObjectEntry(block, depth + 1, item.key, item.type);
    if (needsLeft[idx] && item.type !== 'rightOnly') block.left[block.left.length - 1] += ',';
    if (needsRight[idx] && item.type !== 'leftOnly') block.right[block.right.length - 1] += ',';
    blocks.push(block);
  });
  blocks.push(singleRow(indentStr(depth) + '}', indentStr(depth) + '}', null));
  return concatBlocks(blocks);
}

// ---------------------------------------------------------------------------
// Arrays -- shared item-sequence renderer for both the unordered (hash
// matching) and ordered (LCS) strategies below.
// ---------------------------------------------------------------------------

function renderArrayItems(items, leftItems, rightItems, leftPath, rightPath, ignoreSet, orderSensitive, depth) {
  if (items.length === 0) return singleRow('[]', '[]', null);

  const { needsLeft, needsRight } = computeCommaFlags(items);
  const blocks = [singleRow('[', '[', null)];
  // Where a one-sided element should be inserted on the OTHER side if it is
  // merged across: right after the element that precedes it in the display
  // order. (Appending instead is harmless when array order is ignored, but
  // in order-sensitive mode it would create a new difference every merge.)
  let lastLi = -1;
  let lastRi = -1;
  items.forEach((item, idx) => {
    const childLeftPath = item.type !== 'rightOnly' ? [...leftPath, { i: item.li }] : null;
    const childRightPath = item.type !== 'leftOnly' ? [...rightPath, { i: item.ri }] : null;
    let block;
    if (item.type === 'pair') {
      block = alignValue(leftItems[item.li], rightItems[item.ri], childLeftPath, childRightPath, ignoreSet, orderSensitive, depth + 1);
      if (item.moved) block = markMoved(block);
    } else if (item.type === 'leftOnly') {
      block = renderSoloAsBlock(leftItems[item.li], 'left', depth + 1, 'removed', {
        leftPath: childLeftPath,
        rightPath: childRightPath,
        parentLeftPath: leftPath,
        parentRightPath: rightPath,
        insertAt: lastRi + 1,
      });
    } else {
      block = renderSoloAsBlock(rightItems[item.ri], 'right', depth + 1, 'added', {
        leftPath: childLeftPath,
        rightPath: childRightPath,
        parentLeftPath: leftPath,
        parentRightPath: rightPath,
        insertAt: lastLi + 1,
      });
    }
    if (item.type !== 'rightOnly') lastLi = item.li;
    if (item.type !== 'leftOnly') lastRi = item.ri;
    block = indentArrayEntry(block, depth + 1, item.type);
    if (needsLeft[idx] && item.type !== 'rightOnly') block.left[block.left.length - 1] += ',';
    if (needsRight[idx] && item.type !== 'leftOnly') block.right[block.right.length - 1] += ',';
    blocks.push(block);
  });
  blocks.push(singleRow(indentStr(depth) + ']', indentStr(depth) + ']', null));
  return concatBlocks(blocks);
}

// --- order-independent matching --------------------------------------------

function matchArraysExact(leftItems, rightItems, ignoreSet) {
  const leftBuckets = bucketByHash(leftItems, ignoreSet);
  const rightBuckets = bucketByHash(rightItems, ignoreSet);
  const matchedLeft = new Set();
  const matchedRight = new Set();
  const exactPairs = [];

  for (const [hash, leftIdxs] of leftBuckets) {
    const rightIdxs = rightBuckets.get(hash);
    if (!rightIdxs) continue;
    const n = Math.min(leftIdxs.length, rightIdxs.length);
    for (let k = 0; k < n; k++) {
      const li = leftIdxs[k];
      const ri = rightIdxs[k];
      if (deepEqualNodes(leftItems[li], rightItems[ri], ignoreSet)) {
        matchedLeft.add(li);
        matchedRight.add(ri);
        exactPairs.push({ li, ri });
      }
      // Hash collision (astronomically rare): leave both as leftovers so the
      // identity/similarity matching below sorts out what's really different.
    }
  }

  const leftoverLeft = [];
  leftItems.forEach((_, idx) => {
    if (!matchedLeft.has(idx)) leftoverLeft.push(idx);
  });
  const leftoverRight = [];
  rightItems.forEach((_, idx) => {
    if (!matchedRight.has(idx)) leftoverRight.push(idx);
  });
  return { exactPairs, leftoverLeft, leftoverRight };
}

function bucketByHash(items, ignoreSet) {
  const buckets = new Map();
  items.forEach((item, idx) => {
    const h = hashNode(item, ignoreSet);
    let bucket = buckets.get(h);
    if (!bucket) {
      bucket = [];
      buckets.set(h, bucket);
    }
    bucket.push(idx);
  });
  return buckets;
}

function alignArrayUnordered(left, right, leftPath, rightPath, ignoreSet, orderSensitive, depth) {
  const leftItems = left.items;
  const rightItems = right.items;

  const { exactPairs, leftoverLeft, leftoverRight } = matchArraysExact(leftItems, rightItems, ignoreSet);
  const joined = tryIdentityJoin(leftItems, rightItems, leftoverLeft, leftoverRight);
  const { pairs: fuzzyPairs, remLeft, remRight } =
    joined ?? similarityMatch(leftItems, rightItems, leftoverLeft, leftoverRight, ignoreSet);

  const pairByLeft = new Map();
  for (const p of exactPairs) pairByLeft.set(p.li, { li: p.li, ri: p.ri, exact: true });
  for (const [li, ri] of fuzzyPairs) pairByLeft.set(li, { li, ri, exact: false });
  const removedSet = new Set(remLeft);

  // Left's original order anchors the common sequence -- this is what makes
  // matched elements render on the SAME row on both sides regardless of how
  // either side originally ordered them.
  const items = [];
  leftItems.forEach((_, li) => {
    if (pairByLeft.has(li)) items.push({ type: 'pair', ...pairByLeft.get(li) });
    else if (removedSet.has(li)) items.push({ type: 'leftOnly', li });
  });
  for (const ri of remRight) items.push({ type: 'rightOnly', ri });
  flagMovedPairs(items);

  return renderArrayItems(items, leftItems, rightItems, leftPath, rightPath, ignoreSet, orderSensitive, depth);
}

// An element only counts as "moved" when its order RELATIVE to the other
// matched elements changed -- not merely because its index shifted. (Insert
// one element at the top of an array and every later element's index shifts
// by one; flagging all of them as moved buries the one real change.) The
// longest increasing subsequence of right-side indices, walked in left order,
// is the largest set of pairs that kept their relative order; every exact
// pair outside it is what actually moved.
function flagMovedPairs(items) {
  const pairs = items.filter((it) => it.type === 'pair');
  if (pairs.length < 2) return;
  const keep = longestIncreasingSubsequence(pairs.map((p) => p.ri));
  pairs.forEach((p, idx) => {
    p.moved = p.exact && !keep.has(idx);
  });
}

// Patience-sorting LIS, O(n log n). Returns the set of positions in `seq`
// that belong to one longest strictly increasing subsequence.
export function longestIncreasingSubsequence(seq) {
  const tailIdx = [];
  const prev = new Array(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0;
    let hi = tailIdx.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tailIdx[mid]] < seq[i]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tailIdx[lo - 1];
    tailIdx[lo] = i;
  }
  const keep = new Set();
  let k = tailIdx.length ? tailIdx[tailIdx.length - 1] : -1;
  while (k >= 0) {
    keep.add(k);
    k = prev[k];
  }
  return keep;
}

// --- identity-field join --------------------------------------------------

function scalarKeyOf(node) {
  if (node.type === 'string') return 's:' + node.value;
  if (node.type === 'number') return 'n:' + node.raw;
  if (node.type === 'boolean') return 'b:' + node.value;
  return null;
}

function collectUniqueScalarMap(items, idxs, key) {
  const map = new Map();
  for (const idx of idxs) {
    const node = items[idx];
    if (node.type !== 'object') return null;
    const entry = node.entries.find((e) => e.key === key);
    if (!entry) return null;
    const scalar = scalarKeyOf(entry.value);
    if (scalar === null) return null;
    if (map.has(scalar)) return null; // not unique -- can't use this key to join
    map.set(scalar, idx);
  }
  return map;
}

function discoverCandidateKeys(items, idxs) {
  if (idxs.length === 0) return [];
  const first = items[idxs[0]];
  if (first.type !== 'object') return [];
  const keys = [...DEFAULT_ID_KEYS];
  for (const entry of first.entries) {
    if (!keys.includes(entry.key)) keys.push(entry.key);
  }
  return keys;
}

function tryIdentityJoin(leftItems, rightItems, leftIdxs, rightIdxs) {
  if (leftIdxs.length === 0 || rightIdxs.length === 0) return null;
  const candidateKeys = discoverCandidateKeys(leftItems, leftIdxs);
  for (const key of candidateKeys) {
    const leftMap = collectUniqueScalarMap(leftItems, leftIdxs, key);
    if (!leftMap) continue;
    const rightMap = collectUniqueScalarMap(rightItems, rightIdxs, key);
    if (!rightMap) continue;

    const pairs = [];
    const remLeft = [];
    const usedRight = new Set();
    for (const [scalar, li] of leftMap) {
      const ri = rightMap.get(scalar);
      if (ri !== undefined) {
        pairs.push([li, ri]);
        usedRight.add(ri);
      } else {
        remLeft.push(li);
      }
    }
    // A conventional id key (id, key, name, ...) present and unique on every
    // leftover is authoritative: elements with different ids are different
    // entities, even if nothing pairs. A key merely discovered on the first
    // object (say "a") only counts if it pairs every element on the smaller
    // side; otherwise it is just a field whose value changed, and the
    // similarity fallback should decide.
    const conventional = DEFAULT_ID_KEYS.includes(key);
    const needed = conventional ? 0 : Math.min(leftIdxs.length, rightIdxs.length);
    if (pairs.length < needed) continue;
    const remRight = rightIdxs.filter((ri) => !usedRight.has(ri));
    return { pairs, remLeft, remRight };
  }
  return null;
}

// --- structural-similarity fallback ---------------------------------------

function similarityMatch(leftItems, rightItems, leftIdxs, rightIdxs, ignoreSet) {
  if (leftIdxs.length === 0 || rightIdxs.length === 0) {
    return { pairs: [], remLeft: leftIdxs.slice(), remRight: rightIdxs.slice() };
  }
  if (leftIdxs.length * rightIdxs.length > SIMILARITY_SHAPE_CAP * SIMILARITY_SHAPE_CAP) {
    return similarityMatchByShapeBucket(leftItems, rightItems, leftIdxs, rightIdxs, ignoreSet);
  }
  return greedySimilarityMatch(leftItems, rightItems, leftIdxs, rightIdxs, ignoreSet);
}

function shapeSignature(node) {
  if (node.type === 'object') return 'o:' + node.entries.map((e) => e.key).sort().join(',');
  if (node.type === 'array') return 'a:' + node.items.length;
  return node.type;
}

function similarityMatchByShapeBucket(leftItems, rightItems, leftIdxs, rightIdxs, ignoreSet) {
  const leftByShape = new Map();
  for (const idx of leftIdxs) {
    const s = shapeSignature(leftItems[idx]);
    if (!leftByShape.has(s)) leftByShape.set(s, []);
    leftByShape.get(s).push(idx);
  }
  const rightByShape = new Map();
  for (const idx of rightIdxs) {
    const s = shapeSignature(rightItems[idx]);
    if (!rightByShape.has(s)) rightByShape.set(s, []);
    rightByShape.get(s).push(idx);
  }

  const pairs = [];
  const remLeft = [];
  const remRight = [];
  for (const [shape, lIdxs] of leftByShape) {
    const rIdxs = rightByShape.get(shape);
    if (!rIdxs) {
      remLeft.push(...lIdxs);
      continue;
    }
    const sub = greedySimilarityMatch(leftItems, rightItems, lIdxs, rIdxs, ignoreSet);
    pairs.push(...sub.pairs);
    remLeft.push(...sub.remLeft);
    remRight.push(...sub.remRight);
    rightByShape.delete(shape);
  }
  for (const rIdxs of rightByShape.values()) remRight.push(...rIdxs);
  return { pairs, remLeft, remRight };
}

function greedySimilarityMatch(leftItems, rightItems, leftIdxs, rightIdxs, ignoreSet) {
  const scored = [];
  for (const li of leftIdxs) {
    for (const ri of rightIdxs) {
      const score = similarityScore(leftItems[li], rightItems[ri], ignoreSet);
      if (score > 0) scored.push([score, li, ri]);
    }
  }
  scored.sort((a, b) => b[0] - a[0]);

  const usedLeft = new Set();
  const usedRight = new Set();
  const pairs = [];
  for (const [, li, ri] of scored) {
    if (usedLeft.has(li) || usedRight.has(ri)) continue;
    pairs.push([li, ri]);
    usedLeft.add(li);
    usedRight.add(ri);
  }
  const remLeft = leftIdxs.filter((li) => !usedLeft.has(li));
  const remRight = rightIdxs.filter((ri) => !usedRight.has(ri));
  return { pairs, remLeft, remRight };
}

// Leaf maps are cached per node: greedy matching scores every left/right
// pair, so rebuilding them per pair made the fallback O(L * R * subtreeSize).
const leafCache = new WeakMap();

function leavesOf(node, ignoreSet) {
  const cached = leafCache.get(node);
  if (cached && cached.ignoreSet === ignoreSet) return cached.leaves;
  const leaves = new Map();
  collectLeaves(node, '', ignoreSet, leaves);
  leafCache.set(node, { ignoreSet, leaves });
  return leaves;
}

function similarityScore(a, b, ignoreSet) {
  if (a.type !== b.type) return 0;
  const leavesA = leavesOf(a, ignoreSet);
  const leavesB = leavesOf(b, ignoreSet);
  if (leavesA.size === 0 && leavesB.size === 0) return 1;
  let common = 0;
  for (const [path, val] of leavesA) {
    if (leavesB.get(path) === val) common++;
  }
  const union = leavesA.size + leavesB.size - common;
  return union === 0 ? 0 : common / union;
}

function collectLeaves(node, path, ignoreSet, out) {
  if (node.type === 'object') {
    for (const entry of node.entries) {
      if (ignoreSet.has(entry.key)) continue;
      collectLeaves(entry.value, path + '.' + JSON.stringify(entry.key), ignoreSet, out);
    }
  } else if (node.type === 'array') {
    node.items.forEach((item, idx) => collectLeaves(item, path + '[' + idx + ']', ignoreSet, out));
  } else {
    out.set(path, node.type + ':' + (node.type === 'number' ? node.raw : String(node.value)));
  }
}

// ---------------------------------------------------------------------------
// Order-sensitive fallback (simple LCS-based positional diff)
// ---------------------------------------------------------------------------

function alignArrayOrdered(left, right, leftPath, rightPath, ignoreSet, orderSensitive, depth) {
  const items = orderedItems(left.items, right.items, ignoreSet);
  return renderArrayItems(items, left.items, right.items, leftPath, rightPath, ignoreSet, orderSensitive, depth);
}

function orderedItems(leftItems, rightItems, ignoreSet) {
  const n = leftItems.length;
  const m = rightItems.length;
  const hashesL = leftItems.map((it) => hashNode(it, ignoreSet));
  const hashesR = rightItems.map((it) => hashNode(it, ignoreSet));
  const same = (a, b) => hashesL[a] === hashesR[b] && deepEqualNodes(leftItems[a], rightItems[b], ignoreSet);

  // Common prefix and suffix cost O(n) and usually shrink the expensive
  // middle section to the handful of elements that actually changed.
  let start = 0;
  while (start < n && start < m && same(start, start)) start++;
  let endL = n;
  let endR = m;
  while (endL > start && endR > start && same(endL - 1, endR - 1)) {
    endL--;
    endR--;
  }

  const head = [];
  for (let k = 0; k < start; k++) head.push({ type: 'pair', li: k, ri: k, exact: true });
  const tail = [];
  for (let a = endL, b = endR; a < n; a++, b++) tail.push({ type: 'pair', li: a, ri: b, exact: true });

  const midN = endL - start;
  const midM = endR - start;
  let middle;
  if (midN * midM > LCS_CELL_CAP) {
    // Too big for an O(n*m) table: compare the changed middle positionally.
    middle = [];
    const len = Math.min(midN, midM);
    for (let k = 0; k < len; k++) middle.push({ type: 'pair', li: start + k, ri: start + k, exact: false });
    for (let k = len; k < midN; k++) middle.push({ type: 'leftOnly', li: start + k });
    for (let k = len; k < midM; k++) middle.push({ type: 'rightOnly', ri: start + k });
  } else {
    middle = pairReplacedRuns(lcsItems(start, endL, endR, same));
  }
  return head.concat(middle, tail);
}

function lcsItems(start, endL, endR, same) {
  const n = endL - start;
  const m = endR - start;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let a = n - 1; a >= 0; a--) {
    for (let b = m - 1; b >= 0; b--) {
      dp[a][b] = same(start + a, start + b) ? dp[a + 1][b + 1] + 1 : Math.max(dp[a + 1][b], dp[a][b + 1]);
    }
  }

  const items = [];
  let a = 0;
  let b = 0;
  while (a < n && b < m) {
    if (same(start + a, start + b)) {
      items.push({ type: 'pair', li: start + a, ri: start + b, exact: true });
      a++;
      b++;
    } else if (dp[a + 1][b] >= dp[a][b + 1]) {
      items.push({ type: 'leftOnly', li: start + a });
      a++;
    } else {
      items.push({ type: 'rightOnly', ri: start + b });
      b++;
    }
  }
  for (; a < n; a++) items.push({ type: 'leftOnly', li: start + a });
  for (; b < m; b++) items.push({ type: 'rightOnly', ri: start + b });
  return items;
}

// LCS alone reports an element whose content changed in place as "removed"
// plus "added". Within each run of unmatched items between two exact
// matches, pair removed and added elements positionally so an edited element
// reads as one modified element, the way a line diff shows a changed line.
function pairReplacedRuns(items) {
  const out = [];
  let k = 0;
  while (k < items.length) {
    if (items[k].type === 'pair') {
      out.push(items[k++]);
      continue;
    }
    const lefts = [];
    const rights = [];
    while (k < items.length && items[k].type !== 'pair') {
      if (items[k].type === 'leftOnly') lefts.push(items[k].li);
      else rights.push(items[k].ri);
      k++;
    }
    const len = Math.min(lefts.length, rights.length);
    for (let p = 0; p < len; p++) out.push({ type: 'pair', li: lefts[p], ri: rights[p], exact: false });
    for (let p = len; p < lefts.length; p++) out.push({ type: 'leftOnly', li: lefts[p] });
    for (let p = len; p < rights.length; p++) out.push({ type: 'rightOnly', ri: rights[p] });
  }
  return out;
}
