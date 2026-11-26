// Phase 5a check for the 3D view, Demo mode only: three.js stays out of the main chunk, switching moves nothing
// (layout shift), an effect plays smoothly in 3D, a click on a 3D key counts as a tap, the arrow keys tilt and Home
// turns back, axe passes on both pages with 3D on, reduced motion keeps only fades, switching 3D on and off many
// times leaves no stray WebGL contexts, and switching sends nothing to the keyboard.
//   node design/tools/check-3d.mjs <shotDir>          (run `npm run build` in app/ first for the bundle part)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = (process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js'));
const out = process.argv[2] ?? 'design/shots/phase5a';
fs.mkdirSync(out, { recursive: true });
const r = {};

// Bundle: which chunk holds three, and how big each is.
const dist = 'app/dist';
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const mainName = html.match(/assets\/(index-[\w-]+\.js)/)[1];
r.bundle = {};
for (const f of fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.js'))) {
  const buf = fs.readFileSync(path.join(dist, 'assets', f));
  r.bundle[f] = { main: f === mainName, kB: +(buf.length / 1000).toFixed(1), gzipKB: +(zlib.gzipSync(buf).length / 1000).toFixed(1), hasThree: buf.includes('WebGLRenderer') };
}

const b = await chromium.launch({ ...BROWSER });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(String(e)));
p.on('console', (m) => { if (m.type() === 'error' || /WebGL|context/i.test(m.text())) errors.push(`${m.type()}: ${m.text().slice(0, 160)}`); });
await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
await p.getByRole('button', { name: /Demo mode/ }).click();
await p.waitForTimeout(600);
r.gl = await p.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
const nav = p.locator('nav.sidebar');
const logLines = async () => {
  await nav.getByRole('button', { name: 'Activity log' }).click();
  await p.waitForTimeout(300);
  const n = await p.locator('.log-line').allInnerTexts();
  await p.getByRole('button', { name: 'Close log' }).click();
  await p.waitForTimeout(300);
  return n;
};
const ready = () => p.waitForFunction(() => getComputedStyle(document.querySelector('.kb-flat')).visibility === 'hidden', null, { timeout: 8000 });
const settle = () => p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
await p.evaluate(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });

const logBefore = await logLines();

// Effects: switch on, measure layout shift, play an animated effect and time frames.
await p.evaluate(() => { window.__cls = 0; });
await p.getByRole('button', { name: 'Show in 3D' }).click();
await ready();
await p.waitForTimeout(400);
r.clsOn = await p.evaluate(() => window.__cls);
const logAfterOn = await logLines();
await p.locator('.lcd-row', { hasText: 'Flowing' }).click();
await p.mouse.move(0, 0);
r.frames = await p.evaluate(() => new Promise((res) => {
  const d = []; let last = 0; const t0 = performance.now();
  const tick = (t) => { if (last) d.push(t - last); last = t; if (t - t0 < 3000) requestAnimationFrame(tick); else { d.sort((a, b) => a - b); res({ n: d.length, p50: +d[Math.floor(d.length * 0.5)].toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1), max: +d[d.length - 1].toFixed(1) }); } };
  requestAnimationFrame(tick);
}));
await p.locator('.stage').screenshot({ path: `${out}/effects-3d-flowing.png` });

// A click on a key in 3D counts as a tap: Single On lights only pressed keys, so the picture changes only after a click.
await p.locator('.lcd-row', { hasText: 'Single On' }).click();
await p.waitForTimeout(700);
const kb = p.locator('.kb3d');
const box = await kb.boundingBox();
const a1 = await kb.screenshot();
await p.waitForTimeout(150);
const a2 = await kb.screenshot();
await p.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.52);
await p.waitForTimeout(120);
const a3 = await kb.screenshot({ path: `${out}/effects-3d-tap.png` });
r.tap = { stillWithoutClick: a1.equals(a2), changedAfterClick: !a2.equals(a3) };

// Keyboard: arrows tilt (Reset view appears), Home turns back (it goes).
await kb.focus();
await p.keyboard.press('ArrowRight');
await p.keyboard.press('ArrowUp');
await p.waitForTimeout(150);
const resetShown = await p.getByRole('button', { name: 'Reset view' }).count();
await p.keyboard.press('Home');
await p.waitForTimeout(400);
r.keys = { resetShown, resetGoneAfterHome: (await p.getByRole('button', { name: 'Reset view' }).count()) === 0 };

// axe with 3D on, Effects then Per-key.
r.axe = {};
for (const [id, name] of [['effects', 'Effects'], ['perkey', 'Per-key colors']]) {
  if (id !== 'effects') { await nav.getByRole('button', { name, exact: true }).click(); await ready(); }
  await p.waitForTimeout(400);
  await settle();
  await p.addScriptTag({ path: AXE });
  r.axe[id] = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, first: v.nodes[0]?.target?.join(' ') })));
}
await p.screenshot({ path: `${out}/perkey-3d-1440.png` });

// Switch off: layout shift, then on and off 20 times: no context warnings, no errors.
await p.evaluate(() => { window.__cls = 0; });
await p.getByRole('button', { name: 'Show flat' }).click();
await p.waitForTimeout(500);
r.clsOff = await p.evaluate(() => window.__cls);
const logBeforeToggles = await logLines();
for (let i = 0; i < 20; i++) {
  await p.getByRole('button', { name: 'Show in 3D' }).click();
  await p.waitForTimeout(120);
  await p.getByRole('button', { name: 'Show flat' }).click();
  await p.waitForTimeout(80);
}
await p.waitForTimeout(500);
r.canvasesLeft = await p.locator('.kb3d-canvas').count();
const logAfterToggles = await logLines();
// Only the switching counts: effect changes in between are sent on purpose (Live apply is on in Demo mode).
r.sends = { byFirstSwitchOn: logAfterOn.length - logBefore.length, byTwentySwitches: logAfterToggles.length - logBeforeToggles.length, newLines: logAfterToggles.slice(logBefore.length) };

// Reduced motion: the 3D layer only fades, the log drawer does not slide.
const rc = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const q = await rc.newPage();
q.on('pageerror', (e) => errors.push('reduced: ' + String(e)));
await q.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
await q.getByRole('button', { name: /Demo mode/ }).click();
await q.waitForTimeout(600);
const transforms = (sel) => q.evaluate((s) => new Promise((res) => {
  const seen = new Set(); const t0 = performance.now();
  const tick = () => { const el = document.querySelector(s); if (el) seen.add(getComputedStyle(el).transform); if (performance.now() - t0 < 600) requestAnimationFrame(tick); else res([...seen]); };
  tick();
}), sel);
const t3d = transforms('.kb3d-layer');
await q.getByRole('button', { name: 'Show in 3D' }).click();
const tLog = await t3d.then(async (v) => {
  r.reduced = { layer3d: v };
  const pr = transforms('.log');
  await q.locator('nav.sidebar').getByRole('button', { name: 'Activity log' }).click();
  return pr;
});
r.reduced.logDrawer = tLog;
r.errors = errors;
console.log(JSON.stringify(r, null, 1));
await b.close();
