// Screen page: "Uploaded animations" (Demo mode only; nothing goes to the real keyboard).
//   node design/tools/check-screen-library.mjs <gif> [shotDir]     (dev server on :5175)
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
const out = process.argv[3] ?? 'design/shots/screen-library';
fs.mkdirSync(out, { recursive: true });
const r = {};
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ea75-screenlib-'));
const ctx = await chromium.launchPersistentContext(profile, { ...BROWSER, viewport: { width: 1440, height: 900 } });
try {
  const p = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:5176|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  p.on('dialog', (d) => { void d.accept(); });
  const start = async () => {
    await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: /Demo mode/ }).click();
    await p.locator('nav.sidebar').getByRole('button', { name: 'Screen', exact: true }).click();
    await p.evaluate(() => {
      const d = globalThis.__ea75; const orig = d.send.bind(d); globalThis.__sent = [];
      d.send = (label, txs, o) => { for (const tx of txs) { const pg = tx.steps.filter((s) => s.kind === 'page'); globalThis.__sent.push({ label, pages: pg.length, count: pg[0]?.bytes[0] }); } return orig(label, txs, o); };
    });
  };
  const lib = p.locator('.screen-library');
  const cards = lib.locator('.anim-card');
  const names = () => cards.locator('.anim-name').evaluateAll((els) => els.map((e) => e.value));
  const waitUploads = (n) => p.waitForFunction((n) => globalThis.__sent.length >= n && !document.querySelector('.busy-label:not(:empty)'), n, { timeout: 120000 }).then(() => p.waitForTimeout(800));

  await start();
  r.emptyText = (await lib.locator('.empty').innerText()).trim();
  await p.locator('.frames-strip input[type=file]').setInputFiles(gif);
  await p.locator('.frames-strip .thumb:not(.thumb-add)').nth(5).waitFor({ timeout: 15000 });
  await p.getByRole('button', { name: 'Upload to keyboard' }).click();
  await waitUploads(1);
  await cards.first().waitFor();
  r.afterFirst = { names: await names(), meta: await cards.first().locator('.anim-meta').allInnerTexts(), onKeyboardBadges: await lib.locator('.anim-on').count() };

  // Same frames again: no second entry.
  await p.getByRole('button', { name: 'Upload to keyboard' }).click();
  await waitUploads(2);
  r.sameAgainCount = await cards.count();

  // Twice per loop is a different upload: a second entry.
  await p.locator('section.panel', { has: p.getByRole('heading', { name: 'Output' }) }).getByRole('slider', { name: 'Times per loop' }).fill('2');
  await p.getByRole('button', { name: 'Upload to keyboard' }).click();
  await waitUploads(3);
  await cards.nth(1).waitFor();
  r.afterSecond = { names: await names(), metas: await cards.locator('.anim-meta').allInnerTexts() };

  // Rename the newest, put the older one back on the keyboard.
  const nameBox = cards.first().locator('.anim-name');
  await nameBox.fill('Eva twice');
  await nameBox.press('Enter');
  await cards.nth(1).getByRole('button', { name: 'Put on keyboard' }).click();
  await waitUploads(4);
  r.putBack = (await p.evaluate(() => globalThis.__sent.at(-1)));
  r.orderAfterPutBack = await names();
  await lib.scrollIntoViewIfNeeded();
  await lib.screenshot({ path: `${out}/library.png` });

  // Reload: the list and the new name stay.
  await start();
  await cards.nth(1).waitFor();
  r.afterReload = await names();

  // Open in editor: the editor is empty after reload, so no confirm step.
  await cards.filter({ has: p.locator('input[value="Eva twice"]') }).getByRole('button', { name: 'Open in editor' }).click();
  await p.locator('.frames-strip .thumb:not(.thumb-add)').nth(5).waitFor({ timeout: 10000 });
  r.openedFrames = await p.locator('.frames-strip .thumb:not(.thumb-add)').count();
  r.openedRepeat = await p.locator('section.panel', { has: p.getByRole('heading', { name: 'Output' }) }).getByRole('slider', { name: 'Times per loop' }).inputValue();
  r.saveButton = await lib.getByRole('button', { name: /Editor frames saved|Save editor frames/ }).innerText();

  // Delete asks once more.
  const del = cards.first().getByRole('button', { name: 'Delete', exact: true });
  await del.click();
  r.deleteArmed = await cards.first().getByRole('button', { name: 'Delete for good?' }).count();
  await cards.first().getByRole('button', { name: 'Delete for good?' }).click();
  await p.waitForTimeout(300);
  r.afterDelete = await names();

  await p.waitForTimeout(1500);
  r.segThumb = await p.evaluate(() => {
    const l = document.querySelector('[aria-label="Drawing tool"] .is-on .seg-label');
    if (!l) return null;
    l.scrollIntoView({ block: 'center' });
    const b = l.getBoundingClientRect();
    return document.elementsFromPoint(b.x + b.width / 2, b.y + b.height / 2).slice(0, 3).map((e) => `${e.className} ${getComputedStyle(e).backgroundColor}`);
  });
  await p.evaluate(AXE);
  r.axe = await p.evaluate(async () => (await globalThis.axe.run(document, { resultTypes: ['violations'] })).violations
    .filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ") + " " + n.failureSummary.split(String.fromCharCode(10))[1]).join(" | ")}`));
  await p.setViewportSize({ width: 1024, height: 800 });
  await lib.scrollIntoViewIfNeeded();
  await lib.screenshot({ path: `${out}/library-1024.png` });
  r.errors = errors;
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(JSON.stringify(r, null, 1));
