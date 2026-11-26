// Phase 1 / 4 capture: every page at two widths in Demo mode, an axe-core scan per page, and a few
// interaction checks (layout shift on entering Demo, keyboard focus on the visual keyboard).
// Uses tools already on this PC (npx cache); nothing is added to the app.
//   node design/tools/shoot.mjs <outDir> [baseUrl]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/Vyom/AppData/Local/npm-cache/_npx/a1722018f28f9df2/node_modules/playwright-core');
const AXE = readFileSync('C:/Users/Vyom/AppData/Local/npm-cache/_npx/0f94ee7615faf582/node_modules/axe-core/axe.min.js', 'utf8');
const CHROME = 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe';

const out = process.argv[2] ?? 'design/shots/baseline';
const base = process.argv[3] ?? 'http://localhost:5175/';
const reduced = process.argv.includes('--reduced');
mkdirSync(out, { recursive: true });

const PAGES = [
  ['effects', 'Effects'], ['perkey', 'Per-key colors'], ['realtime', 'Real-time'], ['music', 'Music'],
  ['screen', 'Screen'], ['keys', 'Key mapping'], ['macros', 'Macros'], ['settings', 'Settings'], ['profiles', 'Profiles'],
];
const WIDTHS = [[1024, 768], [1440, 900]];

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const report = { base, widths: WIDTHS.map(w => w[0]), pages: {}, checks: {} };

for (const [w, h] of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base, { waitUntil: 'networkidle' });

  // Layout shift while switching into Demo mode (the "connect" moment).
  await page.evaluate(() => {
    window.__cls = 0;
    new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; })
      .observe({ type: 'layout-shift', buffered: false });
  });
  await page.screenshot({ path: join(out, `disconnected-${w}.png`) });
  const topBefore = await page.evaluate(() => [...document.querySelectorAll('main *')].slice(0, 1).map(e => e.getBoundingClientRect().top)[0] ?? null);
  await page.getByRole('button', { name: /Demo mode/ }).click();
  await page.waitForTimeout(600);
  const cls = await page.evaluate(() => window.__cls);
  const topAfter = await page.evaluate(() => [...document.querySelectorAll('main *')].slice(0, 1).map(e => e.getBoundingClientRect().top)[0] ?? null);
  report.checks[`demo-enter-${w}`] = { cls, firstMainChildTopBefore: topBefore, after: topAfter };

  for (const [id, label] of PAGES) {
    await page.locator('nav.sidebar').getByRole('button', { name: label, exact: true }).click();
    await page.waitForTimeout(700);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(out, `${id}-${w}.png`), fullPage: true });
    if (w === 1440) {
      await page.addScriptTag({ content: AXE });
      // Contrast is only meaningful once entrances and toasts have finished fading in (endless loops excepted).
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
      const res = await page.evaluate(async () => {
        const r = await window.axe.run(document, { resultTypes: ['violations'] });
        return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length,
          targets: v.nodes.slice(0, 6).map(n => n.target.join(' ')), summary: v.nodes[0]?.failureSummary?.slice(0, 300) }));
      });
      report.pages[id] = { axe: res };
    }
  }

  if (w === 1440) {
    // Keyboard reachability of the visual keyboard on Per-key colors.
    await page.locator('nav.sidebar').getByRole('button', { name: 'Per-key colors', exact: true }).click();
    await page.waitForTimeout(700);
    const kb = await page.evaluate(() => {
      const svg = document.querySelector('svg[aria-label]');
      const keys = svg ? svg.querySelectorAll('[data-led], g[role], rect[tabindex], g[tabindex]') : [];
      return { svgLabel: svg?.getAttribute('aria-label'), svgRole: svg?.getAttribute('role'), svgTabIndex: svg?.getAttribute('tabindex'),
        focusableKeys: keys.length, keyRects: svg ? svg.querySelectorAll('rect.kb-cap, rect').length : 0 };
    });
    // Tab through the page and record where focus goes (first 40 stops).
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    const stops = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      stops.push(await page.evaluate(() => {
        const a = document.activeElement; if (!a) return null;
        const r = a.getBoundingClientRect();
        return `${a.tagName.toLowerCase()}${a.getAttribute('aria-label') ? `[${a.getAttribute('aria-label')}]` : ''} ${(a.textContent || '').trim().slice(0, 24)} @${Math.round(r.x)},${Math.round(r.y)}`;
      }));
    }
    report.checks.perkeyKeyboard = { ...kb, tabStops: stops };
    await page.screenshot({ path: join(out, `perkey-focus-1440.png`) });

    // Paint stroke timing: drag across the top row and time the frames.
    const box = await page.locator('svg[aria-label]').first().boundingBox();
    if (box) {
      await page.evaluate(() => { window.__frames = []; let last = performance.now();
        const f = t => { window.__frames.push(t - last); last = t; if (window.__frames.length < 90) requestAnimationFrame(f); }; requestAnimationFrame(f); });
      await page.mouse.move(box.x + box.width * 0.08, box.y + box.height * 0.32);
      await page.mouse.down();
      for (let i = 0; i <= 30; i++) await page.mouse.move(box.x + box.width * (0.08 + i * 0.027), box.y + box.height * 0.32, { steps: 2 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      const frames = await page.evaluate(() => window.__frames.slice(1));
      const sorted = [...frames].sort((a, b) => a - b);
      report.checks.paintStroke = { frames: frames.length, p50: +sorted[Math.floor(sorted.length / 2)]?.toFixed(1), p95: +sorted[Math.floor(sorted.length * 0.95)]?.toFixed(1), max: +sorted[sorted.length - 1]?.toFixed(1) };
      await page.screenshot({ path: join(out, `perkey-stroke-1440.png`) });
    }
  }
  report.checks[`errors-${w}`] = errors;
  await ctx.close();
}

await browser.close();
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
const serious = Object.entries(report.pages).flatMap(([p, r]) => r.axe.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${p}: ${v.impact} ${v.id} x${v.n}`));
console.log(serious.length ? serious.join('\n') : 'axe: no serious/critical');
console.log(JSON.stringify(report.checks, null, 1).slice(0, 4000));
