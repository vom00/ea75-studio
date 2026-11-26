// One-off measurements for the audit: colour-wheel redraw cost, where the picker sits at 1024, legend sizes on screen.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const b = await chromium.launch({ ...BROWSER });
const out = {};
for (const w of [1024, 1440]) {
  const p = await b.newPage({ viewport: { width: w, height: w === 1024 ? 768 : 900 } });
  await p.goto('http://localhost:5175/', { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Demo mode/ }).click();
  await p.locator('nav.sidebar').getByRole('button', { name: 'Per-key colors', exact: true }).click();
  await p.waitForTimeout(700);
  out[w] = await p.evaluate(async () => {
    const svg = document.querySelector('svg[aria-label]').getBoundingClientRect();
    const wheel = document.querySelector('.wheel')?.getBoundingClientRect();
    const scroller = [...document.querySelectorAll('*')].find(e => e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== 'visible');
    const label = [...document.querySelectorAll('.kb-label')].map(t => t.getBoundingClientRect().height);
    const small = [...document.querySelectorAll('.kb-label.is-small')].map(t => t.getBoundingClientRect().height);
    // Brightness slider: time 30 value changes (each redraws the wheel canvas).
    const s = document.querySelector('input[aria-label="Shade"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const times = [];
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      setter.call(s, String(40 + i)); s.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => requestAnimationFrame(() => r()));
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    return { viewport: [innerWidth, innerHeight], keyboardBox: [Math.round(svg.x), Math.round(svg.y), Math.round(svg.width), Math.round(svg.height)],
      wheelTop: wheel && Math.round(wheel.top), wheelVisibleWithKeyboard: !!wheel && wheel.top < innerHeight && wheel.bottom > 0,
      scroller: scroller && scroller.className, scrollHeight: scroller?.scrollHeight,
      legendPx: { normal: +Math.min(...label).toFixed(1), small: +Math.min(...small).toFixed(1) },
      brightnessDrag_msPerStep: { p50: +times[15].toFixed(1), p95: +times[28].toFixed(1) } };
  });
  await p.close();
}
await b.close();
console.log(JSON.stringify(out, null, 1));
