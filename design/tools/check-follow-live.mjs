// Phase 5c, read only: the Real-time page following the REAL OpenRGB on this PC, in Demo mode, so nothing reaches the
// keyboard and OpenRGB is only read. Never presses Run on keyboard, Show or Give back. Needs OpenRGB's SDK server on
// 127.0.0.1:6742, the dev server on :5175, and nothing on :5176 (it starts its own bridge and stops it after).
//   node design/tools/check-follow-live.mjs <shotDir>
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const out = process.argv[2] ?? 'design/shots/phase5c';
fs.mkdirSync(out, { recursive: true });
const r = {};
const free = (port) => new Promise((res) => { const s = net.connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); res(false); }); s.on('error', () => res(true)); });
if (await free(6742)) throw new Error("OpenRGB's SDK server is not on 127.0.0.1:6742.");
if (!(await free(5176))) throw new Error('Something already listens on :5176.');
const bridge = spawn(process.execPath, ['bridge/server.ts', '--no-app'], { stdio: 'ignore' });
for (let i = 0; i < 50 && (await free(5176)); i++) await new Promise((x) => setTimeout(x, 100));
const wait = (ms) => new Promise((x) => setTimeout(x, ms));

const b = await chromium.launch({ ...BROWSER });
try {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.locator('nav.sidebar').getByRole('button', { name: 'Real-time', exact: true }).click();
  const panel = p.locator('.follow-panel');
  await panel.getByRole('button', { name: 'Look for the bridge' }).click();
  await panel.getByRole('button', { name: 'Connect to OpenRGB' }).click();
  const sw = panel.getByRole('switch', { name: 'Follow an OpenRGB device' });
  await sw.waitFor();
  r.devices = await panel.getByLabel('Device', { exact: true }).locator('option').allInnerTexts();
  const firstLed = await p.evaluate(() => Number(document.querySelector('[data-led]').getAttribute('data-led')));
  const cap = (led) => p.evaluate((l) => document.querySelector(`[data-led="${l}"] .kb-cap`)?.getAttribute('fill'), led);

  await panel.getByLabel('Device', { exact: true }).selectOption({ index: 0 });
  await sw.click();
  await panel.getByText(/^Reading /).waitFor();
  const a = await cap(firstLed);
  await wait(500);
  const c = await cap(firstLed);
  r.firstDevice = r.devices[0];
  r.previewMoves = !!a && a !== c;
  r.fills = [a, c];
  r.status = await panel.getByText(/^Reading /).innerText();
  await wait(300);
  await p.locator('.layout-2').screenshot({ path: `${out}/follow-live-mouse.png` });

  const board = r.devices.findIndex((d) => /ASRock/i.test(d));
  if (board >= 0) {
    await panel.getByLabel('Device', { exact: true }).selectOption({ index: board });
    await panel.getByText(/^Reading ASRock/).waitFor();
    r.zones = await panel.getByLabel('LEDs', { exact: true }).locator('option').allInnerTexts();
  }
  r.runPressed = false;
  await sw.click();
  const status = await (await fetch('http://127.0.0.1:5176/api/status')).json();
  r.bridgeEvents = status.events.map((e) => e.text);
  r.onlyReads = status.changed.length === 0 && !r.bridgeEvents.some((t) => /^(Showed|Remembered|Gave back)/.test(t));
  await fetch('http://127.0.0.1:5176/api/openrgb/disconnect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  r.errors = errors;
} finally {
  await b.close();
  bridge.kill();
}
console.log(JSON.stringify(r, null, 1));
