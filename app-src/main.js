import { EditorView } from '@codemirror/view';
import { createEditor, setEditorText, getEditorText } from './editor-setup.js';
import { parseJSON } from './parser.js';
import { alignTrees } from './diff-engine.js';
import { applyMerge } from './merge.js';
import { applyDiffLines, clearDiffLines, setActiveLine } from './diff-decorations.js';
import { createDiffNav } from './diff-nav.js';
import { renderOverviewStrip, updateViewportRect } from './overview-strip.js';
import { loadSettings, saveSettings } from './settings-store.js';
import { renderIgnoreList } from './ignore-list.js';

const settings = loadSettings();
const nav = createDiffNav();

let stale = false;
let suppressStale = false;

// The parsed trees behind the currently-displayed panes -- kept around (not
// just thrown away after rendering) so a merge action can mutate the exact
// node a diff record points at, then re-align from the updated trees.
let currentLeftTree = null;
let currentRightTree = null;
// The last set of {line, cls} decoration entries, kept so the active-diff
// change handler can re-render the overview strips with the active tick
// highlighted without needing to recompute anything.
let currentLineEntries = [];
let currentTotalLines = 0;

const leftView = createEditor(document.getElementById('editor-left'), {
  onDocChanged: markStale,
  onAltWheel: goToDiff,
  onCopyRight: () => mergeActiveDiff('toRight'),
  onCopyLeft: () => mergeActiveDiff('toLeft'),
  onDoubleClickLine: focusDiffAtLine,
});
const rightView = createEditor(document.getElementById('editor-right'), {
  onDocChanged: markStale,
  onAltWheel: goToDiff,
  onCopyRight: () => mergeActiveDiff('toRight'),
  onCopyLeft: () => mergeActiveDiff('toLeft'),
  onDoubleClickLine: focusDiffAtLine,
});

const counterEl = document.getElementById('counter');
const stripEl = document.getElementById('strip-center');
const btnCopyRight = document.getElementById('btn-copy-right');
const btnCopyLeft = document.getElementById('btn-copy-left');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');

function setCounter(text) {
  counterEl.textContent = text;
}

function markStale() {
  if (suppressStale || stale) return;
  stale = true;
  document.body.classList.add('jd-stale');
  clearDiffLines(leftView);
  clearDiffLines(rightView);
  currentLineEntries = [];
  currentTotalLines = 0;
  renderOverviewStrip(stripEl, [], 0);
  nav.setEntries([]);
}

nav.onChange((entry, index, total) => {
  const hasActive = Boolean(entry);
  btnCopyRight.disabled = !hasActive;
  btnCopyLeft.disabled = !hasActive;
  btnPrev.disabled = total === 0;
  btnNext.disabled = total === 0;

  if (!entry) {
    setActiveLine(leftView, null);
    setActiveLine(rightView, null);
    renderOverviewStrip(stripEl, currentLineEntries, currentTotalLines, null);
    setCounter(stale ? 'Edited — Compare to refresh' : total === 0 ? 'No differences' : 'No comparison yet');
    return;
  }
  setActiveLine(leftView, entry.line, entry.endLine);
  setActiveLine(rightView, entry.line, entry.endLine);
  scrollToLine(leftView, entry.line);
  scrollToLine(rightView, entry.line);
  renderOverviewStrip(stripEl, currentLineEntries, currentTotalLines, entry.line);
  setCounter(`${index + 1} / ${total} differences`);
});

function scrollToLine(view, line) {
  if (!line) return;
  const clamped = Math.min(line, view.state.doc.lines);
  const pos = view.state.doc.line(clamped).from;
  view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
}

const KIND_CLASS = {
  added: 'jd-line-added',
  removed: 'jd-line-removed',
  modified: 'jd-line-modified',
  'type-changed': 'jd-line-type',
};

// The actual align + render + decorate pass, reusable both from a fresh
// Compare (parsed straight from the editors' text) and after a merge
// (re-run on the mutated trees, without re-parsing anything).
function runAlign(leftTree, rightTree) {
  currentLeftTree = leftTree;
  currentRightTree = rightTree;

  const ignoreSet = new Set(settings.ignoreKeys);
  const { leftText, rightText, rowKinds, rowMoved, records } = alignTrees(leftTree, rightTree, {
    ignoreSet,
    orderSensitive: !settings.ignoreArrayOrder,
  });

  suppressStale = true;
  setEditorText(leftView, leftText);
  setEditorText(rightView, rightText);
  suppressStale = false;

  // Both panes are row-aligned by construction (a matched/added/removed row
  // always lands on the same line number in both), so one shared class list
  // drives both editors' decorations and both overview strips.
  const lineEntries = [];
  rowKinds.forEach((kind, row) => {
    if (kind) lineEntries.push({ line: row + 1, cls: KIND_CLASS[kind] });
    else if (settings.showMoved && rowMoved[row]) lineEntries.push({ line: row + 1, cls: 'jd-line-moved' });
  });
  currentLineEntries = lineEntries;
  currentTotalLines = rowKinds.length;

  applyDiffLines(leftView, lineEntries);
  applyDiffLines(rightView, lineEntries);

  stale = false;
  document.body.classList.remove('jd-stale');
  nav.setEntries(records.map((r) => ({ ...r, line: r.row + 1, endLine: r.endRow + 1 })));
  updateViewportRect(stripEl, leftView, currentTotalLines);
}

function compare() {
  let leftTree;
  let rightTree;
  try {
    leftTree = parseJSON(getEditorText(leftView));
  } catch (e) {
    setCounter('Left pane: ' + e.message);
    return;
  }
  try {
    rightTree = parseJSON(getEditorText(rightView));
  } catch (e) {
    setCounter('Right pane: ' + e.message);
    return;
  }
  runAlign(leftTree, rightTree);
}

// --- focus-aware navigation --------------------------------------------------
//
// Navigation should always continue from wherever the user is actually
// looking, not a stale "last active" pointer -- so every relative step
// (Prev/Next, Alt+Up/Down, Alt+wheel) first resyncs the active diff to
// whichever one is nearest the vertical center of the currently focused
// pane's viewport, THEN steps from there. Double-clicking a diff block (see
// focusDiffAtLine/wireStripClick) sets the active diff explicitly and
// scrolls it into view, which is exactly what makes it "nearest the
// viewport" too, so the very next step continues from it seamlessly.

function resyncToViewport() {
  const view = rightView.hasFocus ? rightView : leftView;
  const desiredHeight = view.scrollDOM.scrollTop + view.scrollDOM.clientHeight / 2;
  const clampedHeight = Math.max(0, Math.min(desiredHeight, view.contentHeight - 1));
  const centerLine = view.state.doc.lineAt(view.lineBlockAtHeight(clampedHeight).from).number;
  const idx = nav.nearestIndexByLine(centerLine);
  if (idx >= 0) nav.resyncTo(idx);
}

function goToDiff(direction) {
  resyncToViewport();
  nav.step(direction);
}

// Double-clicking a diff block's actual rendered lines (in either editor)
// makes it the active diff. Single-click is deliberately left with no
// handler at all -- it must never change focus or trigger anything.
function focusDiffAtLine(line) {
  const idx = nav.indexContainingLine(line);
  if (idx >= 0) nav.goTo(idx);
}

// --- merge (Copy to Right / Copy to Left) -----------------------------------
//
// Operates ONLY on the currently active diff -- never a bulk/whole-pane
// copy. "toRight" makes the right side match the left side for this one
// diff (add/replace/remove as appropriate); "toLeft" is the mirror. After
// merging, that diff is gone, so re-align from the mutated trees and try to
// keep the active pointer at whatever diff is now nearest the merged one's
// old position (typically the next remaining diff).
function mergeActiveDiff(direction) {
  const record = nav.current();
  if (!record) return;
  const mergedLine = record.line;
  const { leftTree, rightTree } = applyMerge(currentLeftTree, currentRightTree, record, direction);
  runAlign(leftTree, rightTree);
  const idx = nav.nearestIndexByLine(mergedLine);
  if (idx >= 0) nav.goTo(idx);
}

document.getElementById('btn-compare').addEventListener('click', compare);
// Plain step, no viewport resync -- clicking a toolbar button removes focus
// from both editors, so "nearest diff to the current viewport" would fall
// back to whichever editor last had focus at ITS last scroll position (often
// the untouched top), unmooring the button from wherever the user actually
// left off. Resync only makes sense for the in-editor actions below, which
// are guaranteed to fire while an editor genuinely has focus.
btnPrev.addEventListener('click', () => nav.step(-1));
btnNext.addEventListener('click', () => nav.step(1));
btnCopyRight.addEventListener('click', () => mergeActiveDiff('toRight'));
btnCopyLeft.addEventListener('click', () => mergeActiveDiff('toLeft'));

// Double-clicking a diff's tick on the overview strip focuses it. The strip
// is a thin proportional ruler, so "nearest" (not an exact line-range hit)
// is the right match here. Single-click intentionally has no such handler
// -- see wireStripScrub below for what single-click/drag does instead.
function wireStripDoubleClick(el, view) {
  el.addEventListener('dblclick', (e) => {
    const rect = el.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / rect.height;
    const targetLine = Math.max(1, Math.round(ratio * view.state.doc.lines));
    const idx = nav.nearestIndexByLine(targetLine);
    if (idx >= 0) nav.goTo(idx);
  });
}
wireStripDoubleClick(stripEl, leftView);

// Click-or-drag-to-scroll: the overview column is the primary scrollbar now
// (the editors' own native scrollbars are visually hidden -- see
// styles.css), so treat it like one -- a mousedown jumps both panes'
// scrollTop proportionally to that Y position, and dragging continues to
// track the pointer. Skipped on the second mousedown of a double-click
// (detail > 1) so focusing a diff there doesn't also yank the scroll
// position out from under it.
function wireStripScrub(el, viewA, viewB) {
  let dragging = false;
  function scrollToRatio(ratio) {
    const clamped = Math.max(0, Math.min(1, ratio));
    for (const view of [viewA, viewB]) {
      const maxScroll = Math.max(0, view.contentHeight - view.scrollDOM.clientHeight);
      view.scrollDOM.scrollTop = clamped * maxScroll;
    }
  }
  function ratioFromEvent(e) {
    const rect = el.getBoundingClientRect();
    return (e.clientY - rect.top) / rect.height;
  }
  el.addEventListener('mousedown', (e) => {
    if (e.detail > 1) return;
    dragging = true;
    scrollToRatio(ratioFromEvent(e));
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    scrollToRatio(ratioFromEvent(e));
  });
  window.addEventListener('mouseup', () => {
    dragging = false;
  });
}
wireStripScrub(stripEl, leftView, rightView);

// Keep the shared strip's translucent viewport rectangle live as either
// pane scrolls or is resized (a full renderOverviewStrip() re-render isn't
// needed for this -- just the one element's position/size). Both panes'
// scroll events feed the same strip so it stays accurate even if the two
// panes ever diverge (sync scroll off, or a direct wheel-scroll in one).
function wireViewportIndicator(view) {
  const update = () => updateViewportRect(stripEl, view, currentTotalLines);
  view.scrollDOM.addEventListener('scroll', update);
  new ResizeObserver(update).observe(view.scrollDOM);
}
wireViewportIndicator(leftView);
wireViewportIndicator(rightView);

// --- toggles ---------------------------------------------------------------

function bindToggle(id, key) {
  const el = document.getElementById(id);
  el.checked = settings[key];
  el.addEventListener('change', () => {
    settings[key] = el.checked;
    saveSettings(settings);
  });
  return el;
}

bindToggle('chk-ignore-order', 'ignoreArrayOrder');
bindToggle('chk-show-moved', 'showMoved');
const syncScrollChk = bindToggle('chk-sync-scroll', 'syncScroll');

function wireSyncScroll(viewA, viewB) {
  let syncing = false;
  function link(view, other) {
    view.scrollDOM.addEventListener('scroll', () => {
      if (!syncScrollChk.checked || syncing) return;
      syncing = true;
      other.scrollDOM.scrollTop = view.scrollDOM.scrollTop;
      syncing = false;
    });
  }
  link(viewA, viewB);
  link(viewB, viewA);
}
wireSyncScroll(leftView, rightView);

// --- settings panel (ignore list) ------------------------------------------

const settingsPanel = document.getElementById('settings-panel');
const ignoreListContainer = document.getElementById('ignore-list-container');

function renderIgnorePanel() {
  renderIgnoreList(ignoreListContainer, settings.ignoreKeys, (nextKeys) => {
    settings.ignoreKeys = nextKeys;
    saveSettings(settings);
    renderIgnorePanel();
  });
}
renderIgnorePanel();

document.getElementById('btn-settings').addEventListener('click', () => {
  settingsPanel.hidden = !settingsPanel.hidden;
  if (!settingsPanel.hidden) {
    // The toolbar can wrap to multiple lines depending on window width, so
    // anchor below its actual rendered height rather than a fixed offset.
    const toolbarBottom = document.getElementById('toolbar').getBoundingClientRect().bottom;
    settingsPanel.style.top = `${toolbarBottom + 8}px`;
  }
});
document.getElementById('btn-settings-close').addEventListener('click', () => {
  settingsPanel.hidden = true;
});

// --- open file / drag & drop -------------------------------------------------

function wireFileOpen(buttonId, inputId, view) {
  const button = document.getElementById(buttonId);
  const input = document.getElementById(inputId);
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      suppressStale = true;
      setEditorText(view, reader.result);
      suppressStale = false;
      markStaleForced();
    };
    reader.readAsText(file);
    input.value = '';
  });
}

// Loading a file should show the "Compare to refresh" state even though the
// programmatic setEditorText call above is wrapped in suppressStale (which
// exists to protect the reformat-on-Compare step, not file loads).
function markStaleForced() {
  suppressStale = false;
  stale = false; // force markStale() past its own already-stale guard
  markStale();
}

wireFileOpen('btn-open-left', 'file-input-left', leftView);
wireFileOpen('btn-open-right', 'file-input-right', rightView);

function wireDragDrop(container, view) {
  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    container.classList.add('jd-dragover');
  });
  container.addEventListener('dragleave', () => container.classList.remove('jd-dragover'));
  container.addEventListener('drop', (e) => {
    e.preventDefault();
    container.classList.remove('jd-dragover');
    const file = e.dataTransfer.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setEditorText(view, reader.result);
      markStaleForced();
    };
    reader.readAsText(file);
  });
}
wireDragDrop(document.getElementById('editor-left').closest('.jd-pane-body'), leftView);
wireDragDrop(document.getElementById('editor-right').closest('.jd-pane-body'), rightView);

setCounter('No comparison yet');
btnCopyRight.disabled = true;
btnCopyLeft.disabled = true;
btnPrev.disabled = true;
btnNext.disabled = true;
