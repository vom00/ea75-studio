// Phase 5b check for the OpenRGB panel against the fake OpenRGB server (never the real one): each state of the panel,
// show then give back, the EA75 left out, Demo mode sends nothing, axe on Settings.
//   node design/tools/check-openrgb.mjs <shotDir>     (dev server on :5175; nothing may be listening on :5176 or :6799)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = (process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js'));
const out = process.argv[2] ?? 'design/shots/phase5b';
fs.mkdirSync(out, { recursive: true });
const r = { steps: [] };
const step = (s) => { r.steps.push(s); console.error(s); };

const free = (port) => new Promise((res) => { const s = net.connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); res(false); }); s.on('error', () => res(true)); });
const waitPort = async (port) => { for (let i = 0; i < 50; i++) { if (!(await free(port))) return; await new Promise((x) => setTimeout(x, 100)); } throw new Error(`port ${port} never opened`); };
for (const p of [5176, 6799]) if (!(await free(p))) throw new Error(`port ${p} is in use; stop whatever runs there first`);

const kids = [];
const bridgeLog = [];
const start = (args) => { const k = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] }); k.stdout.on('data', (d) => bridgeLog.push(String(d).trim())); k.stderr.on('data', (d) => bridgeLog.push(String(d).trim())); kids.push(k); return k; };
const api = async (path) => (await fetch(`http://127.0.0.1:5176${path}`)).json();

const b = await chromium.launch({ ...BROWSER });
try {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:5176|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await p.locator('nav.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
  const panel = p.locator('.orgb-panel');

  r.idleBeforeAsking = await panel.getByRole('button', { name: 'Look for the bridge' }).count();
  await panel.getByRole('button', { name: 'Look for the bridge' }).click();
  await panel.getByText('It is not running now').waitFor();
  await panel.screenshot({ path: `${out}/orgb-1-no-bridge.png` });
  step('no bridge: shown');

  start(['bridge/fake.ts', '6799']);
  await waitPort(6799);
  start(['bridge/server.ts', '--no-app', '--openrgb-port', '6799']);
  await waitPort(5176);
  await panel.getByRole('button', { name: 'Check again' }).click();
  await panel.getByRole('button', { name: 'Connect to OpenRGB' }).waitFor();
  await panel.screenshot({ path: `${out}/orgb-2-ready.png` });
  step('bridge found');

  await panel.getByRole('button', { name: 'Connect to OpenRGB' }).click();
  await panel.locator('.orgb-row').first().waitFor();
  r.repaintNote = await panel.locator('.orgb-warn').allInnerTexts();
  r.rows = await panel.locator('.orgb-row').evaluateAll((els) => els.map((e) => ({ text: e.innerText.replace(/\s+/g, ' ').trim(), disabled: e.querySelector('input').disabled })));
  await panel.screenshot({ path: `${out}/orgb-3-list.png` });
  const before = (await api('/api/openrgb/devices')).devices.map((d) => [d.name, d.mode]);

  await panel.getByLabel(/Mouse/).check();
  await panel.getByLabel(/Case fans/).check();
  await panel.getByLabel(/Dock/).check();
  r.repaintHint = await panel.getByText('Some of the ticked devices are being repainted').count();
  await panel.screenshot({ path: `${out}/orgb-3b-repainted.png` });
  await panel.getByLabel(/Dock/).uncheck();
  await panel.getByRole('button', { name: 'Show keyboard colours' }).click();
  await panel.getByText(/Sent to 2 devices/).waitFor();
  const shown = (await api('/api/openrgb/devices')).devices.map((d) => [d.name, d.mode, d.changed]);
  await panel.screenshot({ path: `${out}/orgb-4-shown.png` });
  step('shown');

  await panel.getByRole('button', { name: /Give back/ }).click();
  await panel.getByText(/Gave back 2 devices/).waitFor();
  const after = (await api('/api/openrgb/devices')).devices.map((d) => [d.name, d.mode]);
  await panel.locator('.orgb-log summary').click();
  await panel.screenshot({ path: `${out}/orgb-5-given-back.png` });
  r.modes = { before, shown, after, backToStart: JSON.stringify(before) === JSON.stringify(after) };
  r.note = await panel.locator('.orgb-msg').innerText();
  r.dialogs = dialogs;
  step('given back');

  // Second show must not ask again.
  await panel.getByRole('button', { name: 'Show keyboard colours' }).click();
  await panel.getByText(/Sent to 2 devices/).waitFor();
  await panel.getByRole('button', { name: /Give back/ }).click();
  await panel.getByText(/Gave back 2 devices/).waitFor();
  r.askedOnce = dialogs.length === 1;

  await p.waitForTimeout(300);
  await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
  // axe measures contrast from what is on screen; the list has scrolled the Sleep control out of view, so bring it back.
  await p.locator('div[aria-label="Sleep after"]').scrollIntoViewIfNeeded();
  await p.waitForTimeout(200);
  await p.addScriptTag({ path: AXE });
  r.axe = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, first: v.nodes[0]?.target?.join(' ') })));
  await p.screenshot({ path: `${out}/settings-1440.png`, fullPage: true });

  // Demo mode: the show button is off.
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.waitForTimeout(300);
  r.demo = { showDisabled: await panel.getByRole('button', { name: 'Show keyboard colours' }).isDisabled(), note: await panel.getByText('Demo mode sends nothing, here too.').count() };

  r.status = await api('/api/status');
  r.errors = errors;
} finally {
  await b.close();
  for (const k of kids) k.kill();
}
r.bridgeLog = bridgeLog;
console.log(JSON.stringify(r, null, 1));
