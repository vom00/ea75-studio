// Behaviour check for the Theme panel on the Per-key page (Phase 3b), Demo mode only:
// preview without applying, Apply + undo, Shuffle, layouts, the panel not moving, Match screen from a picture loaded
// in the Screen editor, the re-match offer, and axe. Usage: node design/tools/check-theme.mjs <shotDir>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const AXE = (process.env.AXE_CORE ?? require.resolve('axe-core/axe.min.js'));
const out = process.argv[2] ?? 'design/shots/phase3b';
fs.mkdirSync(out, { recursive: true });

const b = await chromium.launch({ ...BROWSER });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
await p.getByRole('button', { name: /Demo mode/ }).click();
const nav = (name) => p.locator('nav.sidebar').getByRole('button', { name, exact: true }).click();
await nav('Per-key colors');
await p.waitForTimeout(500);

const r = {};
const kb = p.locator('svg[aria-label="Per-key color editor"]');
const panel = p.locator('section.theme-panel');
const info = () => p.locator('.toolbar-info').textContent();
const keyColors = () => kb.locator('[data-led]').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? '').split(', ').find((x) => /^#[0-9a-f]{6}$/.test(x)) ?? 'off'));
const summary = async () => { const c = await keyColors(); return { lit: c.filter((x) => x !== 'off').length, distinct: new Set(c.filter((x) => x !== 'off')).size }; };
const panelTop = async () => Math.round((await panel.boundingBox()).y);

r.before = { info: await info(), ...(await summary()) };
const top0 = await panelTop();
await panel.getByRole('button', { name: 'Red', exact: true }).click();
await p.waitForTimeout(150);
r.previewRed = { info: await info(), ...(await summary()), stageNote: await p.locator('.stage .stage-note').textContent(), panelMoved: (await panelTop()) - top0 };
await panel.screenshot({ path: `${out}/theme-panel-red.png` });
await p.screenshot({ path: `${out}/perkey-theme-preview-1440.png`, fullPage: false });

const before = await keyColors();
await panel.getByRole('button', { name: 'Shuffle' }).click();
await p.waitForTimeout(100);
const after = await keyColors();
r.shuffleChanged = before.filter((c, i) => c !== after[i]).length;

for (const name of ['Row gradient', 'Column gradient', 'Zones', 'Mixed']) {
  await panel.getByRole('radio', { name }).click();
  await p.waitForTimeout(80);
  r[`layout ${name}`] = await summary();
  if (name !== 'Mixed') await kb.screenshot({ path: `${out}/layout-${name.toLowerCase().replace(' ', '-')}.png` });
}

await panel.getByRole('button', { name: 'Apply to keys' }).click();
await p.waitForTimeout(150);
r.applied = { info: await info(), status: await panel.locator('.theme-status').textContent(), stageNote: await p.locator('.stage .stage-note').textContent() };
await p.keyboard.press('Control+z');
await p.waitForTimeout(150);
r.afterUndo = { info: await info() };

// Custom theme from the picker's color.
await panel.getByPlaceholder("Name a theme built on the picker's color").fill('Teal test');
await panel.getByRole('button', { name: 'Save theme' }).click();
await p.waitForTimeout(150);
r.custom = { pressed: await panel.getByRole('button', { name: 'Teal test', exact: true }).getAttribute('aria-pressed'), saved: await p.evaluate(() => JSON.parse(localStorage.getItem('ea75.themes.v1') ?? '{}').custom?.length) };

// Match screen with no animation loaded yet.
await panel.getByRole('radio', { name: 'Match screen' }).click();
await p.waitForTimeout(100);
r.matchEmpty = (await panel.locator('.empty').textContent())?.trim();

// Load a picture into the Screen editor (made in the page, so no file from disk).
const picture = async (hues) => Buffer.from(await p.evaluate((hues) => {
  const c = document.createElement('canvas'); c.width = 135; c.height = 240; const g = c.getContext('2d');
  hues.forEach((h, i) => { g.fillStyle = `hsl(${h} 85% 55%)`; g.fillRect(0, (i * 240) / hues.length, 135, 240 / hues.length + 1); });
  g.fillStyle = '#000'; g.fillRect(0, 0, 135, 20); g.fillStyle = '#fff'; g.fillRect(0, 220, 135, 20);
  return c.toDataURL('image/png').split(',')[1];
}, hues), 'base64');
await panel.getByRole('button', { name: 'Open Screen' }).click();
await p.waitForTimeout(400);
await p.locator('input[type=file][accept*="image"]').setInputFiles({ name: 'test-a.png', mimeType: 'image/png', buffer: await picture([10, 40, 120, 200, 280, 330]) });
await p.waitForTimeout(800);
await nav('Per-key colors');
await p.waitForTimeout(400);
r.matchSourceKept = await panel.getByRole('radio', { name: 'Match screen' }).getAttribute('aria-checked');
await panel.getByRole('button', { name: 'Take colors from the screen' }).click();
await p.waitForTimeout(200);
r.matched = { swatches: await panel.locator('.match-swatches .swatch:not(.swatch-add)').count(), ...(await summary()) };
await panel.locator('.match-swatches .swatch').first().click();
r.editing = await panel.locator('.match-swatches .swatch').first().getAttribute('aria-pressed');
await panel.screenshot({ path: `${out}/theme-panel-match.png` });

// A different picture: the panel offers to match again, and does not do it by itself.
await nav('Screen');
await p.waitForTimeout(400);
await p.locator('input[type=file][accept*="image"]').setInputFiles({ name: 'test-b.png', mimeType: 'image/png', buffer: await picture([60, 90]) });
await p.waitForTimeout(800);
await nav('Per-key colors');
await p.waitForTimeout(400);
r.offer = { shown: await panel.locator('.theme-offer').count(), swatchesStill: await panel.locator('.match-swatches .swatch:not(.swatch-add)').count() };
await panel.locator('.theme-offer').screenshot({ path: `${out}/theme-offer.png` }).catch(() => {});
await panel.getByRole('button', { name: 'Match it' }).click();
await p.waitForTimeout(200);
r.rematched = { swatches: await panel.locator('.match-swatches .swatch:not(.swatch-add)').count(), offer: await panel.locator('.theme-offer').count() };

// axe on the page as it stands (Match screen, preview on).
await p.addScriptTag({ path: AXE });
const axe = await p.evaluate(async () => {
  const res = await window.axe.run(document, { resultTypes: ['violations'] });
  return res.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, first: v.nodes[0]?.target?.join(' ') }));
});
r.axe = axe;
await panel.getByRole('radio', { name: 'Shades of a color' }).click();
// Contrast is only meaningful once the switch has finished animating (Motion springs run on rAF, so a fixed wait too).
await p.waitForTimeout(400);
await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
await p.addScriptTag({ path: AXE });
r.axeThemeSource = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, first: v.nodes[0]?.target?.join(' ') })));
r.errors = errors;
fs.writeFileSync(`${out}/check-theme.json`, JSON.stringify(r, null, 1));
console.log(JSON.stringify(r, null, 1));
await b.close();
