// Canvas-based WinMerge-style overview ruler ("Location Pane"). A single
// canvas clear+redraw stays cheap regardless of diff count (see main.js --
// this re-renders on every active-diff change, not just on Compare), and is
// also what makes the polish below possible: rounded pill ticks, a gently
// pulsing glow on the active marker, a refined gradient viewport rectangle
// with grip-dot affordance, and a live hover guide + line-number tooltip --
// all cheap to redraw every frame, which a DOM-node version wouldn't be.
//
// Public API is unchanged -- same signatures, same call sites in main.js.

const TICK_COLOR = {
  'jd-line-added': '#2ea043',
  'jd-line-removed': '#f85149',
  'jd-line-modified': '#d29922',
  'jd-line-type': '#e68214',
  'jd-line-moved': '#388bfd',
};
const ACTIVE_COLOR = '#1f6feb';

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function getState(container) {
  if (container._jdRuler) return container._jdRuler;

  const canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  container.appendChild(canvas);

  const tooltip = document.createElement('div');
  tooltip.className = 'jd-strip-tooltip';
  tooltip.hidden = true;
  container.appendChild(tooltip);

  const state = {
    canvas,
    tooltip,
    entries: [],
    totalLines: 0,
    activeLine: null,
    scrollTop: 0,
    clientHeight: 0,
    contentHeight: 1,
    hoverY: null,
    pulse: 0,
    rafId: null,
  };
  container._jdRuler = state;

  container.addEventListener('mousemove', (e) => {
    const rect = container.getBoundingClientRect();
    state.hoverY = e.clientY - rect.top;
    if (state.totalLines > 0) {
      const line = Math.max(1, Math.min(state.totalLines, Math.round((state.hoverY / rect.height) * state.totalLines)));
      tooltip.textContent = `Line ${line}`;
      tooltip.style.top = `${state.hoverY}px`;
      tooltip.hidden = false;
    }
    draw(container);
  });
  container.addEventListener('mouseleave', () => {
    state.hoverY = null;
    tooltip.hidden = true;
    draw(container);
  });

  return state;
}

function resizeToContainer(container, canvas) {
  const dpr = window.devicePixelRatio || 1;
  const width = container.clientWidth;
  const height = container.clientHeight;
  const targetW = Math.max(1, Math.round(width * dpr));
  const targetH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  return { width, height, dpr };
}

function ensurePulse(container) {
  const state = container._jdRuler;
  if (!state) return;
  if (state.activeLine == null) {
    if (state.rafId != null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    return;
  }
  if (state.rafId != null) return; // already animating
  const tick = () => {
    state.pulse = (state.pulse + 0.035) % (Math.PI * 2);
    draw(container);
    state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);
}

function draw(container) {
  const state = container._jdRuler;
  if (!state) return;
  const { canvas, entries, totalLines, activeLine } = state;
  const { width, height, dpr } = resizeToContainer(container, canvas);
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  // Soft vertical channel shading -- a flat fill reads as an unstyled div;
  // a faint edge-darkening gradient reads as a recessed track.
  const track = ctx.createLinearGradient(0, 0, width, 0);
  track.addColorStop(0, 'rgba(0, 0, 0, 0.05)');
  track.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  track.addColorStop(1, 'rgba(0, 0, 0, 0.05)');
  ctx.fillStyle = track;
  ctx.fillRect(0, 0, width, height);

  // Hover guide -- a faint dashed line tracking the pointer, purely a "this
  // is interactive" affordance cue (the tooltip carries the actual line #).
  if (state.hoverY != null && totalLines > 0) {
    ctx.strokeStyle = 'rgba(31, 111, 235, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(state.hoverY) + 0.5);
    ctx.lineTo(width, Math.round(state.hoverY) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Viewport rectangle: rounded, gently gradient-filled, with a couple of
  // grip dots once it's tall enough to signal "drag me" without a label.
  if (totalLines > 0 && state.contentHeight > 0) {
    const y = Math.max(0, (state.scrollTop / state.contentHeight) * height);
    const h = Math.min(height - y, Math.max(3, (state.clientHeight / state.contentHeight) * height));
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, 'rgba(31, 111, 235, 0.16)');
    grad.addColorStop(1, 'rgba(31, 111, 235, 0.07)');
    roundRectPath(ctx, 1, y, Math.max(0, width - 2), h, 3);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(31, 111, 235, 0.45)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, 1.5, y + 0.5, Math.max(0, width - 3), Math.max(0, h - 1), 3);
    ctx.stroke();

    if (h > 16) {
      ctx.fillStyle = 'rgba(31, 111, 235, 0.55)';
      const cx = width / 2;
      const cy = y + h / 2;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(cx, cy + i * 4, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  if (totalLines > 0) {
    for (const { line, cls } of entries) {
      if (line === activeLine) continue; // active one drawn last, on top
      const y = Math.min(height - 3, ((line - 1) / totalLines) * height);
      roundRectPath(ctx, 2, y, Math.max(0, width - 4), 3, 1.5);
      ctx.fillStyle = TICK_COLOR[cls] || '#999999';
      ctx.fill();
    }

    if (activeLine != null) {
      const y = Math.min(height - 6, ((activeLine - 1) / totalLines) * height);
      const glow = 0.5 + 0.35 * (0.5 + 0.5 * Math.sin(state.pulse));

      ctx.save();
      ctx.shadowColor = `rgba(31, 111, 235, ${glow.toFixed(2)})`;
      ctx.shadowBlur = 8;
      roundRectPath(ctx, 0, y - 1, width, 6, 3);
      ctx.fillStyle = ACTIVE_COLOR;
      ctx.fill();
      ctx.restore();

      const ay = y + 2;
      ctx.fillStyle = ACTIVE_COLOR;
      ctx.beginPath(); // left arrow, pointing right
      ctx.moveTo(0, ay - 4);
      ctx.lineTo(4, ay);
      ctx.lineTo(0, ay + 4);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath(); // right arrow, pointing left
      ctx.moveTo(width, ay - 4);
      ctx.lineTo(width - 4, ay);
      ctx.lineTo(width, ay + 4);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

export function renderOverviewStrip(container, entries, totalLines, activeLine) {
  const state = getState(container);
  state.entries = entries;
  state.totalLines = totalLines;
  state.activeLine = activeLine ?? null;
  draw(container);
  ensurePulse(container);
}

export function updateViewportRect(container, view, totalLines) {
  const state = getState(container);
  state.totalLines = totalLines;
  state.scrollTop = view.scrollDOM.scrollTop;
  state.clientHeight = view.scrollDOM.clientHeight;
  state.contentHeight = Math.max(1, view.contentHeight);
  draw(container);
}
