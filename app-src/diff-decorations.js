// CodeMirror 6 decorations for diff highlighting.
//
// Two StateFields, kept separate so neither disturbs the other:
//  - diffLinesField: per-row colouring (added / removed / modified /
//    type-changed / moved), plus a mark on the changed VALUE of a modified
//    row, so `"enabled": true` -> `false` highlights `true` and `false`,
//    not the whole line.
//  - activeLineField + arrow gutter: the selected difference.
//
// Filler rows: both panes are row-aligned, so where one side has content
// the other lacks, the other side gets blank padding rows. Those rows are
// drawn with a neutral hatch rather than the diff colour, which makes the
// missing content obvious ("nothing here"), as in classic diff tools.
//
// The selected-difference treatment uses inset box-shadows only. The old
// version used 3px borders, which widen the line box, so the text of the
// selected block shifted sideways and its rows grew taller than the matching
// rows in the other pane.
//
// All colours are CSS custom properties from styles.css, so dark mode is a
// token swap.

import { StateField, StateEffect, RangeSet } from '@codemirror/state';
import { Decoration, EditorView, gutter, GutterMarker } from '@codemirror/view';

const setDiffLinesEffect = StateEffect.define();
const setActiveLineEffect = StateEffect.define();

const FILLER_HATCH =
  'repeating-linear-gradient(135deg, var(--filler) 0 1px, transparent 1px 7px)';

const diffTheme = EditorView.baseTheme({
  '.jd-line-added': { backgroundColor: 'var(--add-bg)' },
  '.jd-line-removed': { backgroundColor: 'var(--del-bg)' },
  '.jd-line-modified': { backgroundColor: 'var(--chg-bg)' },
  '.jd-line-type': { backgroundColor: 'var(--typ-bg)' },
  '.jd-line-moved': {
    backgroundImage: 'linear-gradient(to right, var(--mov) 0 2px, transparent 2px)',
  },
  '.jd-line-filler': { backgroundImage: FILLER_HATCH, backgroundColor: 'transparent' },

  '.jd-value-mark': {
    backgroundColor: 'var(--chg-mark)',
    borderRadius: '2px',
    padding: '1px 0',
  },

  // Selected difference: stronger tint of its own kind, plus an accent bar.
  '.jd-active': { boxShadow: 'inset 3px 0 0 var(--accent)' },
  '.jd-active.jd-line-added': { backgroundColor: 'var(--add-bg-strong)' },
  '.jd-active.jd-line-removed': { backgroundColor: 'var(--del-bg-strong)' },
  '.jd-active.jd-line-modified': { backgroundColor: 'var(--chg-bg-strong)' },
  '.jd-active.jd-line-type': { backgroundColor: 'var(--typ-bg-strong)' },
  '.jd-active.jd-line-filler': { backgroundColor: 'var(--accent-soft)' },
  '.jd-active-first': { boxShadow: 'inset 3px 0 0 var(--accent), inset 0 1px 0 var(--accent)' },
  '.jd-active-last': { boxShadow: 'inset 3px 0 0 var(--accent), inset 0 -1px 0 var(--accent)' },
  '.jd-active-first.jd-active-last': {
    boxShadow: 'inset 3px 0 0 var(--accent), inset 0 1px 0 var(--accent), inset 0 -1px 0 var(--accent)',
  },

  '.jd-arrow-gutter': { width: '12px' },
  '.jd-arrow-marker': {
    color: 'var(--accent)',
    fontSize: '9px',
    lineHeight: 'inherit',
    textAlign: 'center',
  },
});

// Where the value starts on a printed row: after `"key": ` for an object
// entry, after the indentation for an array item. The trailing comma is not
// part of the value.
const KEY_PREFIX = /^\s*"(?:[^"\\]|\\.)*":\s/;

function valueRange(text) {
  const m = KEY_PREFIX.exec(text);
  let start = m ? m[0].length : text.length - text.trimStart().length;
  let end = text.length;
  if (text.endsWith(',')) end--;
  if (end <= start) return null;
  // Only scalar values get an inline mark; an opening brace is not a value.
  const first = text[start];
  if (first === '{' || first === '[') return null;
  return [start, end];
}

function buildLineDecorations(doc, entries) {
  const ranges = [];
  for (const { line, cls } of entries) {
    if (line < 1 || line > doc.lines) continue;
    const l = doc.line(line);
    const blank = l.length === 0 || l.text.trim() === '';
    // Blank padding rows on the side that lacks the content.
    const lineCls = blank && cls !== 'jd-line-moved' ? 'jd-line-filler' : cls;
    ranges.push(Decoration.line({ class: lineCls }).range(l.from));
    if (cls === 'jd-line-modified' && !blank) {
      const r = valueRange(l.text);
      if (r) ranges.push(Decoration.mark({ class: 'jd-value-mark' }).range(l.from + r[0], l.from + r[1]));
    }
  }
  return Decoration.set(ranges, true);
}

function diffLinesField() {
  return StateField.define({
    create() {
      return Decoration.none;
    },
    update(deco, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setDiffLinesEffect)) return buildLineDecorations(tr.state.doc, effect.value);
      }
      if (tr.docChanged) return Decoration.none;
      return deco;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

function buildActiveDecorations(doc, range) {
  if (!range) return Decoration.none;
  const startLine = Math.max(1, Math.min(doc.lines, range.startLine));
  const endLine = Math.max(startLine, Math.min(doc.lines, range.endLine));
  const ranges = [];
  for (let line = startLine; line <= endLine; line++) {
    let cls = 'jd-active';
    if (line === startLine) cls += ' jd-active-first';
    if (line === endLine) cls += ' jd-active-last';
    ranges.push(Decoration.line({ class: cls }).range(doc.line(line).from));
  }
  return Decoration.set(ranges, true);
}

function activeLineField() {
  return StateField.define({
    create() {
      return Decoration.none;
    },
    update(deco, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setActiveLineEffect)) return buildActiveDecorations(tr.state.doc, effect.value);
      }
      if (tr.docChanged) return Decoration.none;
      return deco;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

class ArrowMarker extends GutterMarker {
  toDOM() {
    const el = document.createElement('div');
    el.className = 'jd-arrow-marker';
    el.textContent = '▶';
    return el;
  }
}
const arrowMarker = new ArrowMarker();

function activeArrowField() {
  return StateField.define({
    create() {
      return RangeSet.empty;
    },
    update(markers, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setActiveLineEffect)) {
          const range = effect.value;
          if (!range) return RangeSet.empty;
          const line = Math.max(1, Math.min(tr.state.doc.lines, range.startLine));
          return RangeSet.of([arrowMarker.range(tr.state.doc.line(line).from)]);
        }
      }
      if (tr.docChanged) return RangeSet.empty;
      return markers;
    },
  });
}

export function createDiffField() {
  const arrows = activeArrowField();
  return {
    extension: [
      diffLinesField(),
      activeLineField(),
      arrows,
      gutter({ class: 'jd-arrow-gutter', markers: (view) => view.state.field(arrows) }),
      diffTheme,
    ],
  };
}

export function applyDiffLines(view, entries) {
  view.dispatch({ effects: setDiffLinesEffect.of(entries) });
}

export function clearDiffLines(view) {
  view.dispatch({ effects: [setDiffLinesEffect.of([]), setActiveLineEffect.of(null)] });
}

export function setActiveLine(view, startLine, endLine) {
  view.dispatch({
    effects: setActiveLineEffect.of(startLine == null ? null : { startLine, endLine: endLine ?? startLine }),
  });
}
