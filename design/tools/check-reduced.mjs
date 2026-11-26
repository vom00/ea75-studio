// Reduced-motion check (Phase 4), Demo mode only: the Effects preview starts paused and holds still, page changes
// only crossfade (no movement), and no endless animation keeps running anywhere.
//   node design/tools/check-reduced.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const b = await chromium.launch({ ...BROWSER });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const p = await ctx.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
await p.getByRole('button', { name: /Demo mode/ }).click();
await p.waitForTimeout(600);
const r = {};
r.previewButton = await p.getByRole('button', { name: /preview/ }).first().textContent();
const fills = () => p.evaluate(() => [...document.querySelectorAll('.kb-keys .kb-face')].map((e) => e.getAttribute('fill') || getComputedStyle(e).fill).join('|'));
const a = await fills(); await p.waitForTimeout(1200); const c = await fills();
r.previewStill = a === c;
// Sample the page wrapper's transform through a page change.
const nav = p.locator('nav.sidebar');
const sample = p.evaluate(() => new Promise((res) => {
  const seen = new Set(); const t0 = performance.now();
  const tick = () => {
    const el = document.querySelector('main > div, main > section');
    if (el) seen.add(getComputedStyle(el).transform);
    if (performance.now() - t0 < 700) requestAnimationFrame(tick); else res([...seen]);
  };
  tick();
}));
await nav.getByRole('button', { name: 'Music', exact: true }).click();
r.pageTransforms = await sample;
await p.waitForTimeout(800);
const loops = async () => p.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running' && x.effect?.getTiming().iterations === Infinity).map((x) => x.animationName || x.id || 'anon'));
r.endless = {};
for (const name of ['Effects', 'Per-key colors', 'Real-time', 'Music', 'Screen', 'Key mapping', 'Macros', 'Settings', 'Profiles']) {
  await nav.getByRole('button', { name, exact: true }).click();
  await p.waitForTimeout(700);
  r.endless[name] = await loops();
}
r.errors = errors;
console.log(JSON.stringify(r, null, 1));
await b.close();
