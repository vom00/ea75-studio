// Behaviour check for the visual keyboard: tab stop, arrows, Enter paints, Shift+arrows select, Escape clears,
// hover brush, paint-stroke frame times. Demo mode only.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const shot = process.argv[2];
const b = await chromium.launch({ ...BROWSER });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = []; p.on('pageerror', e => errors.push(String(e)));
await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
await p.getByRole('button', { name: /Demo mode/ }).click();
await p.locator('nav.sidebar').getByRole('button', { name: 'Per-key colors', exact: true }).click();
await p.waitForTimeout(600);
const r = {};
const kb = p.locator('svg[aria-label="Per-key color editor"]');
r.role = await kb.getAttribute('role');
r.tabStops = await kb.locator('[data-led][tabindex="0"]').count();
await kb.locator('[data-led][tabindex="0"]').focus();
const focused = () => p.evaluate(() => document.activeElement?.getAttribute('aria-label'));
r.start = await focused();
await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowRight');
r.afterDownDownRight = await focused();
await p.keyboard.press('Enter');
r.afterEnter = await focused();
r.colored = await p.locator('.toolbar-info').textContent();
await p.keyboard.press('s'); // Select tool
await p.keyboard.press('Shift+ArrowRight'); await p.keyboard.press('Shift+ArrowRight');
r.afterShiftSelect = await p.locator('.toolbar-info').textContent();
await p.keyboard.press('Escape');
r.afterEscape = await p.locator('.toolbar-info').textContent();
await p.keyboard.press('b');
const box = await kb.boundingBox();
await p.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.55);
await p.waitForTimeout(100);
r.hoverOverlay = await p.locator('.kb-hover-brush rect').count();
r.cursor = (await kb.evaluate(e => getComputedStyle(e).cursor)).slice(0, 40);
if (shot) await p.screenshot({ path: shot, clip: { x: box.x - 10, y: box.y - 60, width: box.width + 20, height: box.height + 80 } });
// stroke timing
await p.evaluate(() => { window.__f = []; let l = performance.now(); const f = t => { window.__f.push(t - l); l = t; if (window.__f.length < 90) requestAnimationFrame(f); }; requestAnimationFrame(f); });
await p.mouse.move(box.x + box.width * 0.08, box.y + box.height * 0.45); await p.mouse.down();
for (let i = 0; i <= 30; i++) await p.mouse.move(box.x + box.width * (0.08 + i * 0.027), box.y + box.height * 0.45, { steps: 2 });
await p.mouse.up(); await p.waitForTimeout(300);
const f = (await p.evaluate(() => window.__f.slice(1))).sort((a, b) => a - b);
r.stroke = { p50: +f[Math.floor(f.length / 2)].toFixed(1), p95: +f[Math.floor(f.length * 0.95)].toFixed(1), max: +f[f.length - 1].toFixed(1) };
r.errors = errors;
console.log(JSON.stringify(r, null, 1));
await b.close();
