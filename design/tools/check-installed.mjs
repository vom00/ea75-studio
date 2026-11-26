// Checks the copy installed by deploy\install.ps1, through the bridge its logon task runs on 127.0.0.1:5176: the page
// says it was served by the bridge, Chrome finds it installable, the offline worker controls it, and Settings and
// Real-time reach OpenRGB. With OpenRGB's SDK server on, it connects and lists devices (reads only), then disconnects.
// It never shows colours, follows a device or runs anything on the keyboard.
//   node design/tools/check-installed.mjs [shotDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const out = process.argv[2] ?? 'design/shots/deploy';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:5176';
const r = {};
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ea75-installed-'));
const ctx = await chromium.launchPersistentContext(profile, { ...BROWSER, viewport: { width: 1440, height: 900 } });
try {
  const p = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await p.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const cdp = await ctx.newCDPSession(p);
  r.servedBy = await p.evaluate(() => document.documentElement.dataset.servedBy ?? null);
  r.swActive = await p.evaluate(async () => !!(await navigator.serviceWorker.ready).active);
  await p.reload({ waitUntil: 'networkidle' });
  r.controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
  r.installErrors = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map((e) => e.errorId);
  r.version = (await (await fetch(`${BASE}/api/status`)).json()).bridge;

  await p.locator('nav.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
  const panel = p.locator('.orgb-panel');
  const connectBtn = panel.getByRole('button', { name: 'Connect to OpenRGB' });
  await connectBtn.or(panel.getByRole('button', { name: 'Disconnect' })).first().waitFor({ timeout: 10000 });
  r.settingsFoundBridge = true;
  if (await connectBtn.count()) {
    await connectBtn.click();
    await panel.locator('.orgb-row').first().or(panel.locator('.err')).first().waitFor({ timeout: 10000 });
  }
  r.devices = await panel.locator('.orgb-row b').allInnerTexts();
  r.openrgbError = await panel.locator('.err').allInnerTexts();
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `${out}/installed-settings-openrgb.png` });

  await p.locator('nav.sidebar').getByRole('button', { name: 'Real-time', exact: true }).click();
  const follow = p.locator('.follow-panel');
  await follow.waitFor({ timeout: 10000 });
  const followSwitch = follow.getByRole('switch', { name: 'Follow an OpenRGB device' });
  if (r.devices.length) await followSwitch.waitFor({ timeout: 10000 });
  r.followOffered = await followSwitch.count();
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/installed-realtime.png` });

  if (r.devices.length) await fetch(`${BASE}/api/openrgb/disconnect`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const status = await (await fetch(`${BASE}/api/status`)).json();
  r.onlyReads = status.changed.length === 0 && !status.events.some((e) => /^(Showed|Remembered|Gave back)/.test(e.text));
  r.errors = errors;
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(JSON.stringify(r, null, 1));
