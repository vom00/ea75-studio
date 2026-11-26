// Screen page: "Add GIFs" on the Uploaded animations list (Demo mode; nothing is sent).
//   node design/tools/check-screen-library-add.mjs <folder of GIFs> [shotDir]     (dev server on :5175)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = fs.readFileSync((process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js')), 'utf8');
const dir = process.argv[2];
const out = process.argv[3] ?? 'design/shots/screen-library';
const files = fs.readdirSync(dir).filter((f) => /\.gif$/i.test(f)).map((f) => path.join(dir, f));
fs.mkdirSync(out, { recursive: true });
const r = { files: files.length };
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ea75-screenlib-add-'));
const ctx = await chromium.launchPersistentContext(profile, { ...BROWSER, viewport: { width: 1440, height: 900 } });
try {
  const p = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:5176|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.locator('nav.sidebar').getByRole('button', { name: 'Screen', exact: true }).click();
  await p.evaluate(() => { const d = globalThis.__ea75; const o = d.send.bind(d); globalThis.__sent = 0; d.send = (...a) => { globalThis.__sent++; return o(...a); }; });
  const lib = p.locator('.screen-library');
  const t0 = Date.now();
  await lib.locator('input[type=file]').setInputFiles(files);
  await lib.getByRole('button', { name: 'Add GIFs' }).waitFor({ timeout: 300000 });
  r.seconds = Math.round((Date.now() - t0) / 1000);
  const cards = lib.locator('.anim-card');
  r.entries = await cards.count();
  r.names = await cards.locator('.anim-name').evaluateAll((els) => els.map((e) => e.value));
  r.metas = await cards.locator('.anim-meta').allInnerTexts();
  r.sent = await p.evaluate(() => globalThis.__sent);
  r.log = await p.evaluate(() => globalThis.__ea75.snapshot?.log?.slice(-4)?.map((l) => l.text) ?? null).catch(() => null);
  r.editorFrames = await p.locator('.frames-strip .thumb:not(.thumb-add)').count();
  await lib.scrollIntoViewIfNeeded();
  await p.waitForTimeout(800);
  await lib.screenshot({ path: `${out}/library-added.png` });
  await p.evaluate(AXE);
  r.axe = await p.evaluate(async () => (await globalThis.axe.run(document.querySelector('.screen-library'), { resultTypes: ['violations'] })).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0].target.join(' ')}`));
  r.errors = errors;
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(JSON.stringify(r, null, 1));
