// CodeMirror 6 editor factory: JSON syntax highlighting via basicSetup + the
// json() language, plus the diff decoration extensions, plus Alt+wheel /
// Alt+Up / Alt+Down diff navigation and Alt+Left / Alt+Right copy-to-side
// wired directly into the view so the listener's lifecycle is tied to the
// editor instance.
//
// basicSetup's own defaultKeymap already binds Alt-ArrowUp/Down to
// moveLineUp/moveLineDown and Alt-ArrowLeft/Right to cursorSyntaxLeft/Right.
// Those only decline (returning false, letting a later-precedence binding
// run) when there's nowhere to move -- otherwise they fire FIRST and either
// silently reorders a line or moves the cursor instead of triggering ours,
// depending on where the cursor happens to be. Wrapping our keymap in
// Prec.highest makes it checked before basicSetup's regardless of cursor
// position, which is the only reliable fix (this is CM6's documented escape
// hatch for exactly this "app keybinding vs. built-in editing command"
// conflict).

import { EditorView, keymap } from '@codemirror/view';
import { EditorState, Prec } from '@codemirror/state';
import { basicSetup } from 'codemirror';
import { json } from '@codemirror/lang-json';
import { createDiffField } from './diff-decorations.js';

const WHEEL_NAV_DEBOUNCE_MS = 150;
let lastWheelNav = 0;

export function createEditor(parent, { onDocChanged, onAltWheel, onCopyRight, onCopyLeft, onDoubleClickLine } = {}) {
  const diffField = createDiffField();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: '',
      extensions: [
        basicSetup,
        json(),
        diffField.extension,
        Prec.highest(
          keymap.of([
            {
              key: 'Alt-ArrowDown',
              run: () => {
                onAltWheel?.(1);
                return true;
              },
            },
            {
              key: 'Alt-ArrowUp',
              run: () => {
                onAltWheel?.(-1);
                return true;
              },
            },
            {
              key: 'Alt-ArrowRight',
              run: () => {
                onCopyRight?.();
                return true;
              },
            },
            {
              key: 'Alt-ArrowLeft',
              run: () => {
                onCopyLeft?.();
                return true;
              },
            },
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
          // Double-click a diff block to make it the active/focused diff.
          // Single-click is intentionally left alone -- no handler for it.
          dblclick(event, view) {
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos == null) return false;
            onDoubleClickLine?.(view.state.doc.lineAt(pos).number);
            return false; // let CM6's own default (select word) still happen too
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onDocChanged?.();
        }),
      ],
    }),
  });
  return view;
}

export function setEditorText(view, text) {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

export function getEditorText(view) {
  return view.state.doc.toString();
}
