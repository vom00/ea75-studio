// Phase 5b check for the installable app window: the bridge serves the built app, Chrome's own installability check
// passes there (and the dev server offers no install), WebHID is available, and with the bridge stopped the app still
// opens from its offline copy (3D view included) and says the bridge is not running.
//   node design/tools/check-appshell.mjs <shotDir>     (run `npm run build` in app/ first; :5176 must be free)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const out = process.argv[2] ?? 'design/shots/phase5b';
fs.mkdirSync(out, { recursive: true });
const r = {};

const open = (port) => new Promise((res) => { const s = net.connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); res(true); }); s.on('error', () => res(false)); });
const waitPort = async (port, up = true) => { for (let i = 0; i < 60; i++) { if ((await open(port)) === up) return; await new Promise((x) => setTimeout(x, 100)); } throw new Error(`port ${port} never ${up ? 'opened' : 'closed'}`); };
if (await open(5176)) throw new Error('port 5176 is in use');
let bridge;
const startBridge = async () => { bridge = spawn(process.execPath, ['bridge/server.ts', '--openrgb-port', '6799'], { stdio: 'ignore' }); await waitPort(5176); };
const stopBridge = async () => { bridge.kill(); await waitPort(5176, false); };

// A normal (not incognito) temporary profile: Chrome never offers install in incognito.
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ea75-appshell-'));
const ctx = await chromium.launchPersistentContext(profile, { ...BROWSER, viewport: { width: 1440, height: 900 } });
try {
  await startBridge();
  const p = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await ctx.newCDPSession(p);

  await p.goto('http://127.0.0.1:5176/', { waitUntil: 'networkidle' });
  r.servedBy = await p.evaluate(() => document.documentElement.dataset.servedBy ?? null);
  r.swActive = await p.evaluate(async () => !!(await navigator.serviceWorker.ready).active);
  await p.reload({ waitUntil: 'networkidle' }); // the page is now controlled by the service worker
  r.controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
  r.installErrors = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors;
  const man = await cdp.send('Page.getAppManifest');
  r.manifest = { url: man.url, errors: man.errors, parsed: man.data ? JSON.parse(man.data).name : null };
  r.webhid = await p.evaluate(() => ({ secure: isSecureContext, hid: 'hid' in navigator }));
  r.cached = await p.evaluate(async () => (await (await caches.open('ea75-studio')).keys()).map((q) => new URL(q.url).pathname).sort());

  // The bridge stops: the app still opens from the saved copy.
  await stopBridge();
  await p.reload({ waitUntil: 'load' });
  await p.locator('nav.sidebar').waitFor({ timeout: 8000 });
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.getByRole('button', { name: 'Show in 3D' }).click();
  r.offline3d = await p.waitForFunction(() => getComputedStyle(document.querySelector('.kb-flat')).visibility === 'hidden', null, { timeout: 8000 }).then(() => true, () => false);
  await p.screenshot({ path: `${out}/appshell-offline-3d.png` });
  await p.locator('nav.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
  r.offlinePanel = await p.locator('.orgb-panel').getByText('It is not running now').waitFor({ timeout: 5000 }).then(() => true, () => false);
  await p.locator('.orgb-panel').screenshot({ path: `${out}/appshell-offline-panel.png` });

  // The bridge is back: the page comes from it again.
  await startBridge();
  const res = await p.goto('http://127.0.0.1:5176/', { waitUntil: 'networkidle' });
  r.backOnline = { status: res.status(), viaServiceWorker: res.fromServiceWorker() };

  // The dev server offers no install and registers no service worker.
  const d = await ctx.newPage();
  await d.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  const dcdp = await ctx.newCDPSession(d);
  r.dev = {
    manifestLink: await d.locator('link[rel="manifest"]').count(),
    sw: await d.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
    installErrors: (await dcdp.send('Page.getInstallabilityErrors')).installabilityErrors.map((e) => e.errorId),
  };
  r.errors = errors;
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
  bridge?.kill();
}
console.log(JSON.stringify(r, null, 1));
