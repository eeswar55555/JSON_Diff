// Overview ruler: the column between the two panes. It is both a map of
// every difference and the scrollbar for both editors (their own vertical
// scrollbars are hidden in styles.css).
//
// Scrollbar behaviour matches what people expect from a native scrollbar:
//  - Press on the thumb and drag: the thumb stays under the pointer at
//    exactly the spot it was grabbed. No jump.
//  - Press anywhere else on the track: the thumb centres itself on the
//    pointer, and dragging continues from there.
//  - The mouse wheel over the ruler scrolls the panes.
// The thumb maps scrollTop in [0, scrollHeight - clientHeight] onto thumbTop
// in [0, trackHeight - thumbHeight], which is the inverse of what dragging
// writes back, so the thumb lands under the pointer whatever the zoom level,
// document length or minimum thumb size.
//
// Two fixes compared to the previous version:
//  - The canvas is sized with CSS (styles.css, `.ruler canvas`). Before, it
//    had no CSS size, so an absolutely-positioned canvas rendered at its
//    bitmap size (CSS px x devicePixelRatio). On 125%/150% Windows scaling
//    the whole drawing was stretched past the column and the thumb appeared
//    far below the pointer.
//  - There is no endless animation loop any more. The old pulsing glow
//    redrew the canvas 60 times a second for as long as a diff was selected.
//    Drawing now happens only when something changes, at most once per frame.

const MIN_THUMB = 28;
const KIND_LABEL = {
  'jd-line-added': 'Added on the right',
  'jd-line-removed': 'Removed from the left',
  'jd-line-modified': 'Changed value',
  'jd-line-type': 'Changed type',
  'jd-line-moved': 'Moved',
};
const KIND_TOKEN = {
  'jd-line-added': '--add',
  'jd-line-removed': '--del',
  'jd-line-modified': '--chg',
  'jd-line-type': '--typ',
  'jd-line-moved': '--mov',
};

export function createOverviewRuler(container, { views, onPickLine }) {
  const canvas = document.createElement('canvas');
  container.appendChild(canvas);
  const tip = document.createElement('div');
  tip.className = 'ruler-tip';
  tip.hidden = true;
  container.appendChild(tip);

  let runs = []; // [{ startLine, endLine, cls }]
  let active = null; // { startLine, endLine }
  let source = views[0]; // the pane whose scroll position the thumb shows
  let colors = null;
  let frame = 0;
  let hoverY = null;
  let drag = null; // { grab }
  let thumbHover = false;

  // ---- geometry -------------------------------------------------------------

  function metrics() {
    const scroller = source.scrollDOM;
    const trackH = container.clientHeight;
    const scrollH = Math.max(1, scroller.scrollHeight);
    const clientH = scroller.clientHeight;
    const maxScroll = Math.max(0, scrollH - clientH);
    const thumbH = maxScroll === 0 ? trackH : Math.min(trackH, Math.max(MIN_THUMB, (clientH / scrollH) * trackH));
    const travel = Math.max(0, trackH - thumbH);
    const thumbTop = maxScroll === 0 ? 0 : (scroller.scrollTop / maxScroll) * travel;
    return { trackH, scrollH, clientH, maxScroll, thumbH, travel, thumbTop };
  }

  // Document-space top (px) of a 1-based line, using the editor's own
  // height map so ticks stay correct even if line heights ever differ.
  function lineTop(line) {
    const doc = source.state.doc;
    const n = Math.max(1, Math.min(doc.lines, line));
    return source.lineBlockAt(doc.line(n).from).top;
  }
  function lineBottom(line) {
    const doc = source.state.doc;
    const n = Math.max(1, Math.min(doc.lines, line));
    return source.lineBlockAt(doc.line(n).from).bottom;
  }

  // Marks are placed at docY * (trackH / scrollH). When the thumb is at its
  // natural size this is exactly the thumb's own mapping (thumbTop =
  // scrollTop * trackH / scrollH), so a difference on screen is always drawn
  // inside the thumb. Only for very long documents, where the thumb is held
  // at MIN_THUMB, do the two drift slightly apart.
  function trackToLine(y) {
    const m = metrics();
    const docY = Math.max(0, Math.min(m.scrollH - 1, (y / Math.max(1, m.trackH)) * m.scrollH));
    const block = source.lineBlockAtHeight(docY);
    return source.state.doc.lineAt(block.from).number;
  }

  // ---- drawing --------------------------------------------------------------

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const get = (name) => cs.getPropertyValue(name).trim();
    colors = {
      kinds: Object.fromEntries(Object.entries(KIND_TOKEN).map(([cls, token]) => [cls, get(token)])),
      accent: get('--accent'),
      thumb: get('--thumb'),
      thumbHover: get('--thumb-hover'),
      thumbActive: get('--thumb-active'),
      thumbEdge: get('--thumb-edge'),
      guide: get('--ink-3'),
    };
  }

  function requestDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  function draw() {
    if (!colors) readColors();
    const dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const m = metrics();
    const scale = m.trackH / m.scrollH;
    const hasDoc = source.state.doc.length > 0;

    // Diff marks. "Moved" sits in a narrow lane on the left so it never hides
    // a real difference; real differences use the main lane.
    if (hasDoc) {
      for (const run of runs) {
        const y = lineTop(run.startLine) * scale;
        const yEnd = lineBottom(run.endLine) * scale;
        const th = Math.max(2, yEnd - y);
        ctx.fillStyle = colors.kinds[run.cls] || colors.guide;
        if (run.cls === 'jd-line-moved') {
          ctx.globalAlpha = 0.7;
          ctx.fillRect(2, y, 3, th);
          ctx.globalAlpha = 1;
        } else {
          roundRect(ctx, 7, y, w - 11, th, 1);
          ctx.fill();
        }
      }
    }

    // Thumb: translucent, so the marks beneath stay visible.
    if (hasDoc && m.maxScroll > 0) {
      const fill = drag ? colors.thumbActive : thumbHover ? colors.thumbHover : colors.thumb;
      roundRect(ctx, 1, m.thumbTop + 0.5, w - 2, m.thumbH - 1, 4);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = colors.thumbEdge;
      ctx.globalAlpha = drag || thumbHover ? 0.9 : 0.45;
      ctx.lineWidth = 1;
      roundRect(ctx, 1.5, m.thumbTop + 1, w - 3, m.thumbH - 2, 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Selected difference: an accent bracket either side of its mark.
    if (hasDoc && active) {
      const y = lineTop(active.startLine) * scale;
      const yEnd = lineBottom(active.endLine) * scale;
      const th = Math.max(4, yEnd - y);
      const cy = y + th / 2;
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.moveTo(0, cy - 5);
      ctx.lineTo(5, cy);
      ctx.lineTo(0, cy + 5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w, cy - 5);
      ctx.lineTo(w - 5, cy);
      ctx.lineTo(w, cy + 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 1.5;
      roundRect(ctx, 5.75, y - 1.25, w - 8.5, th + 2.5, 2);
      ctx.stroke();
    }

    // Hover guide, only while not dragging.
    if (hoverY != null && !drag && hasDoc) {
      ctx.strokeStyle = colors.guide;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(hoverY) + 0.5);
      ctx.lineTo(w, Math.round(hoverY) + 0.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const pct = m.maxScroll === 0 ? 0 : Math.round((source.scrollDOM.scrollTop / m.maxScroll) * 100);
    container.setAttribute('aria-valuenow', String(pct));
  }

  // ---- interaction ----------------------------------------------------------

  function localY(e) {
    return e.clientY - container.getBoundingClientRect().top;
  }

  function scrollThumbTo(thumbTop) {
    const m = metrics();
    if (m.maxScroll === 0 || m.travel === 0) return;
    const ratio = Math.max(0, Math.min(1, thumbTop / m.travel));
    const top = ratio * m.maxScroll;
    for (const view of views) view.scrollDOM.scrollTop = top;
  }

  function overThumb(y) {
    const m = metrics();
    return m.maxScroll > 0 && y >= m.thumbTop && y <= m.thumbTop + m.thumbH;
  }

  function runAtY(y) {
    const m = metrics();
    const scale = m.trackH / m.scrollH;
    let best = null;
    let bestDist = 6; // px of slack: marks can be 2px tall
    for (const run of runs) {
      if (run.cls === 'jd-line-moved') continue;
      const top = lineTop(run.startLine) * scale;
      const bottom = Math.max(top + 2, lineBottom(run.endLine) * scale);
      const dist = y < top ? top - y : y > bottom ? y - bottom : 0;
      if (dist < bestDist) {
        bestDist = dist;
        best = run;
      }
    }
    return best;
  }

  function showTip(y) {
    if (source.state.doc.length === 0) {
      tip.hidden = true;
      return;
    }
    const run = runAtY(y);
    const line = run ? run.startLine : trackToLine(y);
    tip.textContent = run ? `${KIND_LABEL[run.cls]}, line ${line}` : `Line ${line}`;
    tip.style.top = `${Math.max(12, Math.min(container.clientHeight - 12, y))}px`;
    tip.hidden = false;
  }

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection, no focus theft
    const y = localY(e);
    const m = metrics();
    if (m.maxScroll === 0) return;
    const grab = overThumb(y) ? y - m.thumbTop : m.thumbH / 2;
    drag = { grab };
    container.setPointerCapture(e.pointerId);
    tip.hidden = true;
    if (!overThumb(y)) scrollThumbTo(y - grab);
    requestDraw();
  });

  container.addEventListener('pointermove', (e) => {
    const y = localY(e);
    if (drag) {
      scrollThumbTo(y - drag.grab);
      return;
    }
    hoverY = y;
    thumbHover = overThumb(y);
    showTip(y);
    requestDraw();
  });

  function endDrag(e) {
    if (!drag) return;
    drag = null;
    if (container.hasPointerCapture(e.pointerId)) container.releasePointerCapture(e.pointerId);
    requestDraw();
  }
  container.addEventListener('pointerup', endDrag);
  container.addEventListener('pointercancel', endDrag);

  container.addEventListener('pointerleave', () => {
    hoverY = null;
    thumbHover = false;
    tip.hidden = true;
    requestDraw();
  });

  container.addEventListener('dblclick', (e) => {
    const y = localY(e);
    const run = runAtY(y);
    onPickLine?.(run ? run.startLine : trackToLine(y));
  });

  container.addEventListener(
    'wheel',
    (e) => {
      if (e.altKey) return; // Alt+wheel is diff navigation, handled by main.js
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
      for (const view of views) view.scrollDOM.scrollTop += delta;
    },
    { passive: false },
  );

  new ResizeObserver(requestDraw).observe(container);

  // ---- public API -----------------------------------------------------------

  return {
    // entries: [{ line, cls }] in any order. Consecutive lines with the same
    // class are merged into one run, so a 40-line added block is one mark.
    setEntries(entries) {
      const sorted = entries.slice().sort((a, b) => a.line - b.line);
      runs = [];
      for (const { line, cls } of sorted) {
        const last = runs[runs.length - 1];
        if (last && last.cls === cls && line === last.endLine + 1) last.endLine = line;
        else runs.push({ startLine: line, endLine: line, cls });
      }
      requestDraw();
    },
    setActive(startLine, endLine) {
      active = startLine == null ? null : { startLine, endLine: endLine ?? startLine };
      requestDraw();
    },
    setSource(view) {
      source = view;
      requestDraw();
    },
    refresh: requestDraw,
    themeChanged() {
      colors = null;
      requestDraw();
    },
  };
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), radius);
}
