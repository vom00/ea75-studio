// Phase 5b, read-only look at the OpenRGB panel against the REAL OpenRGB on this PC, through a bridge that is already
// running and connected (node bridge/server.ts, then POST /api/openrgb/connect). It never presses Show or Give back,
// ticks nothing, and checks from the bridge's own log that nothing but reads happened.
//   node design/tools/check-openrgb-live.mjs <shotDir>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = (process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js'));
const out = process.argv[2] ?? 'design/shots/phase5b';
fs.mkdirSync(out, { recursive: true });
const BRIDGE = 'http://127.0.0.1:5176';
const status = async () => (await fetch(`${BRIDGE}/api/status`)).json();

const before = await status();
if (!before.openrgb.connected) throw new Error('Connect the bridge to OpenRGB first.');
const r = { openrgb: before.openrgb };

const b = await chromium.launch({ ...BROWSER });
try {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  p.on('dialog', async (d) => { errors.push(`unexpected dialog: ${d.message()}`); await d.dismiss(); });
  await p.goto(`${BRIDGE}/`, { waitUntil: 'networkidle' });
  await p.locator('nav.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
  const panel = p.locator('.orgb-panel');
  await panel.locator('.orgb-row').first().waitFor({ timeout: 15000 });
  await panel.scrollIntoViewIfNeeded();
  r.rows = await panel.locator('.orgb-row').evaluateAll((els) => els.map((e) => ({
    text: e.innerText.replace(/\s+/g, ' ').trim(),
    disabled: e.querySelector('input').disabled,
    checked: e.querySelector('input').checked,
  })));
  r.showEnabled = await panel.getByRole('button', { name: 'Show keyboard colours' }).isEnabled();
  await panel.screenshot({ path: `${out}/orgb-live-list.png` });
  await p.addScriptTag({ path: AXE });
  r.axe = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => `${v.impact} ${v.id} x${v.nodes.length}`));
  r.errors = errors;
} finally {
  await b.close();
}
const after = await status();
r.changed = after.changed;
r.newEvents = after.events.filter((e) => !before.events.some((x) => x.at === e.at && x.text === e.text)).map((e) => e.text);
r.onlyReads = after.changed.length === 0 && !after.events.some((e) => /^(Showed|Remembered|Gave back)/.test(e.text));
console.log(JSON.stringify(r, null, 1));
