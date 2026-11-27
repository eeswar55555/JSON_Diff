// Applies a single diff record's change from one side to the other, mutating
// the destination tree in place (except for a root-level diff, where the
// whole destination tree reference is replaced instead, since there's no
// parent to splice into).
//
// Direction 'toRight' means "make the right side match the left side for
// THIS diff" -- add if left has extra content the right lacks, replace if
// both sides have something but differ, remove if left has nothing there
// (i.e. it was a right-only addition). 'toLeft' is the exact mirror. This
// single rule covers every diff kind uniformly -- the caller never needs to
// branch on 'added'/'removed'/'modified'/'type-changed' itself.
//
// Array additions are inserted at record.insertAt (computed by the engine:
// just after the element that precedes it in the aligned display). With
// array order ignored the position would not matter, but in order-sensitive
// mode appending would leave a fresh difference behind after every merge.

function resolveNode(tree, path) {
  let node = tree;
  for (const seg of path) {
    node = 'k' in seg ? node.entries.find((e) => e.key === seg.k).value : node.items[seg.i];
  }
  return node;
}

function setInParent(parent, seg, value) {
  if ('k' in seg) {
    parent.entries.find((e) => e.key === seg.k).value = value;
  } else {
    parent.items[seg.i] = value;
  }
}

function removeFromParent(parent, seg) {
  if ('k' in seg) {
    const idx = parent.entries.findIndex((e) => e.key === seg.k);
    if (idx >= 0) parent.entries.splice(idx, 1);
  } else {
    parent.items.splice(seg.i, 1);
  }
}

function addToParent(parent, seg, value, insertAt) {
  if ('k' in seg) {
    parent.entries.push({ key: seg.k, value });
  } else if (insertAt == null) {
    parent.items.push(value);
  } else {
    // The engine records where the element sits relative to its neighbours
    // (record.insertAt). Honouring it keeps order-sensitive comparisons
    // converging: appending would turn one difference into another.
    parent.items.splice(Math.max(0, Math.min(parent.items.length, insertAt)), 0, value);
  }
}

export function applyMerge(leftTree, rightTree, record, direction) {
  const sourcePath = direction === 'toRight' ? record.leftPath : record.rightPath;
  const destPath = direction === 'toRight' ? record.rightPath : record.leftPath;
  const sourceTree = direction === 'toRight' ? leftTree : rightTree;

  const ownPath = sourcePath ?? destPath;
  if (ownPath.length === 0) {
    // Root-level diff (both sides' root exists but differs in type/value) --
    // there's no parent to splice into, so replace the whole tree instead.
    const clone = structuredClone(resolveNode(sourceTree, sourcePath));
    return direction === 'toRight' ? { leftTree, rightTree: clone } : { leftTree: clone, rightTree };
  }

  const destTree = direction === 'toRight' ? rightTree : leftTree;
  const destParentPath = direction === 'toRight' ? record.parentRightPath : record.parentLeftPath;
  const destParent = resolveNode(destTree, destParentPath);

  if (sourcePath === null) {
    removeFromParent(destParent, destPath[destPath.length - 1]);
  } else {
    const clone = structuredClone(resolveNode(sourceTree, sourcePath));
    if (destPath) setInParent(destParent, destPath[destPath.length - 1], clone);
    else addToParent(destParent, sourcePath[sourcePath.length - 1], clone, record.insertAt);
  }
  return { leftTree, rightTree };
}
