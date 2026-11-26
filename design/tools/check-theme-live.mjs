// Per-key page: theme buttons go straight onto the keys, and Live apply sends them. Demo mode only (a simulated
// keyboard; nothing reaches the real one), against the dev server on :5175, in a fresh Chrome profile.
// Sends are counted by wrapping the dev-only window.__ea75.send.
//   node design/tools/check-theme-live.mjs [shotDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = (process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js'));
const out = process.argv[2] ?? 'design/shots/perkey-live';
fs.mkdirSync(out, { recursive: true });
const r = {};
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ea75-theme-live-'));
const ctx = await chromium.launchPersistentContext(profile, { ...BROWSER, viewport: { width: 1440, height: 900 } });
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
try {
  const p = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.locator('nav.sidebar').getByRole('button', { name: 'Per-key colors', exact: true }).click();
  const flat = p.getByRole('button', { name: 'Show flat' });
  if (await flat.count()) await flat.click();
  await p.locator('[data-led] .kb-face').first().waitFor();
  r.demo = await p.evaluate(() => !!window.__ea75 && window.__ea75.snap?.conn?.demo !== false);

  // Count every device.send (label and time).
  await p.evaluate(() => {
    window.__sends = [];
    const dev = window.__ea75;
    const orig = dev.send.bind(dev);
    dev.send = (label, txs, opts) => { window.__sends.push({ label, at: performance.now() }); return orig(label, txs, opts); };
  });
  const sends = () => p.evaluate(() => window.__sends.length);
  const fills = () => p.$$eval('[data-led] .kb-face', (els) => els.map((e) => e.getAttribute('fill') || getComputedStyle(e).fill));
  const marker = p.locator('.synced, .dirty-dot').first();
  const status = p.locator('.theme-status');
  const waitSent = async (timeout = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if ((await marker.innerText()) === 'Sent') return Date.now() - t0; await sleep(50); }
    return null;
  };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const diff = (a, b) => a.filter((v, i) => v !== b[i]).length;
  const live = p.getByRole('switch', { name: 'Live apply' });
  const preview = p.getByRole('switch', { name: 'Preview on keyboard' });
  const chip = (name) => p.locator('.theme-list').getByRole('button', { name, exact: true });

  r.liveOn = await live.getAttribute('aria-checked');
  r.previewHiddenWithLive = (await preview.count()) === 0;
  r.statusAtStart = await status.innerText();
  r.markerAtStart = await marker.innerText();

  // 1. Ice: the keys change at once, then one send.
  const f0 = await fills();
  const s0 = await sends();
  await chip('Ice').click();
  const f1 = await fills();
  r.ice = { keysChanged: diff(f0, f1), status: await status.innerText(), sentAfterMs: await waitSent() };
  await sleep(700);
  r.ice.sends = (await sends()) - s0;
  await p.screenshot({ path: `${out}/ice-applied-1440.png` });
  await p.locator('.theme-panel').screenshot({ path: `${out}/theme-panel.png` });

  // 2. Sunset: sends again.
  const s1 = await sends();
  await chip('Sunset').click();
  const f2 = await fills();
  r.sunset = { keysChanged: diff(f1, f2), sentAfterMs: await waitSent() };
  await sleep(700);
  r.sunset.sends = (await sends()) - s1;

  // 3. Ctrl+Z: back to Ice, and that is sent too.
  const s2 = await sends();
  await p.keyboard.press('Control+z');
  r.undo = { backToIce: same(await fills(), f1), sentAfterMs: await waitSent() };
  await sleep(700);
  r.undo.sends = (await sends()) - s2;

  // 4. A Variety slider drag is one undo step.
  const before = await fills();
  const s3 = await sends();
  const slider = p.locator('.theme-panel').getByLabel('Variety');
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await p.mouse.move(box.x + box.width * 0.6, y);
  await p.mouse.down();
  for (let i = 1; i <= 12; i++) { await p.mouse.move(box.x + box.width * (0.6 + i * 0.03), y); await sleep(30); }
  await p.mouse.up();
  const dragged = await fills();
  await waitSent();
  await sleep(700);
  const s4 = await sends();
  await p.evaluate(() => document.activeElement?.blur());
  await p.keyboard.press('Control+z');
  r.slider = { keysChanged: diff(before, dragged), sendsForDrag: s4 - s3, oneUndoGoesBack: same(await fills(), before) };
  await waitSent();
  await sleep(700);

  // 5. Live apply off: Preview comes back, a theme click is not sent until Send to keyboard.
  await live.click();
  r.liveOff = { previewShown: (await preview.count()) === 1 };
  await p.locator('.toolbar').screenshot({ path: `${out}/toolbar-live-off-1440.png` });
  const s5 = await sends();
  await chip('Red').click();
  await sleep(1200);
  r.liveOff.marker = await marker.innerText();
  r.liveOff.sendsWhileOff = (await sends()) - s5;
  await p.getByRole('button', { name: 'Send to keyboard' }).click();
  r.liveOff.afterSendButton = { sentAfterMs: await waitSent(), sends: (await sends()) - s5 };
  await live.click();
  await sleep(600);
  r.liveBackOn = { checked: await live.getAttribute('aria-checked'), previewHidden: (await preview.count()) === 0, sendsOnTurningOn: (await sends()) - s5 - 1 };

  // 6. A paint stroke sends once, after the button is released (not during a pause mid-stroke).
  await p.getByRole('radio', { name: /Paint/ }).click();
  const keys = p.locator('[data-led]');
  const centre = async (i) => { const b = await keys.nth(i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const a = await centre(16), b = await centre(19);
  const fp = await fills();
  const s6 = await sends();
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move((a.x + b.x) / 2, a.y, { steps: 6 });
  await sleep(900); // a pause longer than the 300 ms live delay, still holding the button
  const midStroke = (await sends()) - s6;
  await p.mouse.move(b.x, b.y, { steps: 6 });
  await p.mouse.up();
  const sentAfterMs = await waitSent();
  await sleep(800);
  r.stroke = { keysPainted: diff(fp, await fills()), sendsMidStroke: midStroke, sentAfterMs, sends: (await sends()) - s6 };

  // 7. "Keep keys I painted" only stores the setting.
  const fk = await fills();
  const s7 = await sends();
  const keep = p.getByRole('switch', { name: 'Keep keys I painted' });
  await keep.click();
  await sleep(600);
  const k1 = same(fk, await fills());
  await keep.click();
  await sleep(600);
  r.keepSwitch = { keysUnchanged: k1 && same(fk, await fills()), sends: (await sends()) - s7 };

  // 8. Layout at 1024, and axe at both widths.
  await p.addScriptTag({ path: AXE });
  const axe = () => p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.impact} ${v.id} x${v.nodes.length}`));
  r.axe1440 = await axe();
  await p.setViewportSize({ width: 1024, height: 800 });
  await sleep(400);
  const toolbarFit = () => p.evaluate(() => {
    const t = document.querySelector('.toolbar');
    const tb = t.getBoundingClientRect();
    const tg = document.querySelector('.toolbar-toggles').getBoundingClientRect();
    const labels = [...document.querySelectorAll('.toolbar-toggles label')].map((l) => Math.round(l.getBoundingClientRect().height));
    return { overflow: t.scrollWidth > t.clientWidth + 1, togglesInside: tg.left >= tb.left - 1 && tg.right <= tb.right + 1, labelHeights: labels, toolbarHeight: Math.round(tb.height) };
  });
  r.toolbar1024 = { liveOn: await toolbarFit() };
  await p.locator('.toolbar').screenshot({ path: `${out}/toolbar-live-on-1024.png` });
  await live.click();
  await sleep(300);
  r.toolbar1024.liveOff = await toolbarFit();
  await p.locator('.toolbar').screenshot({ path: `${out}/toolbar-live-off-1024.png` });
  await live.click();
  await sleep(300);
  r.axe1024 = await axe();
  await p.screenshot({ path: `${out}/perkey-1024.png` });
  r.errors = errors;
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(JSON.stringify(r, null, 1));
