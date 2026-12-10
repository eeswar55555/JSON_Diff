import { EditorView } from '@codemirror/view';
import { createEditor, setEditorText, getEditorText, mirrorFolds } from './editor-setup.js';
import { parseJSON } from './parser.js';
import { printSolo } from './printer.js';
import { alignTrees } from './diff-engine.js';
import { applyMerge } from './merge.js';
import { applyDiffLines, clearDiffLines, setActiveLine } from './diff-decorations.js';
import { createDiffNav } from './diff-nav.js';
import { createOverviewRuler } from './overview-strip.js';
import { loadSettings, saveSettings, getActiveIgnoreKeys } from './settings-store.js';
import { renderIgnoreList } from './ignore-list.js';
import { formatPath, formatBytes } from './json-path.js';

const $ = (id) => document.getElementById(id);

const settings = loadSettings();
const nav = createDiffNav();

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let stale = false; // panes edited since the last comparison
let suppressStale = false; // set while the app itself rewrites pane text
let compared = false; // a comparison result is on screen

// The parsed trees behind the panes, kept so a merge can mutate the exact
// node a diff record points at and an option change can re-run alignment
// without re-parsing.
let currentLeftTree = null;
let currentRightTree = null;
let currentLineEntries = [];
let currentRecords = [];
let lastFocusedSide = 'left';

const panes = {
  left: { name: null, size: null },
  right: { name: null, size: null },
};

// ---------------------------------------------------------------------------
// Editors and ruler
// ---------------------------------------------------------------------------

function editorCallbacks(side) {
  return {
    onDocChanged: () => {
      // A user edit means the loaded file's size no longer describes the pane.
      if (!suppressStale) panes[side].size = null;
      markStale();
      updatePaneChrome(side);
    },
    onAltWheel: goToDiff,
    onCopyRight: () => mergeActiveDiff('toRight'),
    onCopyLeft: () => mergeActiveDiff('toLeft'),
    onDoubleClickLine: focusDiffAtLine,
    onFold: (effects, sourceDoc) => mirrorFolds(side === 'left' ? rightView : leftView, effects, sourceDoc),
    onFocus: () => {
      lastFocusedSide = side;
    },
  };
}

const leftView = createEditor($('editor-left'), editorCallbacks('left'));
const rightView = createEditor($('editor-right'), editorCallbacks('right'));
const views = { left: leftView, right: rightView };

const ruler = createOverviewRuler($('strip-center'), {
  views: [leftView, rightView],
  onPickLine: (line) => {
    const idx = nav.nearestIndexByLine(line);
    if (idx >= 0) nav.goTo(idx);
  },
});

const counterEl = $('counter');
const btnCompare = $('btn-compare');
const btnCopyRight = $('btn-copy-right');
const btnCopyLeft = $('btn-copy-left');
const btnPrev = $('btn-prev');
const btnNext = $('btn-next');
const pathEl = $('active-path');
const summaryEl = $('summary');

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const THEME_ICON = { system: 'i-auto', light: 'i-sun', dark: 'i-moon' };
const THEME_NEXT = { system: 'light', light: 'dark', dark: 'system' };

function applyTheme() {
  const resolved = settings.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : settings.theme;
  document.documentElement.dataset.theme = resolved;
  const btn = $('btn-theme');
  const label = `Theme: ${settings.theme}. Click to switch to ${THEME_NEXT[settings.theme]}.`;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.querySelector('use').setAttribute('href', `#${THEME_ICON[settings.theme]}`);
  ruler.themeChanged();
}
darkQuery.addEventListener('change', () => settings.theme === 'system' && applyTheme());
$('btn-theme').addEventListener('click', () => {
  settings.theme = THEME_NEXT[settings.theme];
  saveSettings(settings);
  applyTheme();
});
applyTheme();

// ---------------------------------------------------------------------------
// Status: counter, summary, path, pane headers
// ---------------------------------------------------------------------------

function setCounter(text, state = '') {
  counterEl.textContent = text;
  counterEl.dataset.state = state;
  counterEl.title = text;
}

const KIND_ORDER = [
  ['modified', 'changed'],
  ['added', 'added'],
  ['removed', 'removed'],
  ['type-changed', 'type changed'],
];

function renderSummary() {
  summaryEl.replaceChildren();
  if (!compared || stale) return;
  if (currentRecords.length === 0) {
    const ok = document.createElement('span');
    ok.className = 'stat-ok';
    ok.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-check"/></svg>';
    ok.append('Identical after ignoring the selected fields');
    summaryEl.appendChild(ok);
    return;
  }
  const counts = {};
  for (const r of currentRecords) counts[r.kind] = (counts[r.kind] || 0) + 1;
  for (const [kind, label] of KIND_ORDER) {
    if (!counts[kind]) continue;
    const s = document.createElement('span');
    s.className = 'stat';
    s.dataset.kind = kind;
    s.textContent = `${counts[kind]} ${label}`;
    summaryEl.appendChild(s);
  }
}

function renderStatusMode() {
  const el = $('status-mode');
  el.replaceChildren();
  const order = document.createElement('span');
  order.textContent = settings.ignoreArrayOrder ? 'Array order ignored' : 'Array order compared';
  const ign = document.createElement('span');
  const activeKeys = getActiveIgnoreKeys(settings.ignoreFields);
  const active = activeKeys.length;
  const total = settings.ignoreFields.length;
  if (total === 0) {
    ign.textContent = 'No fields ignored';
  } else if (active === total) {
    ign.textContent = `${active} field${active === 1 ? '' : 's'} ignored`;
  } else {
    ign.textContent = `${active} of ${total} field${total === 1 ? '' : 's'} ignored`;
  }
  ign.title = activeKeys.length ? activeKeys.join(', ') : 'No active ignored fields';
  el.append(order, ign);
  $('ignore-count').textContent = active === total ? String(active) : `${active}/${total}`;
}

function updatePaneChrome(side) {
  const view = views[side];
  const empty = view.state.doc.length === 0;
  $(`empty-${side}`).hidden = !empty;
  const nameEl = $(`name-${side}`);
  const p = panes[side];
  nameEl.textContent = p.name || 'Untitled';
  nameEl.title = p.name || '';
  nameEl.classList.toggle('is-untitled', !p.name);
  const lines = view.state.doc.lines;
  $(`meta-${side}`).textContent = empty
    ? ''
    : `${lines.toLocaleString()} line${lines === 1 ? '' : 's'}${p.size != null ? `, ${formatBytes(p.size)}` : ''}`;
}

function showPaneError(side, err) {
  const el = $(`error-${side}`);
  el.hidden = false;
  el.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-alert"/></svg>';
  el.append(`Invalid JSON: ${err.message}`);
  el.title = `${err.message}. Click to jump to the error.`;
  el.onclick = () => jumpToError(side, err);
}

function clearPaneError(side) {
  const el = $(`error-${side}`);
  el.hidden = true;
  el.onclick = null;
}

function jumpToError(side, err) {
  const view = views[side];
  const pos = Math.max(0, Math.min(view.state.doc.length, err.pos ?? 0));
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  view.focus();
}

// ---------------------------------------------------------------------------
// Stale handling
// ---------------------------------------------------------------------------

function markStale() {
  if (suppressStale || stale) return;
  stale = true;
  clearDiffLines(leftView);
  clearDiffLines(rightView);
  currentLineEntries = [];
  ruler.setEntries([]);
  ruler.setActive(null);
  nav.setEntries([]);
  renderSummary();
}

function markStaleForced() {
  suppressStale = false;
  stale = false; // force markStale() past its own already-stale guard
  markStale();
}

function setPaneText(side, text) {
  suppressStale = true;
  setEditorText(views[side], text);
  suppressStale = false;
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

nav.onChange((entry, index, total) => {
  const hasActive = Boolean(entry);
  btnCopyRight.disabled = !hasActive;
  btnCopyLeft.disabled = !hasActive;
  btnPrev.disabled = total === 0;
  btnNext.disabled = total === 0;

  if (!entry) {
    setActiveLine(leftView, null);
    setActiveLine(rightView, null);
    ruler.setActive(null);
    pathEl.hidden = true;
    if (!compared) setCounter('No comparison yet');
    else if (stale) setCounter('Edited: compare again', 'stale');
    else if (total === 0) setCounter('No differences', 'clean');
    return;
  }
  setActiveLine(leftView, entry.line, entry.endLine);
  setActiveLine(rightView, entry.line, entry.endLine);
  scrollToLine(leftView, entry.line);
  scrollToLine(rightView, entry.line);
  ruler.setActive(entry.line, entry.endLine);
  setCounter(`${index + 1} of ${total}`);

  const path = formatPath(entry.leftPath ?? entry.rightPath);
  pathEl.hidden = !path;
  pathEl.textContent = path;
  pathEl.dataset.path = path;
});

function scrollToLine(view, line) {
  if (!line) return;
  const clamped = Math.min(line, view.state.doc.lines);
  const pos = view.state.doc.line(clamped).from;
  view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
}

// Relative steps continue from what the user is looking at: the active diff
// is first resynced to the one nearest the centre of the focused pane, then
// stepped. Toolbar buttons skip the resync (clicking them blurs the editors,
// so "the focused pane's viewport" would be stale).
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

function focusDiffAtLine(line) {
  const idx = nav.indexContainingLine(line);
  if (idx >= 0) nav.goTo(idx);
}

// ---------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------

const KIND_CLASS = {
  added: 'jd-line-added',
  removed: 'jd-line-removed',
  modified: 'jd-line-modified',
  'type-changed': 'jd-line-type',
};

// Align + render + decorate. Used by a fresh Compare (trees parsed from the
// panes), after a merge (mutated trees), and when an option changes (same
// trees, new settings). `keepLine` keeps the selection near where it was.
function runAlign(leftTree, rightTree, { keepLine = null } = {}) {
  currentLeftTree = leftTree;
  currentRightTree = rightTree;

  const ignoreSet = new Set(getActiveIgnoreKeys(settings.ignoreFields));
  const { leftText, rightText, rowKinds, rowMoved, records } = alignTrees(leftTree, rightTree, {
    ignoreSet,
    orderSensitive: !settings.ignoreArrayOrder,
  });

  setPaneText('left', leftText);
  setPaneText('right', rightText);

  // Both panes are row-aligned by construction, so one entry list drives
  // both editors' decorations and the ruler.
  const lineEntries = [];
  rowKinds.forEach((kind, row) => {
    if (kind) lineEntries.push({ line: row + 1, cls: KIND_CLASS[kind] });
    else if (settings.showMoved && rowMoved[row]) lineEntries.push({ line: row + 1, cls: 'jd-line-moved' });
  });
  currentLineEntries = lineEntries;
  currentRecords = records;

  applyDiffLines(leftView, lineEntries);
  applyDiffLines(rightView, lineEntries);
  ruler.setEntries(lineEntries);

  stale = false;
  compared = true;
  clearPaneError('left');
  clearPaneError('right');
  updatePaneChrome('left');
  updatePaneChrome('right');
  renderSummary();
  nav.setEntries(records.map((r) => ({ ...r, line: r.row + 1, endLine: r.endRow + 1 })));
  if (keepLine != null && nav.length) {
    const idx = nav.nearestIndexByLine(keepLine);
    if (idx > 0) nav.goTo(idx);
  }
  ruler.refresh();
}

function parseSide(side) {
  const text = getEditorText(views[side]);
  if (text.trim() === '') {
    const err = new Error(`${side === 'left' ? 'Left' : 'Right'} pane is empty`);
    err.pos = 0;
    err.empty = true;
    throw err;
  }
  return parseJSON(text);
}

let comparing = false;

async function compare() {
  if (comparing) return;
  let leftTree = null;
  let rightTree = null;
  const failures = [];
  for (const side of ['left', 'right']) {
    try {
      const tree = parseSide(side);
      if (side === 'left') leftTree = tree;
      else rightTree = tree;
      clearPaneError(side);
    } catch (err) {
      failures.push([side, err]);
      if (!err.empty) showPaneError(side, err);
      else clearPaneError(side);
    }
  }
  if (failures.length) {
    const [side, err] = failures[0];
    if (err.empty) {
      setCounter(failures.length === 2 ? 'Both panes are empty' : err.message, 'error');
    } else {
      setCounter(`${side === 'left' ? 'Left' : 'Right'} JSON is invalid`, 'error');
      jumpToError(side, err);
    }
    return;
  }

  // Large inputs: show the busy state and let it paint before the
  // synchronous work starts.
  const big = leftView.state.doc.length + rightView.state.doc.length > 400000;
  comparing = true;
  btnCompare.setAttribute('aria-busy', 'true');
  btnCompare.querySelector('.btn-label').textContent = 'Comparing';
  if (big) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  try {
    runAlign(leftTree, rightTree);
  } catch (err) {
    console.error(err);
    setCounter('Comparison failed', 'error');
    toast(`Comparison failed: ${err.message}`);
  } finally {
    comparing = false;
    btnCompare.removeAttribute('aria-busy');
    btnCompare.querySelector('.btn-label').textContent = 'Compare';
  }
}

// Re-run with the current trees after an option changes, but only when the
// result on screen is current (otherwise the user's edits would be lost).
function rerunIfLive() {
  renderStatusMode();
  if (!compared || stale || !currentLeftTree) return;
  const keepLine = nav.current()?.line ?? null;
  runAlign(currentLeftTree, currentRightTree, { keepLine });
}

// ---------------------------------------------------------------------------
// Merge (Copy to right / Copy to left), active diff only
// ---------------------------------------------------------------------------

function mergeActiveDiff(direction) {
  const record = nav.current();
  if (!record || stale) return;
  const mergedLine = record.line;
  const { leftTree, rightTree } = applyMerge(currentLeftTree, currentRightTree, record, direction);
  runAlign(leftTree, rightTree);
  if (nav.length) {
    const idx = nav.nearestIndexByLine(mergedLine);
    if (idx >= 0) nav.goTo(idx);
  }
}

btnCompare.addEventListener('click', compare);
btnPrev.addEventListener('click', () => nav.step(-1));
btnNext.addEventListener('click', () => nav.step(1));
btnCopyRight.addEventListener('click', () => mergeActiveDiff('toRight'));
btnCopyLeft.addEventListener('click', () => mergeActiveDiff('toLeft'));

// ---------------------------------------------------------------------------
// Scrolling: ruler source + sync scroll (vertical and horizontal)
// ---------------------------------------------------------------------------

const syncScrollChk = bindToggle('chk-sync-scroll', 'syncScroll');

function wireScroll(view, other) {
  let echo = false;
  view.scrollDOM.addEventListener('scroll', () => {
    if (echo) {
      echo = false;
    } else {
      ruler.setSource(view);
    }
    if (syncScrollChk.checked) {
      const o = other.scrollDOM;
      if (o.scrollTop !== view.scrollDOM.scrollTop || o.scrollLeft !== view.scrollDOM.scrollLeft) {
        other._jdEcho?.();
        o.scrollTop = view.scrollDOM.scrollTop;
        o.scrollLeft = view.scrollDOM.scrollLeft;
      }
    }
    ruler.refresh();
  });
  view._jdEcho = () => {
    echo = true;
  };
  new ResizeObserver(() => ruler.refresh()).observe(view.scrollDOM);
}
wireScroll(leftView, rightView);
wireScroll(rightView, leftView);

// ---------------------------------------------------------------------------
// Toggles
// ---------------------------------------------------------------------------

function bindToggle(id, key, onChange) {
  const el = $(id);
  el.checked = settings[key];
  el.addEventListener('change', () => {
    settings[key] = el.checked;
    saveSettings(settings);
    onChange?.();
  });
  return el;
}

bindToggle('chk-ignore-order', 'ignoreArrayOrder', rerunIfLive);
bindToggle('chk-show-moved', 'showMoved', rerunIfLive);

// ---------------------------------------------------------------------------
// Ignored fields popover
// ---------------------------------------------------------------------------

const settingsPanel = $('settings-panel');
const ignoreListContainer = $('ignore-list-container');

function renderIgnorePanel(opts) {
  renderIgnoreList(
    ignoreListContainer,
    settings.ignoreFields,
    (nextFields, nextOpts) => {
      settings.ignoreFields = nextFields;
      saveSettings(settings);
      renderIgnorePanel(nextOpts);
      rerunIfLive();
    },
    opts,
  );
}
renderIgnorePanel();

settingsPanel.addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return;
  const r = $('btn-settings').getBoundingClientRect();
  const width = 340;
  settingsPanel.style.left = `${Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8))}px`;
  settingsPanel.style.top = `${r.bottom + 6}px`;
});
settingsPanel.addEventListener('toggle', (e) => {
  if (e.newState === 'open') ignoreListContainer.querySelector('input')?.focus();
});

// ---------------------------------------------------------------------------
// Pane actions: open, format, clear, swap
// ---------------------------------------------------------------------------

function openFilePicker(side) {
  $(`file-input-${side}`).click();
}

async function loadFile(side, file) {
  let text;
  try {
    text = await file.text();
  } catch (err) {
    toast(`Could not read ${file.name}: ${err.message}`);
    return;
  }
  loadText(side, file.name, file.size, text);
}

function loadText(side, name, size, text) {
  panes[side].name = name;
  panes[side].size = size;
  setPaneText(side, text.replace(/^﻿/, '')); // strip a UTF-8 BOM
  markStaleForced();
  compared = false;
  clearPaneError(side);
  updatePaneChrome(side);
  views[side].scrollDOM.scrollTop = 0;
  // Opening a file is an explicit action: compare straight away when the
  // other side already has content, as WinMerge does on open.
  const other = side === 'left' ? 'right' : 'left';
  if (views[other].state.doc.length > 0) compare();
  else setCounter('No comparison yet');
}

for (const side of ['left', 'right']) {
  const input = $(`file-input-${side}`);
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (file) loadFile(side, file);
  });
}

function formatPane(side) {
  try {
    const tree = parseSide(side);
    setPaneText(side, printSolo(tree).join('\n'));
    markStaleForced();
    clearPaneError(side);
    updatePaneChrome(side);
  } catch (err) {
    if (!err.empty) {
      showPaneError(side, err);
      jumpToError(side, err);
    }
  }
}

function clearPane(side) {
  setPaneText(side, '');
  panes[side].name = null;
  panes[side].size = null;
  markStaleForced();
  compared = false;
  clearPaneError(side);
  updatePaneChrome(side);
  nav.setEntries([]);
  setCounter('No comparison yet');
  views[side].focus();
}

function swapPanes() {
  const leftText = getEditorText(leftView);
  const rightText = getEditorText(rightView);
  [panes.left, panes.right] = [panes.right, panes.left];
  if (compared && !stale && currentLeftTree) {
    runAlign(currentRightTree, currentLeftTree);
  } else {
    setPaneText('left', rightText);
    setPaneText('right', leftText);
    markStaleForced();
    updatePaneChrome('left');
    updatePaneChrome('right');
  }
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const side = btn.dataset.side;
  const action = btn.dataset.action;
  if (action === 'open') openFilePicker(side);
  else if (action === 'format') formatPane(side);
  else if (action === 'clear') clearPane(side);
});
$('btn-swap').addEventListener('click', swapPanes);

// ---------------------------------------------------------------------------
// Drag and drop: capture phase on the pane body, so the file replaces the
// pane instead of CodeMirror inserting it at the drop point.
// ---------------------------------------------------------------------------

function hasFiles(e) {
  return Array.from(e.dataTransfer?.types || []).includes('Files');
}

for (const body of document.querySelectorAll('.pane-body')) {
  const side = body.dataset.side;
  body.addEventListener(
    'dragover',
    (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      body.classList.add('is-dragover');
    },
    true,
  );
  body.addEventListener(
    'dragleave',
    (e) => {
      if (!body.contains(e.relatedTarget)) body.classList.remove('is-dragover');
    },
    true,
  );
  body.addEventListener(
    'drop',
    (e) => {
      body.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      e.preventDefault();
      e.stopPropagation();
      loadFile(side, file);
    },
    true,
  );
}
// A file dropped anywhere else must not navigate the window away (and lose
// both panes).
window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
window.addEventListener('drop', (e) => hasFiles(e) && e.preventDefault());

// ---------------------------------------------------------------------------
// Path copy, toast
// ---------------------------------------------------------------------------

let toastTimer = 0;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2200);
}

pathEl.addEventListener('click', async () => {
  const path = pathEl.dataset.path;
  if (!path) return;
  try {
    await navigator.clipboard.writeText(path);
    toast('Path copied');
  } catch {
    toast('Could not copy to the clipboard');
  }
});

// ---------------------------------------------------------------------------
// Global keyboard shortcuts
// ---------------------------------------------------------------------------

window.addEventListener(
  'keydown',
  (e) => {
    // F5 is Compare (as Refresh in WinMerge). Without this, F5 reloads the
    // page and silently throws away both panes.
    if (e.key === 'F5' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      e.stopPropagation();
      compare();
      return;
    }
    if (e.key.toLowerCase() === 'o' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      openFilePicker(lastFocusedSide);
      return;
    }
    // Alt+Up/Down/Left/Right outside the editors (the editors bind their own).
    if (e.altKey && !e.ctrlKey && !e.target.closest?.('.cm-editor')) {
      const map = { ArrowDown: () => nav.step(1), ArrowUp: () => nav.step(-1), ArrowRight: () => mergeActiveDiff('toRight'), ArrowLeft: () => mergeActiveDiff('toLeft') };
      if (map[e.key]) {
        e.preventDefault();
        map[e.key]();
      }
    }
  },
  true,
);

// Alt+wheel over the ruler navigates too.
$('strip-center').addEventListener(
  'wheel',
  (e) => {
    if (!e.altKey || e.deltaY === 0) return;
    e.preventDefault();
    nav.step(e.deltaY > 0 ? 1 : -1);
  },
  { passive: false },
);

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

setCounter('No comparison yet');
btnCopyRight.disabled = true;
btnCopyLeft.disabled = true;
btnPrev.disabled = true;
btnNext.disabled = true;
renderStatusMode();
updatePaneChrome('left');
updatePaneChrome('right');
leftView.focus();

// Files passed in by "JSON Diff.exe a.json [b.json]" (right-click > Open with
// JSON Diff). A file:// page cannot read local paths itself, so the launcher
// writes the contents into a small script and passes its URL as ?open=...
// (see launcher/JsonDiff.cs). One file fills the left pane; two compare.
function loadHandoff() {
  const src = new URLSearchParams(location.search).get('open');
  if (!src) return;
  history.replaceState(null, '', location.pathname); // a later reload starts empty
  const script = document.createElement('script');
  script.src = src;
  script.onload = () => {
    const files = window.__jsonDiffOpen || [];
    delete window.__jsonDiffOpen;
    files.slice(0, 2).forEach((f, i) => loadText(i === 0 ? 'left' : 'right', f.name, f.size, f.text));
    script.remove();
  };
  script.onerror = () => toast('Could not open the selected file. Try opening it again.');
  document.head.appendChild(script);
}
loadHandoff();

// Test hook for the browser smoke test (scripts/smoke.mjs). Harmless: it
// only exposes what the page already holds.
window.__jsonDiff = { leftView, rightView, compare, nav, settings };
