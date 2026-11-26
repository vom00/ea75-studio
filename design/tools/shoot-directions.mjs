// Screenshots + axe for the Phase 2 direction mockups (static HTML, file://).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/Vyom/AppData/Local/npm-cache/_npx/a1722018f28f9df2/node_modules/playwright-core');
const AXE = readFileSync('C:/Users/Vyom/AppData/Local/npm-cache/_npx/0f94ee7615faf582/node_modules/axe-core/axe.min.js', 'utf8');
const out = 'design/shots/directions'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe' });
const report = {};
for (const name of ['a-keycap', 'b-underglow']) {
  for (const [w, h] of [[1440, 900], [1024, 768]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.goto(pathToFileURL(resolve(`design/directions/${name}.html`)).href);
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${out}/${name}-${w}.png` });
    if (w === 1440) {
      const full = await p.evaluate(() => document.querySelector('main').scrollHeight + 56);
      await p.setViewportSize({ width: w, height: full });
      await p.screenshot({ path: `${out}/${name}-${w}-full.png` });
      await p.addScriptTag({ content: AXE });
      report[name] = await p.evaluate(async () => (await axe.run(document, { resultTypes: ['violations'] })).violations
        .map(v => `${v.impact} ${v.id} x${v.nodes.length}: ${v.nodes[0].failureSummary.split('\n')[1]?.trim().slice(0, 140)}`));
    }
    await p.close();
  }
}
await b.close();
writeFileSync(`${out}/axe.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
