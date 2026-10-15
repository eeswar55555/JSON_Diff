// CodeMirror 6 decorations for diff highlighting.
//
// Two concerns, kept in separate StateFields so neither disturbs the other:
//  - diffLinesField: the added/removed/modified/type-changed/moved base
//    coloring for every row.
//  - activeLineField + activeArrowGutter: the active/focused diff's
//    treatment. This is deliberately NOT "outline every line" (that reads as
//    repeated horizontal stripes across a multi-line block, which fights
//    JSON readability instead of drawing the eye to one thing). Instead each
//    row in the active range gets a slightly stronger tint (composed with
//    its own kind color via a compound selector, e.g.
//    `.jd-line-modified.jd-active-tint`) and a continuous 3px accent border
//    down the left/right edges; only the block's FIRST row gets a top
//    border+radius and only its LAST row gets a bottom border+radius, which
//    is what makes a multi-row block read as one rounded "selected card"
//    rather than a stack of separately-outlined lines. A small gutter arrow
//    at the block's first line points into the content as a low-noise "you
//    are here" cue instead of a heavier badge.

import { StateField, StateEffect, RangeSet } from '@codemirror/state';
import { Decoration, EditorView, gutter, GutterMarker } from '@codemirror/view';

const setDiffLinesEffect = StateEffect.define();
const setActiveLineEffect = StateEffect.define();

const diffTheme = EditorView.baseTheme({
  '.jd-line-added': { backgroundColor: 'rgba(46, 160, 67, 0.20)' },
  '.jd-line-removed': { backgroundColor: 'rgba(248, 81, 73, 0.20)' },
  '.jd-line-modified': { backgroundColor: 'rgba(210, 153, 34, 0.20)' },
  '.jd-line-type': { backgroundColor: 'rgba(230, 130, 20, 0.30)' },
  '.jd-line-moved': { backgroundColor: 'rgba(56, 139, 253, 0.14)' },

  // Active diff: background tint, boosted per-kind via compound selectors
  // (higher specificity always wins over the plain kind rules above,
  // regardless of stylesheet order) so it reads as "the same diff, more
  // emphasized" rather than a different, disconnected color.
  '.jd-active-tint': { backgroundColor: 'rgba(31, 111, 235, 0.10)' },
  '.jd-line-added.jd-active-tint': { backgroundColor: 'rgba(46, 160, 67, 0.34)' },
  '.jd-line-removed.jd-active-tint': { backgroundColor: 'rgba(248, 81, 73, 0.34)' },
  '.jd-line-modified.jd-active-tint': { backgroundColor: 'rgba(210, 153, 34, 0.34)' },
  '.jd-line-type.jd-active-tint': { backgroundColor: 'rgba(230, 130, 20, 0.44)' },

  // Card shape: continuous side borders on every row, top/bottom borders +
  // rounding only at the block's actual top/bottom edge. Exactly one of
  // these four applies per active row (computed in buildActiveDecorations).
  '.jd-active-single, .jd-active-start, .jd-active-middle, .jd-active-end': {
    borderLeft: '3px solid #1f6feb',
    borderRight: '3px solid #1f6feb',
    boxShadow: '-3px 0 8px rgba(31, 111, 235, 0.25), 3px 0 8px rgba(31, 111, 235, 0.25)',
  },
  '.jd-active-single, .jd-active-start': {
    borderTop: '3px solid #1f6feb',
    borderTopLeftRadius: '6px',
    borderTopRightRadius: '6px',
  },
  '.jd-active-single, .jd-active-end': {
    borderBottom: '3px solid #1f6feb',
    borderBottomLeftRadius: '6px',
    borderBottomRightRadius: '6px',
  },

  '.jd-active-arrow-gutter': { width: '14px' },
  '.jd-active-arrow-marker': {
    color: '#1f6feb',
    fontSize: '10px',
    lineHeight: 'inherit',
    textAlign: 'center',
  },
});

function buildLineDecorations(doc, entries) {
  const ranges = [];
  for (const { line, cls } of entries) {
    if (line < 1 || line > doc.lines) continue;
    const from = doc.line(line).from;
    ranges.push(Decoration.line({ class: cls }).range(from));
  }
  ranges.sort((a, b) => a.from - b.from);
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
  const startLine = Math.max(1, range.startLine);
  const endLine = Math.min(doc.lines, range.endLine);
  const ranges = [];
  for (let line = startLine; line <= endLine; line++) {
    const isStart = line === startLine;
    const isEnd = line === endLine;
    const shapeCls = isStart && isEnd ? 'jd-active-single' : isStart ? 'jd-active-start' : isEnd ? 'jd-active-end' : 'jd-active-middle';
    ranges.push(Decoration.line({ class: `jd-active-tint ${shapeCls}` }).range(doc.line(line).from));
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
    el.className = 'jd-active-arrow-marker';
    el.textContent = '▶'; // ▶, pointing into the content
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
      gutter({ class: 'jd-active-arrow-gutter', markers: (view) => view.state.field(arrows) }),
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
  view.dispatch({ effects: setActiveLineEffect.of(startLine == null ? null : { startLine, endLine: endLine ?? startLine }) });
}
