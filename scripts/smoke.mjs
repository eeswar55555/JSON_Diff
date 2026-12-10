// Browser smoke test: drives the real app in Microsoft Edge (already on every
// Windows machine, so no browser download) via playwright-core.
//
//   npm run test:ui                 # run checks at 100%, 125% and 150% scaling
//   npm run test:ui -- --shots DIR  # also save light/dark screenshots to DIR
//
// It checks the things that have actually broken before: the overview
// ruler's thumb staying under the pointer while dragging at any display
// scaling, a dropped file not being inserted twice, F5 not reloading the
// window, folds staying in sync across panes, and no console errors.

import { chromium } from 'playwright-core';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const appUrl = pathToFileURL(path.join(here, '..', 'src', 'index.html')).href;
const shotsIdx = process.argv.indexOf('--shots');
const shotsDir = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;

function sample(n, variant) {
  const nodes = [];
  for (let i = 0; i < n; i++) {
    nodes.push({
      id: `node-${i}`,
      name: `Step ${i}`,
      x: i * 40 + (variant ? 7 : 0),
      y: i * 12,
      config: { retries: variant && i % 9 === 0 ? 5 : 3, enabled: !(variant && i % 13 === 0), label: `Label ${i}` },
    });
  }
  if (variant) {
    nodes.splice(20, 1);
    nodes.push({ id: 'node-new', name: 'Added step', config: { retries: 1, enabled: true } });
    [nodes[3], nodes[4]] = [nodes[4], nodes[3]];
  }
  return JSON.stringify({ version: variant ? '2.1' : 2.1, title: 'Orchestration', nodes }, null, 2);
}

const failures = [];
function check(cond, label, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!cond) failures.push(label);
}

const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const dpr of [1, 1.25, 1.5]) {
    console.log(`\n--- devicePixelRatio ${dpr} ---`);
    const context = await browser.newContext({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: dpr });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(appUrl);

    await page.evaluate(
      ([l, r]) => {
        const { leftView, rightView } = window.__jsonDiff;
        leftView.dispatch({ changes: { from: 0, insert: l } });
        rightView.dispatch({ changes: { from: 0, insert: r } });
      },
      [sample(400, false), sample(400, true)],
    );
    await page.click('#btn-compare');
    await page.waitForTimeout(250);
    const counter = await page.textContent('#counter');
    check(/^1 of \d+$/.test(counter), 'compare produces a diff count', counter);

    // Canvas must be exactly the ruler's CSS size.
    const sizes = await page.evaluate(() => {
      const ruler = document.querySelector('#strip-center');
      const c = ruler.querySelector('canvas').getBoundingClientRect();
      return { cw: c.width, ch: c.height, rw: ruler.clientWidth, rh: ruler.clientHeight };
    });
    check(Math.abs(sizes.ch - sizes.rh) < 1 && Math.abs(sizes.cw - sizes.rw) < 1, 'ruler canvas matches its column', JSON.stringify(sizes));

    // Thumb geometry as the ruler computes it.
    const thumb = () =>
      page.evaluate(() => {
        const s = window.__jsonDiff.leftView.scrollDOM;
        const ruler = document.querySelector('#strip-center');
        const r = ruler.getBoundingClientRect();
        const trackH = ruler.clientHeight;
        const maxScroll = s.scrollHeight - s.clientHeight;
        const thumbH = Math.min(trackH, Math.max(28, (s.clientHeight / s.scrollHeight) * trackH));
        const top = (s.scrollTop / maxScroll) * (trackH - thumbH);
        return { x: r.left + r.width / 2, top: r.top + top, h: thumbH, rulerTop: r.top, rulerH: trackH };
      });

    // 1) Grab the thumb 10px below its top and drag: it must stay under the pointer.
    let t = await thumb();
    const grab = Math.min(10, t.h / 2);
    await page.mouse.move(t.x, t.top + grab);
    await page.mouse.down();
    let worst = 0;
    for (const dy of [40, 120, 260, 180, 60]) {
      const y = t.top + grab + dy;
      await page.mouse.move(t.x, y, { steps: 3 });
      await page.waitForTimeout(30);
      const now = await thumb();
      const clamped = now.top <= now.rulerTop + 0.5 || now.top + now.h >= now.rulerTop + now.rulerH - 0.5;
      if (!clamped) worst = Math.max(worst, Math.abs(now.top + grab - y));
    }
    await page.mouse.up();
    check(worst <= 2, 'dragged thumb stays under the pointer', `max offset ${worst.toFixed(2)}px`);

    // 2) Click on the track away from the thumb: thumb centres on the pointer.
    t = await thumb();
    const target = t.rulerTop + t.rulerH * 0.7;
    await page.mouse.click(t.x, target);
    await page.waitForTimeout(50);
    t = await thumb();
    const centre = t.top + t.h / 2;
    check(Math.abs(centre - target) <= 2, 'track click centres the thumb on the pointer', `offset ${(centre - target).toFixed(2)}px`);

    // 3) Sync scroll keeps both panes at the same scrollTop.
    const tops = await page.evaluate(() => [window.__jsonDiff.leftView.scrollDOM.scrollTop, window.__jsonDiff.rightView.scrollDOM.scrollTop]);
    check(Math.abs(tops[0] - tops[1]) < 1, 'panes scroll together', JSON.stringify(tops));

    if (dpr === 1.5) {
      // 4) F5 compares instead of reloading the window.
      await page.evaluate(() => {
        window.__marker = 42;
      });
      await page.keyboard.press('F5');
      await page.waitForTimeout(200);
      check((await page.evaluate(() => window.__marker)) === 42, 'F5 does not reload the page');

      // 5) Next/Prev and the JSON path.
      await page.click('#btn-next');
      const path = await page.textContent('#active-path');
      check(path.startsWith('$'), 'status bar shows the JSON path of the selected diff', path);

      // 5b) Toggling an ignored field off/on updates the live diff and badge without removing it.
      const beforeCounter = await page.textContent('#counter');
      await page.click('#btn-settings');
      await page.waitForTimeout(50);
      const xToggle = page.locator('.jd-chip[data-field="x"] input[type="checkbox"]');
      await xToggle.click({ force: true });
      await page.waitForTimeout(150);
      const afterOffCounter = await page.textContent('#counter');
      const badgeOff = await page.textContent('#ignore-count');
      check(afterOffCounter !== beforeCounter && badgeOff === '3/4', 'disabling an ignored field includes it in diff and updates badge', `${beforeCounter} -> ${afterOffCounter}, badge=${badgeOff}`);
      await page.locator('.jd-chip[data-field="x"] input[type="checkbox"]').click({ force: true });
      await page.waitForTimeout(150);
      const afterOnCounter = await page.textContent('#counter');
      const badgeOn = await page.textContent('#ignore-count');
      check(afterOnCounter === beforeCounter && badgeOn === '4', 're-enabling an ignored field excludes it again', `${afterOnCounter}, badge=${badgeOn}`);
      await page.click('#btn-settings');
      await page.waitForTimeout(50);

      // 6) Fold sync: fold the first foldable block in the left pane.
      await page.evaluate(() => window.__jsonDiff.leftView.scrollDOM.scrollTo(0, 0));
      await page.waitForTimeout(50);
      const marker = page.locator('#editor-left .cm-foldGutter .cm-gutterElement span[title="Fold line"]').nth(1);
      await marker.click();
      await page.waitForTimeout(100);
      const placeholders = await page.evaluate(() => [
        document.querySelectorAll('#editor-left .cm-foldPlaceholder').length,
        document.querySelectorAll('#editor-right .cm-foldPlaceholder').length,
        window.__jsonDiff.leftView.contentHeight,
        window.__jsonDiff.rightView.contentHeight,
      ]);
      check(placeholders[0] === 1 && placeholders[1] === 1 && placeholders[2] === placeholders[3], 'folding one pane folds the other', JSON.stringify(placeholders));

      // 7) Dropping a file replaces the pane once (no duplicate insert).
      const dropped = '{ "dropped": true }';
      await page.evaluate((text) => {
        const dt = new DataTransfer();
        dt.items.add(new File([text], 'dropped.json', { type: 'application/json' }));
        const target = document.querySelector('#editor-right .cm-content');
        const r = target.getBoundingClientRect();
        for (const type of ['dragenter', 'dragover', 'drop']) {
          target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 40 }));
        }
      }, dropped);
      await page.waitForTimeout(400);
      const after = await page.evaluate(() => [window.__jsonDiff.rightView.state.doc.toString(), document.querySelector('#name-right').textContent]);
      check(after[0].includes('"dropped"') && after[0].split('"dropped"').length === 2 && !after[0].includes('Orchestration'), 'dropped file replaces the pane exactly once', JSON.stringify(after[0].slice(0, 60)));
      check(after[1] === 'dropped.json', 'pane header shows the dropped file name', after[1]);

      // 8) Invalid JSON is reported in the pane header.
      await page.evaluate(() => {
        const v = window.__jsonDiff.rightView;
        v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '{ "a": 1,, }' } });
      });
      await page.keyboard.press('Control+Enter');
      await page.waitForTimeout(100);
      const errVisible = await page.isVisible('#error-right');
      check(errVisible, 'invalid JSON is flagged on its pane');
    }

    if (shotsDir) {
      await page.evaluate(([l, r]) => {
        const { leftView, rightView } = window.__jsonDiff;
        leftView.dispatch({ changes: { from: 0, to: leftView.state.doc.length, insert: l } });
        rightView.dispatch({ changes: { from: 0, to: rightView.state.doc.length, insert: r } });
      }, [sample(400, false), sample(400, true)]);
      await page.click('#btn-compare');
      await page.click('#btn-next');
      await page.click('#btn-next');
      await page.waitForTimeout(150);
      for (const theme of ['light', 'dark']) {
        await page.evaluate((th) => {
          document.documentElement.dataset.theme = th;
        }, theme);
        await page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await page.locator('#btn-theme').hover();
        await page.mouse.move(700, 400);
        await page.waitForTimeout(100);
        await page.screenshot({ path: path.join(shotsDir, `app-${theme}-${dpr}.png`) });
      }
    }

    check(errors.length === 0, 'no console errors', errors.join(' | '));
    await context.close();
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nAll UI checks passed');
