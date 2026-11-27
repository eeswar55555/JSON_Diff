// CodeMirror 6 editor factory: JSON highlighting, the diff decorations, and
// the app's keyboard/mouse bindings.
//
// Key bindings: basicSetup's defaultKeymap already binds Alt-ArrowUp/Down
// (move line) and Alt-ArrowLeft/Right (cursor by syntax). Those fire first
// unless ours are wrapped in Prec.highest, which is CM6's documented way to
// let an app binding win over a built-in editing command.
//
// Folding: the two panes are row-aligned, so folding a block in one pane
// must fold the same rows in the other, or every row below the fold would be
// misaligned. Fold/unfold effects are reported through onFold so main.js can
// mirror them; mirrored transactions carry the `mirrored` annotation so they
// are not echoed back.
//
// Drag and drop: CM6's own drop handler reads a dropped file and INSERTS its
// text at the drop point. main.js replaces the whole pane on drop instead,
// so the built-in handler is disabled here (returning true from a
// domEventHandlers entry stops CM6's default), otherwise both ran and the
// file's text could land in the pane twice.

import { EditorView, keymap } from '@codemirror/view';
import { EditorState, Prec, Annotation } from '@codemirror/state';
import { basicSetup } from 'codemirror';
import { json } from '@codemirror/lang-json';
import { HighlightStyle, syntaxHighlighting, foldEffect, unfoldEffect } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { createDiffField } from './diff-decorations.js';

export const mirrored = Annotation.define();

const WHEEL_NAV_DEBOUNCE_MS = 150;
let lastWheelNav = 0;

const appTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--ink)',
    backgroundColor: 'var(--surface)',
    fontSize: '12.5px',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-code)',
    lineHeight: '1.6',
  },
  '.cm-content': { caretColor: 'var(--ink)', padding: '6px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ink)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-gutters': {
    backgroundColor: 'var(--surface)',
    color: 'var(--ink-3)',
    border: 'none',
    borderRight: '1px solid var(--line)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 12px', minWidth: '44px' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '&.cm-focused .cm-activeLine': { boxShadow: 'inset 0 0 0 1px var(--line)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ink)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    { backgroundColor: 'var(--accent-soft) !important' },
  '.cm-selectionMatch': { backgroundColor: 'var(--accent-soft)' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'transparent',
    outline: '1px solid var(--line-strong)',
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--surface-3)',
    border: '1px solid var(--line)',
    color: 'var(--ink-2)',
    padding: '0 6px',
    borderRadius: '3px',
  },
  '.cm-foldGutter .cm-gutterElement': { color: 'var(--ink-3)', cursor: 'pointer' },
  '.cm-panels': { backgroundColor: 'var(--surface-2)', color: 'var(--ink)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
  '.cm-search input, .cm-search button, .cm-textfield': {
    fontFamily: 'var(--font-ui)',
    fontSize: '12px',
  },
  '.cm-textfield': {
    backgroundColor: 'var(--surface)',
    color: 'var(--ink)',
    border: '1px solid var(--line-strong)',
    borderRadius: '4px',
  },
  '.cm-button': {
    backgroundImage: 'none',
    backgroundColor: 'var(--surface)',
    color: 'var(--ink)',
    border: '1px solid var(--line)',
    borderRadius: '4px',
  },
  '.cm-searchMatch': { backgroundColor: 'var(--chg-mark)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--accent-soft)', outline: '1px solid var(--accent)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--line)',
    color: 'var(--ink)',
  },
});

const jsonHighlight = HighlightStyle.define([
  { tag: t.propertyName, color: 'var(--syn-key)' },
  { tag: t.string, color: 'var(--syn-string)' },
  { tag: t.number, color: 'var(--syn-number)' },
  { tag: [t.bool, t.null], color: 'var(--syn-literal)' },
  { tag: [t.separator, t.brace, t.squareBracket, t.punctuation], color: 'var(--syn-punct)' },
  { tag: t.invalid, color: 'var(--del)' },
]);

export function createEditor(
  parent,
  { onDocChanged, onAltWheel, onCopyRight, onCopyLeft, onDoubleClickLine, onFold, onFocus } = {},
) {
  const diffField = createDiffField();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: '',
      extensions: [
        basicSetup,
        json(),
        appTheme,
        syntaxHighlighting(jsonHighlight),
        diffField.extension,
        Prec.highest(
          keymap.of([
            { key: 'Alt-ArrowDown', run: () => (onAltWheel?.(1), true) },
            { key: 'Alt-ArrowUp', run: () => (onAltWheel?.(-1), true) },
            { key: 'Alt-ArrowRight', run: () => (onCopyRight?.(), true) },
            { key: 'Alt-ArrowLeft', run: () => (onCopyLeft?.(), true) },
          ]),
        ),
        EditorView.domEventHandlers({
          wheel(event) {
            if (!event.altKey || event.deltaY === 0) return false;
            event.preventDefault();
            const now = Date.now();
            if (now - lastWheelNav < WHEEL_NAV_DEBOUNCE_MS) return true;
            lastWheelNav = now;
            onAltWheel?.(event.deltaY > 0 ? 1 : -1);
            return true;
          },
          // Double-click a diff block to select it. Single-click is
          // deliberately left alone.
          dblclick(event, v) {
            const pos = v.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos == null) return false;
            onDoubleClickLine?.(v.state.doc.lineAt(pos).number);
            return false; // CM6's own select-word still happens
          },
          // Files are handled by main.js (replace the pane); see the header.
          drop(event) {
            return Boolean(event.dataTransfer?.files?.length);
          },
          focus() {
            onFocus?.();
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onDocChanged?.(update);
          for (const tr of update.transactions) {
            if (tr.annotation(mirrored)) continue;
            const folds = tr.effects.filter((e) => e.is(foldEffect) || e.is(unfoldEffect));
            if (folds.length) onFold?.(folds, update.startState.doc);
          }
        }),
      ],
    }),
  });
  return view;
}

// Mirror fold/unfold effects from one pane into the other. Both panes have
// the same number of rows, but different characters per row, so a fold
// range is carried over by line number: it starts at the end of its first
// line and ends at the same column (clamped) of its last line.
export function mirrorFolds(targetView, effects, sourceDoc) {
  const doc = targetView.state.doc;
  if (doc.lines !== sourceDoc.lines) return;
  const mapped = [];
  for (const e of effects) {
    const fromLine = sourceDoc.lineAt(e.value.from);
    const toLine = sourceDoc.lineAt(e.value.to);
    if (toLine.number <= fromLine.number) continue;
    const tFrom = doc.line(fromLine.number);
    const tTo = doc.line(toLine.number);
    const from = tFrom.to;
    const to = Math.min(tTo.to, tTo.from + (e.value.to - toLine.from));
    if (to <= from) continue;
    mapped.push((e.is(foldEffect) ? foldEffect : unfoldEffect).of({ from, to }));
  }
  if (mapped.length) targetView.dispatch({ effects: mapped, annotations: mirrored.of(true) });
}

export function setEditorText(view, text) {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

export function getEditorText(view) {
  return view.state.doc.toString();
}
