// Headless "active diff" state shared by the Prev/Next toolbar buttons,
// Alt+Up/Down, Alt+wheel, double-clicking a diff block or the overview
// strip, and the merge actions. Since both panes are row-aligned (a diff
// always lands on the same line number in both), there's just one `line`
// per entry, not a separate left/right line.

export function createDiffNav() {
  let entries = []; // ordered list of diff records, each with at least {kind, line, endLine}
  let index = -1;
  const listeners = [];

  function notify() {
    const current = index >= 0 ? entries[index] : null;
    for (const fn of listeners) fn(current, index, entries.length);
  }

  return {
    setEntries(newEntries) {
      entries = newEntries;
      index = entries.length ? 0 : -1;
      notify();
    },
    step(direction) {
      if (!entries.length) return;
      index = (index + direction + entries.length) % entries.length;
      notify();
    },
    goTo(i) {
      if (!entries.length) return;
      index = Math.max(0, Math.min(entries.length - 1, i));
      notify();
    },
    // Same as goTo, but doesn't notify -- for resyncing the "current" pointer
    // to match the viewport right before a relative step (Prev/Next/Alt+
    // arrows/Alt+wheel), so navigation always continues from wherever the
    // user is actually looking rather than a stale index. The subsequent
    // step() call notifies once, so this never causes a double scroll/flicker.
    resyncTo(i) {
      if (!entries.length) return;
      index = Math.max(0, Math.min(entries.length - 1, i));
    },
    current() {
      return index >= 0 ? entries[index] : null;
    },
    // Nearest diff to a given line -- used by the overview strip, where a
    // double-click is inherently approximate (a thin proportional ruler).
    nearestIndexByLine(targetLine) {
      if (!entries.length) return -1;
      let best = 0;
      let bestDist = Infinity;
      entries.forEach((e, i) => {
        const dist = Math.abs(e.line - targetLine);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      });
      return best;
    },
    // Exact diff whose rendered block actually contains a given line -- used
    // for double-clicking inside the editor's real content, where the click
    // should only take effect when it's genuinely on a diff block.
    indexContainingLine(line) {
      return entries.findIndex((e) => line >= e.line && line <= e.endLine);
    },
    onChange(fn) {
      listeners.push(fn);
    },
    get length() {
      return entries.length;
    },
  };
}
