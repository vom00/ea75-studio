// Screen page: "Times per loop" (Demo mode only; nothing goes to the real keyboard).
// Imports a GIF, checks the Output panel's numbers, sets a repeat, uploads to the demo keyboard and checks that the
// upload carried the repeated frames (page count and the header's frame count and delays).
//   node design/tools/check-screen-loop.mjs <gif> [shotDir]     (dev server on :5175)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = fs.readFileSync((process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js')), 'utf8');
const gif = process.argv[2];
const out = process.argv[3] ?? 'design/shots/screen-loop';
fs.mkdirSync(out, { recursive: true });
const r = {};
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ea75-screenloop-'));
const ctx = await chromium.launchPersistentContext(profile, { ...BROWSER, viewport: { width: 1440, height: 900 } });
try {
  const p = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:5176|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  p.on('dialog', (d) => { r.dialog = d.message().slice(0, 120); void d.accept(); });
  await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.locator('nav.sidebar').getByRole('button', { name: 'Screen', exact: true }).click();
  await p.locator('.frames-strip input[type=file]').setInputFiles(gif);
  try {
    await p.locator('.frames-strip .thumb:not(.thumb-add)').nth(5).waitFor({ timeout: 15000 });
  } catch (e) {
    await p.screenshot({ path: `${out}/import-stalled.png` });
    console.log(JSON.stringify({ thumbs: await p.locator('.frames-strip .thumb').count(), errors, toasts: await p.locator('[role=status], .toast').allInnerTexts() }, null, 1));
    throw e;
  }
  r.frames = await p.locator('.frames-strip .thumb:not(.thumb-add)').count();

  const output = p.locator('section.panel', { has: p.getByRole('heading', { name: 'Output' }) });
  const slider = output.getByRole('slider', { name: 'Times per loop' });
  r.sliderMax = await slider.getAttribute('max');
  r.before = (await output.innerText()).replace(/\s+/g, ' ');
  await slider.fill('10');
  r.after = (await output.innerText()).replace(/\s+/g, ' ');
  await output.screenshot({ path: `${out}/output-10x.png` });

  // Capture what the upload hands to the demo keyboard.
  await p.evaluate(() => {
    const d = globalThis.__ea75;
    const orig = d.send.bind(d);
    globalThis.__sent = [];
    d.send = (label, txs, opts) => {
      for (const tx of txs) {
        const pages = tx.steps.filter((s) => s.kind === 'page');
        globalThis.__sent.push({ label, name: tx.name, pages: pages.length, count: pages[0]?.bytes[0], delays: pages[0] ? [...pages[0].bytes.subarray(1, 12)] : [] });
      }
      return orig(label, txs, opts);
    };
  });
  await p.getByRole('button', { name: 'Upload to keyboard' }).click();
  await p.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && globalThis.__sent?.length > 0, null, { timeout: 120000 });
  await p.getByText(/Screen upload: done/).first().waitFor({ timeout: 120000 });
  r.sent = await p.evaluate(() => globalThis.__sent);

  await p.waitForTimeout(600); // let the busy label finish fading out
  await p.evaluate(AXE);
  const ax = await p.evaluate(async () => (await globalThis.axe.run(document, { resultTypes: ['violations'] })).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')}: ${n.failureSummary.split('\n').slice(1, 2).join(' ').trim()}`) })));
  r.axe = ax;
  await p.screenshot({ path: `${out}/screen-page.png` });
  r.errors = errors;
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(JSON.stringify(r, null, 1));
