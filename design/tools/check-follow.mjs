// Phase 5c check: the Real-time page's "Follow OpenRGB" against the fake OpenRGB server (never the real one), in Demo
// mode, so nothing reaches the keyboard. Each state of the panel, the preview following a device that an "effect" keeps
// repainting, both mappings, a zone-less strip, Run on keyboard, axe, and that the bridge only read.
//   node design/tools/check-follow.mjs <shotDir>     (dev server on :5175; nothing may be listening on :5176 or :6799)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = (process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js'));
const out = process.argv[2] ?? 'design/shots/phase5c';
fs.mkdirSync(out, { recursive: true });
const r = { steps: [] };
const step = (s) => { r.steps.push(s); console.error(s); };

const free = (port) => new Promise((res) => { const s = net.connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); res(false); }); s.on('error', () => res(true)); });
const waitPort = async (port) => { for (let i = 0; i < 50; i++) { if (!(await free(port))) return; await new Promise((x) => setTimeout(x, 100)); } throw new Error(`port ${port} never opened`); };
for (const p of [5176, 6799]) if (!(await free(p))) throw new Error(`port ${p} is in use; stop whatever runs there first`);
const kids = [];
const start = (args) => { const k = spawn(process.execPath, args, { stdio: 'ignore' }); kids.push(k); return k; };
const wait = (ms) => new Promise((x) => setTimeout(x, ms));

const b = await chromium.launch({ ...BROWSER });
try {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:5176|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.locator('nav.sidebar').getByRole('button', { name: 'Real-time', exact: true }).click();
  const panel = p.locator('.follow-panel');
  const fills = (leds) => p.evaluate((leds) => leds.map((l) => document.querySelector(`[data-led="${l}"] .kb-cap`)?.getAttribute('fill')), leds);
  const edgeLeds = await p.evaluate(() => {
    const ks = [...document.querySelectorAll('[data-led] .kb-cap')].map((e) => ({ led: Number(e.closest('[data-led]').getAttribute('data-led')), x: Number(e.getAttribute('x')) }));
    ks.sort((a, b) => a.x - b.x);
    return [ks[0].led, ks[ks.length - 1].led];
  });

  await panel.waitFor();
  r.idleBeforeAsking = await panel.getByRole('button', { name: 'Look for the bridge' }).count();
  await panel.getByRole('button', { name: 'Look for the bridge' }).click();
  await panel.getByText('The bridge is not running now').waitFor();
  step('no bridge: shown');

  start(['bridge/fake.ts', '6799']);
  await waitPort(6799);
  start(['bridge/server.ts', '--no-app', '--openrgb-port', '6799']);
  await waitPort(5176);
  await panel.getByRole('button', { name: 'Check again' }).click();
  await panel.getByRole('button', { name: 'Connect to OpenRGB' }).click();
  const sw = panel.getByRole('switch', { name: 'Follow an OpenRGB device' });
  await sw.waitFor();
  r.deviceOptions = await panel.getByLabel('Device', { exact: true }).locator('option').allInnerTexts();
  r.ea75Offered = r.deviceOptions.some((x) => /EA75/.test(x));
  step('connected');

  await panel.getByLabel('Device', { exact: true }).selectOption({ label: 'Dock (repainted by an effect)' });
  await sw.click();
  await panel.getByText(/Reading Dock/).waitFor();
  const a = await fills(edgeLeds);
  await wait(400);
  const b2 = await fills(edgeLeds);
  r.previewMoves = JSON.stringify(a) !== JSON.stringify(b2);
  r.acrossDiffers = b2[0] !== b2[1];
  await p.locator('.layout-2').screenshot({ path: `${out}/follow-1-dock.png` });
  step('following the dock');

  await panel.getByRole('radio', { name: 'One colour' }).or(panel.getByRole('button', { name: 'One colour' })).first().click();
  await wait(200);
  const one = await fills(edgeLeds);
  r.oneColourSame = one[0] === one[1];

  await panel.getByLabel('Device', { exact: true }).selectOption({ label: 'Desk strip' });
  await panel.getByText(/Reading Desk strip/).waitFor();
  await panel.getByRole('radio', { name: 'Across the keys' }).or(panel.getByRole('button', { name: 'Across the keys' })).first().click();
  await wait(200);
  const strip = await fills(edgeLeds);
  r.stripAcrossDiffers = strip[0] !== strip[1];

  const run = p.getByRole('switch', { name: /(Run|Running) on keyboard/ });
  r.runEnabled = await run.isEnabled();
  await run.click();
  await p.getByText(/Following Desk strip\. Streaming/).waitFor();
  r.layersPausedNote = await p.getByText('Paused while the keyboard follows OpenRGB.').count();
  await wait(400);
  await p.locator('.layout-2').screenshot({ path: `${out}/follow-2-running.png` });
  step('running (Demo mode)');

  await p.addScriptTag({ path: AXE });
  r.axe = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.impact} ${v.id} x${v.nodes.length}`));

  await run.click();
  await sw.click();
  await wait(300);
  const off = await fills(edgeLeds);
  r.offGoesBackToLayers = JSON.stringify(off) !== JSON.stringify(strip);

  const status = await (await fetch('http://127.0.0.1:5176/api/status')).json();
  r.bridgeEvents = status.events.map((e) => e.text);
  r.onlyReads = status.changed.length === 0 && !r.bridgeEvents.some((t) => /^(Showed|Remembered|Gave back)/.test(t));
  r.errors = errors;
} finally {
  await b.close();
  for (const k of kids) k.kill();
}
console.log(JSON.stringify(r, null, 1));
