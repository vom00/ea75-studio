// Contact sheet: lays several screenshots out in a grid and saves one PNG (for reviewing many at once).
//   node design/tools/sheet.mjs <out.png> <cols> <width> <img...>
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
// Installed Chrome by default; set CHROME to use another Chromium build.
const BROWSER = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const [out, cols, width, ...imgs] = process.argv.slice(2);
const cells = imgs.map(p => `<figure><img src="data:image/png;base64,${readFileSync(resolve(p)).toString('base64')}"><figcaption>${basename(p)}</figcaption></figure>`).join('');
const html = `<style>body{margin:0;background:#222;font:12px monospace;color:#ccc;display:grid;grid-template-columns:repeat(${cols},1fr);gap:6px;padding:6px;width:${width}px}
figure{margin:0}img{width:100%;display:block}figcaption{padding:2px 0}</style>${cells}`;
const b = await chromium.launch({ ...BROWSER });
const p = await b.newPage({ viewport: { width: +width + 12, height: 400 } });
await p.setContent(html);
await p.screenshot({ path: out, fullPage: true });
await b.close();
